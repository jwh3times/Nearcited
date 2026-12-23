-- ADR 0037. Deletes a customer's readable and masked address on schedule, and keeps only the
-- evidence, the duplicate checks and the stops it authorizes.
--
-- The Worker deployed before this migration keeps working. Everything it calls keeps its name and
-- its answer. It never prepares a sample request with an address, so nothing here holds one for it.

-- The address a customer typed for one simulated request. Every row carries the moment it is
-- deleted at the latest, and nothing reads it after that. Only the functions below reach it.
-- It goes with its location, and with the receipt it was given for.
create table public.review_addresses (
  receipt uuid primary key references public.review_mail_choices on delete cascade,
  location_id uuid not null references public.locations on delete cascade,
  address text not null check (address ~ '^[^@[:space:]]+@example\.test$' and char_length(address)<=254),
  delete_at timestamptz not null
);
create index review_address_location on public.review_addresses(location_id);
create index review_address_expiry on public.review_addresses(delete_at);
alter table public.review_addresses enable row level security;
revoke all on public.review_addresses from public,anon,authenticated,service_role;
create policy no_direct_access on public.review_addresses for all using (false) with check (false);

-- A cancelled choice and an ended request need no address, whoever or whatever ended them.
create function public.forget_review_address() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='review_links' then
    delete from public.review_addresses where receipt=new.cancellation_receipt;
  else
    delete from public.review_addresses where receipt=new.receipt;
  end if;
  return null;
end;
$$;
revoke execute on function public.forget_review_address() from public,anon,authenticated,service_role;
create trigger forget_cancelled_address after update of cancelled_at on public.review_mail_choices
  for each row when (old.cancelled_at is null and new.cancelled_at is not null)
  execute function public.forget_review_address();
create trigger forget_released_address after update of released_at on public.review_links
  for each row when (old.released_at is null and new.released_at is not null)
  execute function public.forget_review_address();

-- When these locations stop using review requests, every simulated request not yet handed over
-- ends, and every address goes, verified or not. Actions before links, as everywhere else.
create function public.end_sample_reviews(locs uuid[]) returns void
language plpgsql security definer set search_path='' as $$
begin
  update public.actions a set status='lapsed',lapsed_at=public.review_clock(),lapse_reason='turned_off'
    where a.location_id=any(locs) and a.kind='review_request' and a.subject like 'invitation:%'
      and a.status in ('proposed','approved');
  delete from public.review_addresses where location_id=any(locs);
end;
$$;
revoke execute on function public.end_sample_reviews(uuid[]) from public,anon,authenticated,service_role;

create function public.stop_sample_reviews() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform public.end_sample_reviews(case when tg_table_name='locations' then array[new.id]
    else array(select id from public.locations where organization_id=new.id) end);
  return null;
end;
$$;
revoke execute on function public.stop_sample_reviews() from public,anon,authenticated,service_role;
create trigger stop_paused_reviews after update of paused_by_plan on public.locations
  for each row when (new.paused_by_plan and not old.paused_by_plan)
  execute function public.stop_sample_reviews();
create trigger stop_unincluded_reviews after update of allowances,closing_at on public.organizations
  for each row when ((old.allowances ? 'review_requests' and not new.allowances ? 'review_requests')
    or (old.closing_at is null and new.closing_at is not null))
  execute function public.stop_sample_reviews();

-- A business review that no longer stands, whether denied, replaced or out of date, leaves nothing
-- that may be sent. Its requests end, and so does every address typed for one of its invitations.
create function public.end_retired_reviews() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.actions a set status='lapsed',lapsed_at=public.review_clock(),lapse_reason='out_of_date'
    from public.review_links r where r.review_id=new.id and r.action_id=a.id
      and a.status in ('proposed','approved');
  delete from public.review_addresses a using public.review_mail_choices c, public.review_links r
    where c.receipt=a.receipt and r.token=c.invitation and r.review_id=new.id;
  return null;
end;
$$;
revoke execute on function public.end_retired_reviews() from public,anon,authenticated,service_role;
create trigger end_retired_reviews after update of current_review on public.business_reviews
  for each row when (old.current_review and not new.current_review)
  execute function public.end_retired_reviews();

-- Turning review requests off, or the plan pausing them, also ends the simulated requests, which
-- name no connection. Otherwise as before.
create or replace function public.stop_review_requests() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.actions a
  set status = 'lapsed', lapsed_at = now(), lapse_reason = 'turned_off', due_at = null
  where a.connection_id = new.id
    and a.kind = 'review_request'
    and (
      a.status = 'proposed'
      or (a.status = 'approved' and a.carrying_since is null and a.allowance_month is null)
    );
  delete from public.customer_contacts c
  using public.review_request_settings s
  where s.connection_id = new.id and c.location_id = s.location_id;
  perform public.end_sample_reviews(array(select s.location_id from public.review_request_settings s
    where s.connection_id=new.id and s.location_id is not null));
  return new;
end;
$$;

-- Whether the invitation's location turned review requests off. One that never turned them on has
-- not. Call it with the organization locked: it locks the connection against a disconnection under
-- way, which would not see a request made meanwhile.
create function public.reviews_turned_off(link_token uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.connections n join public.review_request_settings s on s.connection_id=n.id
    join public.review_links r on r.location_id=s.location_id
    where r.token=link_token and s.released_at is null
      and n.status not in ('paused','removing','removed') for share of n;
  return not found and exists(select from public.review_request_settings s
    join public.review_links r on r.location_id=s.location_id where r.token=link_token);
end;
$$;
revoke execute on function public.reviews_turned_off(uuid) from public,anon,authenticated,service_role;

-- `prepare` also takes the address, and holds it while its code can be entered: ten minutes, or
-- until the transaction's day ends where the business is. `reserve` needs it still held, and keeps
-- it until the delivery window closes. `forget` deletes one whose last attempt was used.
create or replace function public.sample_review_place(link_token uuid, change jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  c public.review_mail_choices;
  op text := change->>'step';
  fp text;
  org uuid;
  business bytea;
  mail text := change->>'address';
begin
  if op='forget' then
    delete from public.review_addresses a using public.review_links r
      where a.receipt=(change->>'receipt')::uuid and r.token=link_token
        and r.location_id=a.location_id
        and r.cancellation_receipt is distinct from a.receipt;
    return found;
  end if;
  if op='available' then
    return public.reserve_review_place(link_token,change) and not public.reviews_turned_off(link_token);
  end if;
  if op not in ('prepare','reserve') then return public.reserve_review_place(link_token,change); end if;
  select * into c from public.review_mail_choices where receipt=(change->>'receipt')::uuid;
  -- Existing worker simulations never registered a receipt. Do not let them bypass a prepared link.
  if op='reserve' and not found then
    if exists(select 1 from public.review_mail_choices where invitation=link_token) then return false; end if;
    perform 1 from public.organizations o join public.locations l on l.organization_id=o.id
      join public.review_links r on r.location_id=l.id where r.token=link_token for update of o;
    if public.reviews_turned_off(link_token) then return false; end if;
    return public.reserve_review_place(link_token,change);
  end if;
  fp := case when op='prepare' then change->>'fingerprint' else c.fingerprint end;
  if fp is null or fp !~ '^[a-f0-9]{64}$' then return false; end if;
  -- Refused here, so a failed insert never writes the address to the database's log.
  if op='prepare' and (coalesce(mail,'') !~ '^[^@[:space:]]+@example\.test$' or char_length(mail)>254)
    then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(fp,0));
  select o.id,b.business_key into org,business from public.review_links r
    join public.business_reviews b on b.id=r.review_id
    join public.organizations o on o.id=b.organization_id
    where r.token=link_token and o.is_test for update of o;
  if not found or public.reviews_turned_off(link_token) or (select opted_out from public.asking_record(org,fp))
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
  if op='prepare' then
    insert into public.review_addresses(receipt,location_id,address,delete_at)
      select (change->>'receipt')::uuid,r.location_id,mail,
        least(now()+interval '10 minutes',(r.transaction_day+1)::timestamp at time zone r.zone)
      from public.review_links r where r.token=link_token
      on conflict (receipt) do update set address=excluded.address,delete_at=excluded.delete_at;
    return true;
  end if;
  -- A request that could not be delivered never takes a place.
  perform 1 from public.review_addresses where receipt=c.receipt and delete_at>now() for update;
  if not found or not public.reserve_review_place(link_token,change) then return false; end if;
  update public.review_addresses a set delete_at=r.reserved_for+interval '15 minutes'
    from public.review_links r where r.token=link_token and a.receipt=c.receipt;
  return true;
end;
$$;

-- The winning handoff takes the address with it. Acceptance is recorded and the readable copy
-- deleted in one step, so a lost response leaves neither an address nor a second try.
create or replace function public.sample_review_message(action uuid, simulation jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  message jsonb;
  mail text;
begin
  -- Nothing can be delivered without the address. A late handoff goes on, to end the request.
  if exists(select from public.review_links r where r.action_id=action
    and public.review_clock()<r.reserved_for+interval '15 minutes'
    and not exists(select from public.review_addresses a where a.receipt=r.cancellation_receipt))
    then return null; end if;
  if not public.sample_review_handoff(action,simulation) then return null; end if;
  if simulation->>'response'='accepted' then
    delete from public.review_addresses a using public.review_links r
      where r.action_id=action and a.receipt=r.cancellation_receipt returning a.address into mail;
    if mail is null then raise exception 'No address for the accepted request'; end if;
  end if;
  select jsonb_build_object('address',mail,'business',l.name,'form',r.form,'receipt',r.cancellation_receipt,
    'reply_email',b.evidence->>'reply_email','postal_address',b.evidence->>'postal_address',
    'wording',s.email_wording) into message
    from public.review_links r join public.locations l on l.id=r.location_id
    join public.business_reviews b on b.id=r.review_id
    join public.merchant_setups s on s.review_id=b.id
    where r.action_id=action and s.email_wording='2026-12-21' and s.tested_at is not null
    limit 1;
  if message is null then raise exception 'No approved sample message'; end if;
  return message;
end;
$$;

-- The wording that tells the customer when their address is deleted.
alter table public.review_consents drop constraint review_consents_consent_version_check;
alter table public.review_consents add constraint review_consents_consent_version_check
  check (consent_version in (date '2026-12-18',date '2026-12-22'));

-- A contact from a copied receipt goes as soon as its request is sent, declined or lapses. A failed
-- one is kept while a member can ask for it again.
create function public.forget_asked_contact() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from public.customer_contacts where id=new.contact_id;
  return null;
end;
$$;
revoke execute on function public.forget_asked_contact() from public,anon,authenticated,service_role;
create trigger forget_asked_contact after update of status on public.actions
  for each row when (new.kind='review_request' and new.contact_id is not null
    and new.status is distinct from old.status and new.status in ('done','declined','lapsed'))
  execute function public.forget_asked_contact();

-- An action's summary names the customer by their masked address. Members, the owners' download and
-- their daily notice all read it there, so it goes with the contact, however the contact went.
create function public.forget_masked_contact() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.actions set summary=replace(summary,old.masked,'a customer')
    where location_id=old.location_id and kind='review_request' and subject='contact:' || old.id;
  return null;
end;
$$;
revoke execute on function public.forget_masked_contact() from public,anon,authenticated,service_role;
create trigger forget_masked_contact after delete on public.customer_contacts
  for each row execute function public.forget_masked_contact();
-- Those whose contact is gone already.
update public.actions a set summary=regexp_replace(summary,'[^[:space:]]•••@[^[:space:]]+','a customer')
  where kind='review_request' and subject like 'contact:%' and summary like '%•••@%'
    and not exists(select from public.customer_contacts c where 'contact:' || c.id=a.subject);

-- What the triggers above did not reach: contacts of requests that ended before this migration, of
-- failed ones, and of customers nobody was ever asked about, once the week after the job is over.
create or replace function public.drop_spent_contacts_only() returns integer
language sql security definer set search_path='' as $$
  with dropped as (
    delete from public.customer_contacts c using public.locations l
    where l.id=c.location_id
      and not exists(select from public.actions a
        where a.contact_id=c.id and a.status in ('proposed','approved'))
      and (exists(select from public.actions a where a.contact_id=c.id
          and (a.status in ('done','declined','lapsed') or a.lapses_at<=now()))
        or (c.status='ready' and ((c.job_day+7)+time '10:00') at time zone coalesce(l.time_zone,'UTC')<=now()))
    returning 1
  )
  select count(*)::integer from dropped;
$$;

-- A resubscription proves the customer lifted their own stop, so it is consent evidence and a
-- documented case can keep it, on the terms of review_consent_hold(). The other kinds are what a
-- customer asked for, and end on their day. Null ends that case's hold.
alter table public.privacy_requests add column hold_case uuid, add column hold_until timestamptz;
create function public.privacy_request_hold(request uuid, case_id uuid, until_at timestamptz)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if case_id is null then return false; end if;
  if until_at is null then
    update public.privacy_requests set hold_case=null,hold_until=null
      where id=request and hold_case=case_id;
  else
    update public.privacy_requests set hold_case=case_id,hold_until=until_at
      where id=request and kind='resubscribe' and isfinite(until_at) and until_at>now()
        and (expires_at>now() or hold_until>now())
        and (hold_until is null or hold_until<=now() or hold_case=case_id);
  end if;
  return found;
end;
$$;
revoke execute on function public.privacy_request_hold(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.privacy_request_hold(uuid,uuid,timestamptz) to service_role;

-- The first step after restoring a backup, before the Workers run again. A customer may have
-- cancelled or stopped since the backup, and the restored rows cannot say so. So every request not
-- yet sent ends and every readable address goes: only the customer can ask again. Returns how many
-- requests ended. The database's owner runs it by hand, and no API role may.
create function public.end_reviews_after_restore() returns integer
language plpgsql security definer set search_path='' as $$
declare ended integer;
begin
  -- What a request took from the month is given back, as finish_action() would.
  perform public.release_allowance(l.organization_id,t.allowance,a.allowance_month)
    from public.actions a join public.locations l on l.id=a.location_id
      join public.action_kind_terms t on t.kind=a.kind
    where a.kind='review_request' and a.status='approved' and a.allowance_month is not null;
  update public.actions set status='lapsed',lapsed_at=now(),lapse_reason='out_of_date',
      due_at=null,carrying_since=null,allowance_month=null
    where kind='review_request' and status in ('proposed','approved');
  get diagnostics ended = row_count;
  delete from public.review_addresses;
  delete from public.customer_contacts;
  perform public.drop_spent_contacts();
  return ended;
end;
$$;
revoke execute on function public.end_reviews_after_restore() from public,anon,authenticated,service_role;

-- Runs every five minutes, in a transaction of its own, so nothing else that fails brings an address
-- back. It also takes one stored while its business review was being retired. Returns how many.
create function public.drop_review_addresses() returns integer
language sql security definer set search_path='' as $$
  with dropped as (
    delete from public.review_addresses a where delete_at<=public.review_clock()
      or not exists(select from public.review_mail_choices c
        join public.review_links r on r.token=c.invitation
        join public.business_reviews b on b.id=r.review_id
        where c.receipt=a.receipt and b.current_review)
    returning 1
  )
  select count(*)::integer from dropped;
$$;
revoke execute on function public.drop_review_addresses() from public,anon,authenticated;
grant execute on function public.drop_review_addresses() to service_role;

-- Runs every quarter of an hour. Returns how many contacts it deleted.
create or replace function public.drop_spent_contacts() returns integer
language plpgsql security definer set search_path='' as $$
begin
  update public.review_consents set sample_match=null
    where sample_match is not null and sample_at<=now()-interval '12 months';
  delete from public.review_mail_choices where expires_at<=now();
  delete from public.review_consents where expires_at<=now() and (hold_until is null or hold_until<=now());
  update public.review_links set verification_key=null,requested_at=null,consent_version=null
    where verification_key is not null and verified_at<=now()-interval '3 years';
  delete from public.privacy_requests where expires_at<=now() and (hold_until is null or hold_until<=now());
  delete from public.business_holds where expires_at<=now();
  return public.drop_spent_contacts_only();
end;
$$;
