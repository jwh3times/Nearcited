-- ADR 0038. Verification never activates delivery. The operator checks a stable
-- independent registry reference, not an account, email or location identifier.
create table public.business_reviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations on delete cascade,
  location_id uuid references public.locations on delete set null,
  business_key bytea not null,
  reviewed_at timestamptz not null default clock_timestamp(),
  reviewer uuid references auth.users on delete set null,
  status text not null check (status in ('verified','needs_review','denied')),
  restricted boolean not null,
  facts bytea not null,
  evidence jsonb not null,
  current_review boolean not null default true
);
create unique index business_current on public.business_reviews(location_id) where current_review;
create index business_match on public.business_reviews(business_key);
alter table public.business_reviews enable row level security;
revoke all on public.business_reviews from public, anon, authenticated, service_role;
grant select on public.business_reviews to authenticated, service_role;
create policy "Operator inspects decisions" on public.business_reviews
  for select to authenticated using ((select public.is_operator()));

-- No automatic copying at closure. Only the service role, after separate approval
-- of a basis and duration, may preserve a restriction fingerprint. No account link.
create table public.business_holds (
  business_key bytea primary key check (octet_length(business_key) = 32),
  authority text not null check (length(btrim(authority)) between 1 and 160),
  expires_at timestamptz not null check (isfinite(expires_at))
);
alter table public.business_holds enable row level security;
revoke all on public.business_holds from public, anon, authenticated, service_role;
grant select, insert, delete on public.business_holds to service_role;

-- Preserve the existing daily worker call and its count of deleted contacts.
alter function public.drop_spent_contacts() rename to drop_spent_contacts_only;
revoke execute on function public.drop_spent_contacts_only() from public, anon, authenticated, service_role;
create function public.drop_spent_contacts() returns integer
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.business_holds where expires_at <= now();
  return public.drop_spent_contacts_only();
end;
$$;
revoke execute on function public.drop_spent_contacts() from public, anon, authenticated;
grant execute on function public.drop_spent_contacts() to service_role;

-- Even a change back to the previous value needs another review.
create function public.expire_business_review() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'memberships' then
    if (tg_op <> 'DELETE' and new.role = 'owner') or (tg_op <> 'INSERT' and old.role = 'owner') then
      update public.business_reviews set current_review = false
        where organization_id = coalesce(new.organization_id,old.organization_id) and current_review;
    end if;
  elsif tg_table_name = 'locations' then
    update public.business_reviews set current_review = false where location_id = old.id and current_review;
  else
    update public.business_reviews set current_review = false
      where location_id in (old.location_id,new.location_id) and current_review;
  end if;
  return null;
end;
$$;
revoke execute on function public.expire_business_review() from public, anon, authenticated, service_role;
create trigger business_owner after insert or update of role or delete on public.memberships
  for each row execute function public.expire_business_review();
create trigger business_details after update on public.locations for each row
  when ((old.name, old.website, old.google_place_id, old.primary_category, old.address_line,
         old.city, old.region, old.postal_code, old.country_code, old.phone, old.what_we_do)
    is distinct from (new.name, new.website, new.google_place_id, new.primary_category, new.address_line,
         new.city, new.region, new.postal_code, new.country_code, new.phone, new.what_we_do))
  execute function public.expire_business_review();
create trigger business_listing after insert or update of url or delete on public.listings
  for each row execute function public.expire_business_review();
create trigger business_mailbox after insert or update of reply_to, released_at or delete on public.review_request_settings
  for each row execute function public.expire_business_review();

create function public.business_category(category text) returns text
language sql immutable set search_path = '' as $$
  select case
    when public.is_confidential_category(category) or category ~*
      '\m(substance[ -]use|financial advice|tax|insurance|veterinary|veterinarian|vet|funeral|bereavement|child[ -]?care|day[ -]?care|children|minor|shelter|preschool|youth|hospice|sensitive)s?\M'
      then 'sensitive'
    when lower(btrim(category)) in ('plumbing','plumber','electrical','electrician','hvac','hvac contractor',
      'landscaping','landscaper','cleaning','cleaning service','auto repair','auto repair shop',
      'auto detailing','car detailing','restaurant','pizza restaurant','cafe','café',
      'general home maintenance','home maintenance','ordinary retail','retail store') then 'allowed'
    else 'uncertain' end;
$$;
revoke execute on function public.business_category(text) from public, anon, authenticated, service_role;

create function public.business_review(loc uuid, decision jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l public.locations;
  op boolean := coalesce(public.is_operator(),false);
  previous public.business_reviews;
  fingerprint bytea;
  category text;
  revision text;
  result text;
  ref bytea;
  mailbox text;
  sites jsonb;
  owners jsonb;
  direct_denial boolean := false;
begin
  if decision is not null then
    if not op then return null; end if;
    perform 1 from public.locations where id = loc for update;
  end if;
  select * into l from public.locations where id = loc;
  if not found or not (op or public.is_org_member(l.organization_id))
     or exists (select 1 from public.organizations where id = l.organization_id and closing_at is not null)
    then return null; end if;

  select jsonb_agg(m.user_id order by m.user_id) into owners from public.memberships m
    where m.organization_id = l.organization_id and m.role = 'owner';
  select jsonb_agg(url order by url) into sites from public.listings where location_id = loc;
  select reply_to into mailbox from public.review_request_settings where location_id = loc and released_at is null;
  fingerprint := sha256(convert_to(jsonb_build_array(loc, l.name, l.website, l.google_place_id,
    l.primary_category, l.address_line, l.city, l.region, l.postal_code, l.country_code,
    l.phone, l.what_we_do, owners, sites, mailbox)::text,'UTF8'));
  category := public.business_category(l.primary_category);
  select * into previous from public.business_reviews where location_id = loc and current_review;
  revision := encode(fingerprint,'hex') || coalesce(previous.id::text,'');
  result := case when category = 'sensitive' then 'denied'
    when previous.facts = fingerprint then previous.status else 'needs_review' end;

  if decision is not null then
    if decision->>'revision' is distinct from revision
      or coalesce(decision->>'business_ref','') !~ '^[a-zA-Z0-9][a-zA-Z0-9-]{3,79}$'
      or coalesce(decision->>'outcome','') not in ('verify','deny','hold') then return null; end if;
    ref := sha256(convert_to(upper(replace(decision->>'business_ref','-','')),'UTF8'));
    perform pg_advisory_xact_lock(hashtextextended(encode(ref,'hex'),0));
    if decision->>'outcome' = 'verify' then
      if category <> 'allowed' or owners is null
        or not (decision @> '{"identity_confirmed":true,"authority_confirmed":true,"address_authorized":true,"mailboxes_confirmed":true}')
        or length(btrim(coalesce(decision->>'legal_name',''))) not between 2 and 160
        or length(btrim(coalesce(decision->>'postal_address',''))) not between 8 and 300
        or coalesce(decision->>'business_email','') !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
        or coalesce(decision->>'reply_email','') !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
        or length(decision->>'business_email') > 254 or length(decision->>'reply_email') > 254
        or lower(mailbox) <> lower(decision->>'reply_email')
        or not coalesce(((decision->>'control' = 'website' and nullif(btrim(l.website),'') is not null)
          or (decision->>'control' = 'listing' and (sites is not null or l.google_place_id is not null))),false)
        then return null; end if;
    end if;
    direct_denial := category = 'sensitive' or decision->>'outcome' = 'deny';
    result := case when direct_denial then 'denied'
      when decision->>'outcome' = 'hold' then 'needs_review' else 'verified' end;
  else
    ref := previous.business_key;
  end if;

  -- Match only an operator-established reference. A match conveys a stop,
  -- never an approval, an account identifier or access to earlier evidence.
  if exists (select 1 from public.business_reviews where business_key = ref and restricted)
    or exists (select 1 from public.business_holds where business_key = ref and expires_at > now()) then
    result := 'denied';
  elsif result = 'verified' and exists (
    select 1 from public.business_reviews where business_key = ref
      and organization_id <> l.organization_id and current_review and location_id is not null
  ) then
    result := 'needs_review';
  end if;
  if decision is not null then
    update public.business_reviews set current_review = false where location_id = loc and current_review;
    insert into public.business_reviews(organization_id,location_id,business_key,reviewer,status,restricted,facts,evidence)
      values(l.organization_id,loc,ref,auth.uid(),result,direct_denial,fingerprint,
        case when decision->>'outcome' = 'verify' then decision - 'revision' - 'business_ref' else '{}'::jsonb end)
      returning * into previous;
    insert into public.operator_actions(actor_id,organization_id,action,detail)
      values(auth.uid(),l.organization_id,'business_review',jsonb_build_object('status',result,'review_id',previous.id));
    revision := encode(fingerprint,'hex') || previous.id::text;
  end if;
  return jsonb_build_object('status',result) || case when op then
    jsonb_build_object('revision',revision,'category',category) else '{}'::jsonb end;
end;
$$;
revoke execute on function public.business_review(uuid,jsonb) from public, anon, service_role;
grant execute on function public.business_review(uuid,jsonb) to authenticated;
