-- Give existing verified sample reservations the same action as a fresh verification.
-- Use a one-time trigger so no other verification or evidence trigger runs twice.
create trigger attach_reserved_action before update of action_id on public.review_links
  for each row execute function public.propose_verified_review();
update public.review_links r set action_id=null
  where r.action_id is null and r.reserved_for>now() and public.review_still_eligible(r);
drop trigger attach_reserved_action on public.review_links;

-- New offers use tomorrow's capacity. After midnight, approvals can still be
-- waiting for this morning too. Only expose aggregate counts for those slots.
create or replace function public.review_capacity(loc uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  l public.locations;
  delivery timestamptz;
  places integer;
begin
  select * into l from public.locations where id=loc;
  if not found or auth.uid() is null or public.is_operator()
    or not public.is_org_member(l.organization_id) or l.time_zone is null then return null; end if;
  delivery := (((now() at time zone l.time_zone)::date + 1) + time '10:00') at time zone l.time_zone;
  places := public.sample_review_pool(l.organization_id,delivery);
  if places is null then return null; end if;
  return jsonb_build_object('scheduled_at',delivery,'month',date_trunc('month',delivery at time zone 'UTC')::date,
    'waiting',coalesce((
      select jsonb_agg(jsonb_build_object('scheduled_at',slots.reserved_for,
        'remaining',public.sample_review_pool(l.organization_id,slots.reserved_for))
        order by slots.reserved_for)
      from (select distinct r.reserved_for from public.review_links r
        join public.actions a on a.id=r.action_id
        where r.location_id=loc and r.released_at is null and a.status='proposed'
          and r.reserved_for>now()) slots
    ),'[]'::jsonb),
    'remaining',places,'owner_notice',places=0 and exists(
      select 1 from public.memberships m where m.organization_id=l.organization_id
        and m.role='owner' and m.user_id=auth.uid()));
end;
$$;

-- A notice hold can stop a claim. Expiry runs independently of claims.
create or replace function public.lapse_actions() returns integer
language plpgsql security definer set search_path='' as $$
declare
  lapsed integer;
begin
  update public.actions
  set status='lapsed', lapsed_at=now(), lapse_reason='expired'
  where (status='proposed' and lapses_at<=now())
    or (status='approved' and kind='review_request' and subject like 'invitation:%'
      and not_before+interval '15 minutes'<=now());
  get diagnostics lapsed = row_count;
  return lapsed;
end;
$$;

-- An exhausted pool can reopen. An invitation that already reserved cannot.
-- Keep cancellation available independently of the offer.
create or replace function public.sample_review_place(link_token uuid, change jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  org uuid;
  r public.review_links;
  delivery timestamptz;
  op text := change->>'step';
begin
  select o.id into org from public.organizations o
    join public.locations l on l.organization_id=o.id
    join public.review_links t on t.location_id=l.id
    where t.token=link_token and o.is_test for update of o;
  if not found then return false; end if;
  -- Cancellation and exclusion both lock the action before the link.
  perform 1 from public.actions a join public.review_links t on t.action_id=a.id
    where t.token=link_token for update of a;
  select * into r from public.review_links where token=link_token for update;
  if not found then return false; end if;
  if op in ('cancel','decline','expire','fail') then
    if r.reserved_for is null or r.released_at is not null
      or (op='cancel' and r.cancellation_receipt is distinct from (change->>'receipt')::uuid)
      or (op='expire' and now() < r.reserved_for + interval '15 minutes') then return false; end if;
    update public.review_links set released_at=now(), release_reason=op where token=link_token;
    return true;
  end if;
  if (public.open_review_link(link_token)->'sample_offer') is null then return false; end if;
  delivery := ((r.transaction_day + 1) + time '10:00') at time zone r.zone;
  if coalesce(public.sample_review_pool(org,delivery),0)<1 then return false; end if;
  if op='available' then return r.verified_at is null; end if;
  if op is distinct from 'reserve' or r.verified_at is not null
    or coalesce(change->>'address_key','') !~ '^[a-f0-9]{64}$'
    or change->>'receipt' is null or change->>'consent_version' is null
    or change->>'requested_at' is null then return false; end if;
  update public.review_links set reserved_for=delivery,verified_at=now(),
    verification_key=change->>'address_key',requested_at=(change->>'requested_at')::timestamptz,
    consent_version=(change->>'consent_version')::date,cancellation_receipt=(change->>'receipt')::uuid
    where token=link_token;
  return true;
end;
$$;

-- Reservation changes take the organization lock first. Lock the actions in
-- order before a terminal transition releases any link.
create or replace function public.approve_review_requests(loc uuid) returns integer
language plpgsql security definer set search_path='' as $$
declare
  caller uuid := auth.uid();
  batch uuid := gen_random_uuid();
  approved integer := 0;
  r public.review_links;
begin
  perform 1 from public.organizations o join public.locations l on l.organization_id=o.id
    where l.id=loc and o.is_test and caller is not null and not public.is_operator()
      and public.is_org_member(o.id) and o.closing_at is null for update of o;
  if not found then return null; end if;
  for r in select t.* from public.review_links t join public.actions a on a.id=t.action_id
    where t.location_id=loc and t.released_at is null and a.status='proposed'
    order by a.id for update of a
  loop
    if r.reserved_for<=clock_timestamp() or not public.review_still_eligible(r) then
      update public.actions set status='lapsed',lapsed_at=now(),
        lapse_reason=case when r.reserved_for<=clock_timestamp() then 'expired' else 'out_of_date' end
        where id=r.action_id;
    else
      update public.actions set status='approved',approved_by=caller,approved_at=now(),
        approved_by_email=(select email from auth.users where id=caller),review_batch=batch
        where id=r.action_id;
      approved := approved+1;
    end if;
  end loop;
  return approved;
end;
$$;
