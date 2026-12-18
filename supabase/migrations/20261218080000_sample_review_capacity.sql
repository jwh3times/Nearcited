-- A single, terminal reservation per transaction. Existing links keep their grants
-- (no direct access). A reservation never writes allowance_use or queues a send.
alter table public.review_links
  add column reserved_for timestamptz,
  add column verified_at timestamptz,
  add column verification_key text,
  add column requested_at timestamptz,
  add column consent_version date,
  add column cancellation_receipt uuid,
  add column released_at timestamptz,
  add column release_reason text check (release_reason in ('cancel','decline','expire','fail'));
create index review_links_reserved on public.review_links(location_id,reserved_for)
  where reserved_for is not null and released_at is null;

-- Compute the delivery instant from the local calendar before choosing a UTC bucket.
create function public.sample_review_pool(org uuid, delivery timestamptz)
returns integer language sql stable security definer set search_path='' as $$
  with bounds as (
    select date_trunc('month',delivery at time zone 'UTC') as first_day,
      (delivery at time zone 'UTC')::date as target
  ), held as (
    select count(*) as monthly,
      count(*) filter(where (r.reserved_for at time zone 'UTC')::date=b.target) as daily
    from public.review_links r join public.locations l on l.id=r.location_id cross join bounds b
    where l.organization_id=org and r.released_at is null
      and r.reserved_for >= (b.first_day at time zone 'UTC')
      and r.reserved_for < ((b.first_day + interval '1 month') at time zone 'UTC')
      and r.reserved_for + interval '15 minutes' > now()
  ), spent as (
    select coalesce(sum(u.used),0) as units from public.allowance_use u cross join bounds b
    where u.organization_id=org and u.kind='review_requests' and u.month=b.first_day::date
  )
  select greatest(0,least(10-h.daily,100-h.monthly-s.units,
    case when o.allowances->'review_requests'='true'::jsonb then 100
      else coalesce((o.allowances->>'review_requests')::bigint,0)*o.max_locations end
    - h.monthly - s.units))::integer
  from public.organizations o cross join held h cross join spent s
  where o.id=org and o.is_test and o.closing_at is null and delivery is not null;
$$;
revoke execute on function public.sample_review_pool(uuid,timestamptz) from public,anon,authenticated,service_role;

-- Only the aggregate is visible to members. No link, receipt or fingerprint is returned.
create function public.review_capacity(loc uuid) returns jsonb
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
    'remaining',places,'owner_notice',places=0 and exists(
      select 1 from public.memberships m where m.organization_id=l.organization_id
        and m.role='owner' and m.user_id=auth.uid()));
end;
$$;
revoke execute on function public.review_capacity(uuid) from public,anon,service_role;
grant execute on function public.review_capacity(uuid) to authenticated;

-- Only a synthetic Worker exercise may attest to verification. Never accept a
-- supplied location, plan, date of delivery, or pool size. Serialize every change
-- on the organization before reading the balance in a fresh statement.
create function public.sample_review_place(link_token uuid, change jsonb) returns boolean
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
  if op='available' then return true; end if;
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
revoke execute on function public.sample_review_place(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.sample_review_place(uuid,jsonb) to service_role;
