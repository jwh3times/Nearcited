-- Synthetic provider only. The caller cannot supply a clock or recipient.
create function public.review_clock() returns timestamptz language sql volatile
  set search_path='' as $$ select clock_timestamp() $$;
revoke execute on function public.review_clock() from public,anon,authenticated;
grant execute on function public.review_clock() to service_role;

-- Keep the annual match scoped to a business, even after the short-lived
-- cancellation receipt is gone. Never return it in a consent lookup.
alter table public.review_consents add column sample_match bytea, add column sample_at timestamptz;
create index sample_review_match on public.review_consents(sample_match,sample_at)
  where sample_match is not null;
create or replace function public.review_consent(link_token uuid, fingerprint text) returns jsonb
language sql stable security definer set search_path='' as $$
  select to_jsonb(c) - 'address_key' - 'hold_case' - 'hold_until' - 'sample_match' - 'sample_at'
  from public.review_consents c where invitation=link_token and address_key=fingerprint
    and (expires_at>now() or hold_until>now());
$$;

create function public.sample_review_handoff(action uuid, simulation jsonb) returns boolean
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
  held bigint;
  daily bigint;
  spent bigint;
  bucket date;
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

  -- Count the existing hold, including when it took the last available place.
  bucket := date_trunc('month',r.reserved_for at time zone 'UTC')::date;
  select count(*),count(*) filter(where (t.reserved_for at time zone 'UTC')::date=
    (r.reserved_for at time zone 'UTC')::date) into held,daily
    from public.review_links t join public.locations l on l.id=t.location_id
    where l.organization_id=org.id and t.released_at is null
      and t.reserved_for+interval '15 minutes'>instant
      and date_trunc('month',t.reserved_for at time zone 'UTC')::date=bucket;
  select coalesce(sum(u.used),0) into spent from public.allowance_use u
    where u.organization_id=org.id and u.kind='review_requests' and u.month=bucket;
  if daily>10 or held+spent>100 or held+spent>(case
    when org.allowances->'review_requests'='true'::jsonb then 100
    else coalesce((org.allowances->>'review_requests')::bigint,0)*org.max_locations end)
    then return false; end if;

  -- The action ID is the fake provider's stable key. Only a definitive
  -- temporary rejection allows the next numbered attempt.
  instant := public.review_clock();
  if instant>=r.reserved_for+interval '15 minutes' then
    update public.actions set status='lapsed',lapsed_at=instant,lapse_reason='expired' where id=action;
    return false;
  end if;
  if instant>checked+interval '1 minute' then return false; end if;
  update public.actions set attempts=attempts+1 where id=action;
  if response in ('accepted','unknown') then
    update public.review_consents set sample_match=identity_key,sample_at=instant where invitation=r.token;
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
revoke execute on function public.sample_review_handoff(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.sample_review_handoff(uuid,jsonb) to service_role;
