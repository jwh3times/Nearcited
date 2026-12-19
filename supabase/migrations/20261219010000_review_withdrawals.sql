-- The opaque signed receipt works independently of the invitation's lifetime.
-- Only the synthetic worker can register a receipt. Never store the mailbox.
create table public.review_mail_choices (
  receipt uuid primary key,
  invitation uuid not null,
  organization_id uuid not null,
  business_key bytea not null,
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  cancelled_at timestamptz,
  expires_at timestamptz not null default now()+interval '32 days'
);
create index review_choice_mailbox on public.review_mail_choices(fingerprint);
alter table public.review_mail_choices enable row level security;
revoke all on public.review_mail_choices from public,anon,authenticated,service_role;
create policy no_direct_access on public.review_mail_choices for all using(false) with check(false);

-- Identity retention is exercised only for verified sample businesses (ADR 0037).
create table public.business_review_stops (
  business_key bytea not null,
  fingerprint text not null,
  primary key(business_key,fingerprint)
);
alter table public.business_review_stops enable row level security;
revoke all on public.business_review_stops from public,anon,authenticated,service_role;
create policy no_direct_access on public.business_review_stops for all using(false) with check(false);
insert into public.business_review_stops
select distinct b.business_key,s.fingerprint from public.opted_out_addresses s
join public.business_reviews b using(organization_id)
join public.organizations o on o.id=b.organization_id
where o.is_test and b.status='verified' and b.current_review;

-- Serialize a mailbox before taking organization, action and link locks, in that order.
-- A release uses the existing triggers for consent, approval and reserved capacity.
create function public.withdraw_review(fp text, org uuid, single_receipt uuid, business bytea)
returns void language plpgsql security definer set search_path='' as $$
declare ids uuid[];
begin
  perform pg_advisory_xact_lock(hashtextextended(fp,0));
  select array_agg(c.receipt) into ids from public.review_mail_choices c
    where c.fingerprint=fp and c.cancelled_at is null and
      case when single_receipt is not null then c.receipt=single_receipt
           when business is not null then c.business_key=business
           when org is null then true
           else c.organization_id=org end;
  if ids is null then return; end if;
  perform 1 from public.organizations o where o.id in
    (select organization_id from public.review_mail_choices where receipt=any(ids))
    order by o.id for update;
  perform 1 from public.actions a join public.review_links r on r.action_id=a.id
    where r.cancellation_receipt=any(ids) order by a.id for update of a;
  update public.review_mail_choices set cancelled_at=clock_timestamp() where receipt=any(ids);
  update public.review_links set released_at=clock_timestamp(),release_reason='cancel'
    where cancellation_receipt=any(ids) and released_at is null;
end;
$$;
revoke execute on function public.withdraw_review(text,uuid,uuid,bytea) from public,anon,authenticated,service_role;

-- Old workers and queued reports still use the original entry points.
create function public.apply_review_stop() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='stopped_addresses' then
    perform public.withdraw_review(new.fingerprint,null,null,null);
  else
    insert into public.business_review_stops
      select b.business_key,new.fingerprint from public.business_reviews b
      join public.organizations o on o.id=b.organization_id where o.id=new.organization_id
      and o.is_test and b.status='verified' and b.current_review on conflict do nothing;
    perform public.withdraw_review(new.fingerprint,new.organization_id,null,null);
  end if;
  return null;
end;
$$;
revoke execute on function public.apply_review_stop() from public,anon,authenticated,service_role;
create trigger withdraw_organization after insert on public.opted_out_addresses
  for each row execute function public.apply_review_stop();
create trigger withdraw_everywhere after insert on public.stopped_addresses
  for each row execute function public.apply_review_stop();

-- Public API client, write only. The deployment must provision the digest separately.
create function public.record_review_stop(capability text, message jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare c public.review_mail_choices;
begin
  if length(coalesce(capability,''))<32 or
    encode(sha256(convert_to(capability,'UTF8')),'hex') is distinct from
      current_setting('app.review_stop_digest',true) then
    raise exception 'denied' using errcode='42501';
  end if;
  if message ? 'stopped' then
    perform public.stop_address(message#>>'{stopped,fingerprint}',message#>>'{stopped,reason}');
  elsif message ? 'opt_out' then
    perform public.opt_out_address((message#>>'{opt_out,organization_id}')::uuid,message#>>'{opt_out,fingerprint}');
  else
    select * into c from public.review_mail_choices where receipt=(message->>'choice')::uuid
      and expires_at>now() and (not message ? 'sender' or fingerprint=message->>'sender');
    if not found then raise exception 'unavailable'; end if;
    if message->>'scope'='cancel' then
      perform public.withdraw_review(c.fingerprint,c.organization_id,c.receipt,null);
    elsif message->>'scope'='business' then
      -- Only legacy links name an entire organization. A signed receipt
      -- follows its verified identity, even if a location changes hands.
      insert into public.business_review_stops values(c.business_key,c.fingerprint) on conflict do nothing;
      perform public.withdraw_review(c.fingerprint,c.organization_id,null,c.business_key);
    else raise exception 'invalid choice'; end if;
  end if;
end;
$$;
revoke execute on function public.record_review_stop(text,jsonb) from public,authenticated,service_role;
grant execute on function public.record_review_stop(text,jsonb) to anon;

alter function public.sample_review_place(uuid,jsonb) rename to reserve_review_place;
revoke execute on function public.reserve_review_place(uuid,jsonb) from service_role;
create function public.sample_review_place(link_token uuid, change jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  c public.review_mail_choices;
  op text := change->>'step';
  fp text;
  org uuid;
  business bytea;
begin
  if op not in ('prepare','reserve') then return public.reserve_review_place(link_token,change); end if;
  select * into c from public.review_mail_choices where receipt=(change->>'receipt')::uuid;
  -- Existing worker simulations never registered a receipt. Do not let them bypass a prepared link.
  if op='reserve' and not found then
    if exists(select 1 from public.review_mail_choices where invitation=link_token) then return false; end if;
    return public.reserve_review_place(link_token,change);
  end if;
  fp := case when op='prepare' then change->>'fingerprint' else c.fingerprint end;
  if fp is null or fp !~ '^[a-f0-9]{64}$' then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(fp,0));
  select o.id,b.business_key into org,business from public.review_links r
    join public.business_reviews b on b.id=r.review_id
    join public.organizations o on o.id=b.organization_id
    where r.token=link_token and o.is_test for update of o;
  if not found or (select opted_out from public.asking_record(org,fp))
    or exists(select 1 from public.business_review_stops where business_key=business and fingerprint=fp)
    then return false; end if;
  if op='prepare' then
    if not public.reserve_review_place(link_token,'{"step":"available"}') then return false; end if;
    insert into public.review_mail_choices(receipt,invitation,organization_id,business_key,fingerprint)
    values((change->>'receipt')::uuid,link_token,org,business,fp) on conflict do nothing;
  end if;
  if not exists(select 1 from public.review_mail_choices where receipt=(change->>'receipt')::uuid
    and invitation=link_token and fingerprint=fp and cancelled_at is null and expires_at>now())
    then return false; end if;
  if op='prepare' then return true; end if;
  return public.reserve_review_place(link_token,change);
end;
$$;
revoke execute on function public.sample_review_place(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.sample_review_place(uuid,jsonb) to service_role;

alter function public.drop_spent_contacts() rename to drop_spent_contacts_and_consents;
revoke execute on function public.drop_spent_contacts_and_consents() from service_role;
create function public.drop_spent_contacts() returns integer
language plpgsql security definer set search_path='' as $$
begin
  delete from public.review_mail_choices where expires_at<=now();
  return public.drop_spent_contacts_and_consents();
end;
$$;
revoke execute on function public.drop_spent_contacts() from public,anon,authenticated;
grant execute on function public.drop_spent_contacts() to service_role;
