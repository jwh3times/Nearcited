-- Only the outcome is visible to members. Provider IDs stay on the restricted link.
alter table public.review_links add column provider_id uuid unique;
-- Retain the original response and the subsequent outcome separately.
alter table public.review_consents add column sample_result text
  check (sample_result in ('accepted','delivered','failed','expired','late'));
create or replace function public.review_consent(link_token uuid, fingerprint text) returns jsonb
language sql stable security definer set search_path='' as $$
  select (to_jsonb(c) - 'address_key' - 'hold_case' - 'hold_until' - 'sample_match'
    - 'sample_at' - 'sample_response' - 'sample_result') || jsonb_build_object('outcome',
      coalesce('sample_' || coalesce(c.sample_result,c.sample_response),c.outcome))
  from public.review_consents c where invitation=link_token and address_key=fingerprint
    and (expires_at>now() or hold_until>now());
$$;

alter table public.actions add column review_delivery text
  check (review_delivery in ('accepted','unknown','delivered','failed','expired','late'));
grant select(review_delivery) on public.actions to authenticated,service_role;

update public.actions a set review_delivery=c.sample_response
  from public.review_links r join public.review_consents c on c.invitation=r.token
  where r.action_id=a.id and c.sample_response is not null;

-- A delivered unit still counts against the day but is already in monthly usage.
create or replace function public.sample_review_balance(org uuid, delivery timestamptz, instant timestamptz)
returns integer language sql stable security definer set search_path='' as $$
  with bounds as (
    select date_trunc('month',delivery at time zone 'UTC') as first_day,
      (delivery at time zone 'UTC')::date as target
  ), held as (
    select count(*) filter(where a.review_delivery is distinct from 'delivered') as monthly,
      count(*) filter(where (r.reserved_for at time zone 'UTC')::date=b.target) as daily
    from public.review_links r join public.locations l on l.id=r.location_id left join public.review_consents c on c.invitation=r.token left join public.actions a on a.id=r.action_id cross join bounds b
    where l.organization_id=org
      and r.reserved_for >= (b.first_day at time zone 'UTC')
      and r.reserved_for < ((b.first_day + interval '1 month') at time zone 'UTC')
      and case when c.sample_at is not null then
        a.review_delivery='delivered' or (a.review_delivery in ('accepted','unknown')
          and c.sample_at+interval '24 hours'>instant)
        else r.released_at is null and r.reserved_for+interval '15 minutes'>instant end
  ), spent as (
    select coalesce(sum(u.used),0) as units from public.allowance_use u cross join bounds b
    where u.organization_id=org and u.kind='review_requests' and u.month=b.first_day::date
  )
  select least(10-h.daily,100-h.monthly-s.units,
    case when o.allowances->'review_requests'='true'::jsonb then 100
      else coalesce((o.allowances->>'review_requests')::bigint,0)*o.max_locations end
    - h.monthly - s.units)::integer
  from public.organizations o cross join held h cross join spent s
  where o.id=org and o.is_test and o.closing_at is null and delivery is not null;
$$;

-- Serialize with reservations and handoffs. The database clock, never an event's
-- claimed timestamp, decides whether a delivery is billable.
create function public.reconcile_sample_delivery(action uuid, provider uuid, event text)
returns void language plpgsql security definer set search_path='' as $$
declare
  org uuid;
  delivery public.review_links;
  state text;
  started timestamptz;
  result text;
begin
  if provider is null or event is null or event not in ('accepted','delivered','failed') then return; end if;
  select o.id into org from public.actions a join public.locations l on l.id=a.location_id
    join public.organizations o on o.id=l.organization_id
    where a.id=action and o.is_test for update of o;
  if not found then return; end if;
  select review_delivery into state from public.actions where id=action for update;
  if state is null or state in ('delivered','late','failed') then return; end if;
  select * into delivery from public.review_links where action_id=action for update;
  if not found or (delivery.provider_id is not null and delivery.provider_id<>provider) then return; end if;
  select sample_at into started from public.review_consents where invitation=delivery.token;
  if started is null then return; end if;
  if delivery.provider_id is null then
    update public.review_links set provider_id=provider where token=delivery.token;
  end if;
  result := event;
  if started+interval '24 hours'<=public.review_clock() then
    result := case when event='delivered' then 'late' else 'expired' end;
  end if;
  if result='delivered' then
    insert into public.allowance_use(organization_id,kind,month,used)
      values(org,'review_requests',date_trunc('month',delivery.reserved_for at time zone 'UTC')::date,1)
      on conflict(organization_id,kind,month) do update set used=allowance_use.used+1;
  end if;
  update public.actions set review_delivery=result where id=action;
  update public.review_consents set sample_result=result where invitation=delivery.token;
end;
$$;
revoke execute on function public.reconcile_sample_delivery(uuid,uuid,text)
  from public,anon,authenticated,service_role;

-- Capacity expires at the deadline even between sweeps. Surface repeated
-- uncertainty in an organization without disclosing an address or action ID.
create function public.settle_sample_reviews() returns integer
language plpgsql security definer set search_path='' as $$
declare
  instant timestamptz := public.review_clock();
  alerts integer;
begin
  with timed_out as (
    update public.actions a set review_delivery='expired'
    from public.review_links r join public.review_consents c on c.invitation=r.token
    where a.id=r.action_id and a.review_delivery in ('accepted','unknown')
      and c.sample_at<=instant-interval '24 hours'
    returning r.token
  )
  update public.review_consents set sample_result='expired'
    where invitation in (select token from timed_out);
  select count(*) into alerts from (
    select l.organization_id from public.actions a
    join public.locations l on l.id=a.location_id
    join public.review_links r on r.action_id=a.id
    join public.review_consents c on c.invitation=r.token
    where (a.review_delivery='unknown' and c.sample_at>instant-interval '24 hours')
       or (a.review_delivery='expired' and c.sample_at>instant-interval '48 hours')
    group by l.organization_id having count(*)>=2
  ) repeated;
  return alerts;
end;
$$;
revoke execute on function public.settle_sample_reviews() from public,anon,authenticated;
grant execute on function public.settle_sample_reviews() to service_role;

-- Reuse the existing write-only capability after signed event verification.
create or replace function public.record_review_stop(capability text, message jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare c public.review_mail_choices;
begin
  if length(coalesce(capability,''))<32 or
    not exists (select 1 from public.review_stop_config
      where digest = encode(sha256(convert_to(capability,'UTF8')),'hex')) then
    raise exception 'denied' using errcode='42501';
  end if;
  if message ? 'delivery' then
    perform public.reconcile_sample_delivery((message#>>'{delivery,action_id}')::uuid,
      (message#>>'{delivery,provider_id}')::uuid,message#>>'{delivery,event}');
  elsif message ? 'stopped' then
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

create or replace function public.sample_review_handoff(action uuid, simulation jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  r public.review_links;
  a public.actions;
  choice public.review_mail_choices;
  org public.organizations;
  instant timestamptz;
  checked timestamptz;
  identity_key bytea;
  response text := simulation->>'response';
begin
  -- Same lock order as withdraw_review. Re-read the choice after waiting.
  select c.* into choice from public.review_links t join public.review_mail_choices c
    on c.receipt=t.cancellation_receipt and c.invitation=t.token where t.action_id=action;
  if not found then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(choice.fingerprint,0));
  select * into org from public.organizations where id=choice.organization_id and is_test for update;
  if not found then return false; end if;
  select * into a from public.actions where id=action and status='approved'
    and kind='review_request' and subject like 'invitation:%' for update;
  if not found then return false; end if;
  select * into r from public.review_links where action_id=action and location_id=a.location_id
    and token=choice.invitation and released_at is null and reserved_for is not null for update;
  if not found then return false; end if;
  select * into choice from public.review_mail_choices where receipt=r.cancellation_receipt
    and cancelled_at is null for update;
  if not found then return false; end if;
  instant := public.review_clock();
  if instant<r.reserved_for then return false; end if;
  if instant>=r.reserved_for+interval '15 minutes' then
    update public.actions set status='lapsed',lapsed_at=instant,lapse_reason='expired' where id=action;
    return false;
  end if;
  if not coalesce(simulation @> '{"activated":true,"sender":true,"unsubscribe":true,"complaints":true,"bounces":true}',false)
    or response is null or response not in ('accepted','temporary','unknown','failed')
    or a.attempts>=3 or simulation->'attempt' is distinct from to_jsonb(a.attempts+1)
    or public.organization_held(org.id) then return false; end if;
  checked := (simulation->>'checked_at')::timestamptz;
  if checked is null or checked>instant or checked<greatest(r.reserved_for,instant-interval '1 minute')
    then return false; end if;

  identity_key := sha256(choice.business_key || convert_to(choice.fingerprint,'UTF8'));
  if a.not_before is distinct from r.reserved_for or a.approved_at is null
    or a.approved_at>=r.reserved_for or choice.expires_at<=instant
    or r.reserved_for is distinct from (((r.transaction_day+1)+time '10:00') at time zone r.zone)
    or not public.review_still_eligible(r)
    or not exists(select 1 from public.review_consents c join public.business_reviews b on b.id=r.review_id
      where c.invitation=r.token and c.adult and c.nc_resident and c.expires_at>instant
        and c.business_key=encode(choice.business_key,'hex') and b.business_key=choice.business_key
        and b.organization_id=org.id and c.transaction_id=r.transaction_id and c.zone=r.zone)
    or (a.approved_under is null and (a.review_batch is null or not exists(
      select 1 from public.memberships m where m.organization_id=org.id and m.user_id=a.approved_by)))
    or (a.approved_under is not null and (a.always_asks or not (org.allowances ? 'standing_permission')
      or not exists(select 1 from public.standing_permissions s where s.id=a.approved_under
        and s.organization_id=org.id and s.kind=a.kind and s.ended_at is null)))
    or exists(select 1 from public.asking_record(org.id,choice.fingerprint) where opted_out or asked_recently)
    or exists(select 1 from public.business_review_stops s where s.business_key=choice.business_key
      and s.fingerprint=choice.fingerprint)
    or exists(select 1 from public.review_consents c where c.sample_match=identity_key
      and c.sample_at>instant-interval '12 months')
    then return false; end if;

  -- This request already holds a place, so zero remaining is enough.
  if coalesce(public.sample_review_balance(org.id,r.reserved_for,instant),-1)<0 then return false; end if;

  -- The action ID is the fake provider's stable key. Only a definitive
  -- temporary rejection allows the next numbered attempt.
  instant := public.review_clock();
  if instant>=r.reserved_for+interval '15 minutes' then
    update public.actions set status='lapsed',lapsed_at=instant,lapse_reason='expired' where id=action;
    return false;
  end if;
  if instant>checked+interval '1 minute' then return false; end if;
  if not exists(select 1 from public.memberships m where m.organization_id=org.id and m.role='owner'
    and public.merchant_renewal_at(r.location_id,m.user_id,instant)->>'state'='current')
    then return false; end if;
  update public.actions set attempts=attempts+1 where id=action;
  if response in ('accepted','unknown') then
    update public.review_links set provider_id=case when response='accepted'
      then coalesce((simulation->>'provider_id')::uuid,action) end where token=r.token;
    update public.actions set review_delivery=response where id=action;
    update public.review_consents set sample_match=identity_key,sample_at=instant,
      sample_response=response where invitation=r.token;
  end if;
  if response='accepted' then
    update public.actions set status='done',done_at=instant where id=action;
  elsif response<>'temporary' or a.attempts=2 then
    update public.actions set status='failed',failed_at=instant,
      failure=case when response='unknown' then 'Sample delivery could not be confirmed.'
        else 'Sample delivery was rejected.' end where id=action;
  end if;
  return true;
end;
$$;
