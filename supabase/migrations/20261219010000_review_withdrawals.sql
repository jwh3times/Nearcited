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

-- Keep the deployed RPC in place. Its original reservation logic is private to the wrapper.
create function public.reserve_review_place(link_token uuid, change jsonb) returns boolean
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
revoke execute on function public.reserve_review_place(uuid,jsonb) from public,anon,authenticated,service_role;

create or replace function public.sample_review_place(link_token uuid, change jsonb) returns boolean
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

create or replace function public.drop_spent_contacts() returns integer
language plpgsql security definer set search_path='' as $$
begin
  delete from public.review_mail_choices where expires_at<=now();
  delete from public.review_consents where expires_at<=now() and (hold_until is null or hold_until<=now());
  update public.review_links set verification_key=null,requested_at=null,consent_version=null
    where verification_key is not null and verified_at<=now()-interval '3 years';
  delete from public.business_holds where expires_at<=now();
  return public.drop_spent_contacts_only();
end;
$$;
revoke execute on function public.drop_spent_contacts() from public,anon,authenticated;
grant execute on function public.drop_spent_contacts() to service_role;
