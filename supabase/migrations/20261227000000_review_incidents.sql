-- Watches review requests, stops them when a safeguard fails, and keeps the record of what was done
-- about it (ADR 0043). It enables no delivery: only test organizations have anything to watch.
--
-- The Worker from before this migration keeps working: every function it calls takes and answers what
-- it did, and the new refusals of `operator_review_suspension()` need an incident or a repeated breach.

-- A failure that is ours wherever it shows, so it stops every business.
create function public.critical_incident(kind text) returns boolean
language sql immutable set search_path='' as $$
  select kind in ('unauthorized','duplicate','misdirected','post_stop','suppression','breach');
$$;
create function public.incident_scope(org uuid, loc uuid) returns text
language sql immutable set search_path='' as $$
  select case when loc is not null then 'location' when org is not null then 'organization' else 'service' end;
$$;
revoke execute on function public.critical_incident(text),public.incident_scope(uuid,uuid)
  from public,anon,authenticated,service_role;

-- One failure of a safeguard, from the moment it stopped requests to the moment it was dealt with.
-- `evidence` holds references alone: the requests' actions, or a privacy request. No customer detail.
create table public.review_incidents (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('unauthorized','duplicate','misdirected','post_stop','suppression','breach',
    'complaints','overdue_deletion','delivery_failures','sensitive_intake','eligibility','rates')),
  severity text not null generated always as (case when public.critical_incident(kind)
    then 'critical' else 'high' end) stored,
  scope text not null check (scope in ('location','organization','service')),
  -- Kept without them once the account is gone: the record is about our safeguard, not the business.
  organization_id uuid references public.organizations(id) on delete set null,
  location_id uuid references public.locations(id) on delete set null,
  evidence uuid[] not null default '{}',
  opened_at timestamptz not null,
  opened_by uuid references auth.users(id) on delete set null,
  alerted_at timestamptz,
  suspension_id uuid references public.review_suspensions(id) on delete set null,
  contained_at timestamptz,
  owner_at timestamptz,
  counsel_at timestamptz,
  assessed_at timestamptz,
  notify text check (notify in ('required','not_required')),
  notified_at timestamptz,
  fixed_at timestamptz,
  retested_at timestamptz,
  closed_at timestamptz,
  -- When the sweep last saw that the email provider's reports can be recorded. Of `complaints` alone.
  reports_at timestamptz,
  check ((assessed_at is null)=(notify is null)),
  check (severity='high' or scope='service'),
  check (scope<>'service' or (organization_id is null and location_id is null))
);
create index review_incidents_open on public.review_incidents(kind) where closed_at is null;
create index review_incidents_organization on public.review_incidents(organization_id);
create index review_incidents_location on public.review_incidents(location_id);
alter table public.review_incidents enable row level security;
revoke all on public.review_incidents from public,anon,authenticated,service_role;
create policy no_direct_access on public.review_incidents for all to authenticated using (false) with check (false);
comment on table public.review_incidents is
  'What went wrong with review requests, what it stopped and the dated steps taken since. References only, never a customer''s details.';

-- When a handoff was withheld because the customer was already asked, for the count of those prevented.
alter table public.review_links add column duplicate_at timestamptz;
create index review_links_issued on public.review_links(location_id,issued_at);
-- A breach of the terms made again after an earlier one was confirmed. Only an error lifts it.
alter table public.review_suspensions add column final boolean not null default false;

/* ---- What is stopped ---- */

-- Whether an open incident pauses a location. A pause offers no email and hands nothing over, but
-- cancels nothing: what is not sent within its own window lapses as it always did.
create function public.review_paused(loc uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.review_incidents i join public.locations l on l.id=loc
    where i.closed_at is null and i.severity='high' and case i.scope when 'service' then true
      when 'organization' then i.organization_id=l.organization_id else i.location_id=l.id end);
$$;
revoke execute on function public.review_paused(uuid) from public,anon,authenticated,service_role;

-- As in 20261224010000, and offers nothing while the location is paused.
create or replace function public.open_review_link(link_token uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('form',r.form,'expired',
    coalesce((now() at time zone r.zone)::date > r.transaction_day, false))
  || case when o.is_test and not l.paused_by_plan and l.country_code='US' and l.region='NC'
    and r.zone=l.time_zone and r.transaction_day=(now() at time zone r.zone)::date
    and exists (select 1 from public.business_reviews b
      where b.location_id=l.id and b.id=r.review_id and b.current_review)
    and exists (select 1 from public.memberships m where m.organization_id=o.id and m.role='owner'
      and public.merchant_renewal_at(l.id,m.user_id,now())->>'state'='current')
    and not public.review_suspended(l.id,r.issued_at)
    and not public.review_paused(l.id)
    then jsonb_build_object('sample_offer',jsonb_build_object(
      'business',l.name,'location_id',l.id,'zone',r.zone,'transaction_day',r.transaction_day))
    else '{}'::jsonb end
  from public.review_links r
    join public.listings s on s.location_id=r.location_id and s.site='google.com' and s.url=r.form
    join public.locations l on l.id=r.location_id
    join public.organizations o on o.id=l.organization_id and o.closing_at is null
  where r.token=link_token;
$$;

/* ---- Opening an incident ---- */

-- The order every function here takes its locks in: organizations by their ID, then the incidents'
-- lock below, then the suspension of the whole service. This is the first step for one that will end
-- what waits everywhere.
create function public.lock_review_organizations() returns void
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.organizations o where exists(select from public.locations l where l.organization_id=o.id)
    order by o.id for update;
end;
$$;
revoke execute on function public.lock_review_organizations() from public,anon,authenticated,service_role;

-- Records one, or adds to the one already open there. More of it, found or reported, undoes the fix
-- and the decision about who must be told, and is told again. The caller has locked `org`.
create function public.open_review_incident(what text, org uuid, loc uuid, about uuid[], actor uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  i public.review_incidents;
  added uuid[];
begin
  perform pg_advisory_xact_lock(hashtextextended('review_incidents',0));
  select * into i from public.review_incidents where kind=what and closed_at is null
    and scope=public.incident_scope(org,loc)
    and organization_id is not distinct from org and location_id is not distinct from loc for update;
  if not found then
    insert into public.review_incidents(kind,scope,organization_id,location_id,evidence,opened_at,opened_by)
      values(what,public.incident_scope(org,loc),org,loc,coalesce(about,'{}'),public.review_clock(),actor) returning * into i;
  else
    added := array(select unnest(about) except select unnest(i.evidence));
    if added<>'{}' or actor is not null then
      update public.review_incidents set evidence=evidence||added,fixed_at=null,retested_at=null,alerted_at=null,
        assessed_at=null,notify=null,notified_at=null where id=i.id;
    end if;
  end if;
  if i.severity='critical' then
    -- The row alone stops every handoff at once. What waits is ended by `contain_review_incidents()`,
    -- which locks each organization in order.
    insert into public.review_suspensions(scope,reason,suspended_at,suspended_by)
      values('service','incident',public.review_clock(),actor) on conflict do nothing;
    update public.review_incidents set suspension_id=(select id from public.review_suspensions
        where scope='service' and lifted_at is null),
      contained_at=case when suspension_id is null or not exists(select from public.review_suspensions s
        where s.id=suspension_id and s.lifted_at is null) then null else contained_at end
      where id=i.id;
  else
    update public.review_incidents set contained_at=coalesce(contained_at,opened_at) where id=i.id;
  end if;
  return i.id;
end;
$$;
revoke execute on function public.open_review_incident(text,uuid,uuid,uuid[],uuid)
  from public,anon,authenticated,service_role;

-- Ends for good what waits under a suspension an incident made. Locks organizations before incidents.
create function public.contain_review_incidents() returns void
language plpgsql security definer set search_path='' as $$
declare suspension uuid;
begin
  for suspension in select distinct i.suspension_id from public.review_incidents i
    where i.contained_at is null and i.closed_at is null and i.suspension_id is not null
  loop
    perform public.end_suspended_reviews(suspension);
    update public.review_incidents set contained_at=public.review_clock()
      where suspension_id=suspension and contained_at is null and closed_at is null;
  end loop;
end;
$$;
revoke execute on function public.contain_review_incidents() from public,anon,authenticated,service_role;

/* ---- Caught as it happens ---- */

-- What is wrong with a handoff the checks let through. It asks again in its own words, so one broken
-- check is not the only thing between a customer and an email they did not agree to.
create function public.review_handoff_fault(action uuid) returns text
language sql stable security definer set search_path='' as $$
  select case
    when c.cancelled_at is not null
      or exists(select from public.business_review_stops s where s.business_key=c.business_key and s.fingerprint=c.fingerprint)
      or exists(select from public.opted_out_addresses o where o.organization_id=c.organization_id and o.fingerprint=c.fingerprint)
      or exists(select from public.stopped_addresses s where s.fingerprint=c.fingerprint) then 'post_stop'
    when exists(select from public.review_mail_choices d join public.review_links p on p.cancellation_receipt=d.receipt
        join public.review_consents e on e.invitation=p.token
        where d.business_key=c.business_key and d.fingerprint=c.fingerprint and p.token<>r.token
          and e.sample_at>public.review_clock()-interval '12 months')
      or exists(select from public.review_consents e join public.review_consents mine on mine.invitation=r.token
        where e.sample_match=mine.sample_match and e.invitation<>r.token
          and e.sample_at>public.review_clock()-interval '12 months') then 'duplicate'
    when a.approved_at is null or e.invitation is null or e.withdrawn_at is not null then 'unauthorized'
    end
  from public.actions a join public.review_links r on r.action_id=a.id
    join public.review_mail_choices c on c.receipt=r.cancellation_receipt
    left join public.review_consents e on e.invitation=r.token
  where a.id=action;
$$;
revoke execute on function public.review_handoff_fault(uuid) from public,anon,authenticated,service_role;

-- As in 20261222010000. A paused location hands nothing over, a handoff that should have been
-- refused is undone and suspends the service, and one withheld as a repeat is counted.
create or replace function public.sample_review_handoff(action uuid, simulation jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  business bytea;
  loc uuid;
  issued timestamptz;
  held boolean;
  fault text;
begin
  select c.business_key,r.location_id,r.issued_at into business,loc,issued from public.review_links r join public.review_mail_choices c
    on c.receipt=r.cancellation_receipt where r.action_id=action;
  -- Acquire the route lock before checking the send window and readiness.
  if not found or public.enforce_marketing_stop(business) then return false; end if;
  -- One already late goes on, to end the request.
  if public.review_paused(loc) and exists(select from public.review_links r where r.action_id=action
    and public.review_clock()<r.reserved_for+interval '15 minutes') then return false; end if;
  held := public.review_suspended(loc,issued);
  begin
    if not public.try_sample_handoff(action,simulation) then
      update public.review_links r set duplicate_at=public.review_clock()
        from public.review_mail_choices c, public.actions a
        where r.action_id=action and a.id=action and c.receipt=r.cancellation_receipt
          and a.status='approved' and r.duplicate_at is null and r.released_at is null
          and public.review_clock()>=r.reserved_for
          and (exists(select from public.asking_record(c.organization_id,c.fingerprint) where asked_recently)
            or exists(select from public.review_consents e
              where e.sample_match=sha256(c.business_key || convert_to(c.fingerprint,'UTF8'))
                and e.sample_at>public.review_clock()-interval '12 months'));
      return false;
    end if;
    if exists(select from public.marketing_stops where business_key=business
        and completed_at is null and due_at<=public.review_clock()) then
      raise exception 'Deadline crossed during handoff' using errcode='PMS01';
    end if;
    -- One suspended before this began should have been refused. One suspended meanwhile only waits.
    fault := case when held then 'unauthorized' else public.review_handoff_fault(action) end;
    if fault is null and public.review_suspended(loc,issued) then
      raise exception 'Suspended during handoff' using errcode='PMS03';
    end if;
    if fault is not null then raise exception 'A check failed' using errcode='PMS02'; end if;
    return true;
  exception
    when sqlstate 'PMS01' then
      -- Roll back only the attempt. Keep the suspension and cancellations.
      perform public.enforce_marketing_stop(business);
      return false;
    when sqlstate 'PMS02' then
      perform public.open_review_incident(fault,null,null,array[action]);
      return false;
    when sqlstate 'PMS03' then return false;
  end;
end;
$$;

-- As in 20261221211000, and a report of an email nobody handed over, or of a second one for the same
-- request, suspends the service in the transaction that reads it.
create or replace function public.reconcile_sample_delivery(action uuid, provider uuid, event text)
returns void language plpgsql security definer set search_path='' as $$
declare
  org uuid;
  delivery public.review_links;
  state text;
  tried integer;
  started timestamptz;
  result text;
begin
  if provider is null or event is null or event not in ('accepted','delivered','failed') then return; end if;
  select o.id into org from public.actions a join public.locations l on l.id=a.location_id
    join public.organizations o on o.id=l.organization_id
    where a.id=action and o.is_test for update of o;
  if not found then return; end if;
  select review_delivery,attempts into state,tried from public.actions where id=action for update;
  select * into delivery from public.review_links where action_id=action for update;
  if not found then return; end if;
  -- One that failed was sent too, unless it is an attempt of ours that was turned away.
  if (event<>'failed' and (state is null or delivery.provider_id<>provider)) or (state is null and tried=0) then
    perform public.open_review_incident(case when state is null then 'unauthorized' else 'duplicate' end,
      null,null,array[action]);
    return;
  end if;
  if state is null or state in ('delivered','late','failed') then return; end if;
  if delivery.provider_id is not null and delivery.provider_id<>provider then return; end if;
  select sample_at into started from public.review_consents where invitation=delivery.token;
  if started is null then return; end if;
  if delivery.provider_id is null then
    update public.review_links set provider_id=provider where token=delivery.token;
  end if;
  result := event;
  if event<>'failed' and started+interval '24 hours'<=public.review_clock() then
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

-- As in 20261224010000, with a limit on how fast one location makes invitations: 60 in an hour and
-- 200 in a day. Asking again for a link it already has is not another one.
create or replace function public.issue_review_link(loc uuid, transaction_key uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  l public.locations;
  destination text;
  verified uuid;
  result uuid;
begin
  select * into l from public.locations where id=loc;
  if not found or auth.uid() is null or public.is_operator()
    or not public.is_org_member(l.organization_id) or transaction_key is null then return null; end if;
  if public.review_suspended(loc) then
    raise exception 'Nearcited has suspended review requests here, so no new invitation can be made. Your printed code and links you already shared still open the review form.'
      using errcode='NC017';
  end if;
  if not exists(select from public.review_links where location_id=loc and transaction_id=transaction_key)
    and exists(select from public.review_links r where r.location_id=loc and r.issued_at>now()-interval '1 day'
      having count(*)>=200 or count(*) filter(where r.issued_at>now()-interval '1 hour')>=60) then
    raise exception 'This location has made more invitations than we allow in a short time. Try again later. Your printed code still opens the review form.'
      using errcode='NC017';
  end if;
  select url into destination from public.listings where location_id=loc and site='google.com';
  if destination is null or destination !~ '^https://(g\.page/r/[A-Za-z0-9_-]+/review/?|search\.google\.com/local/writereview\?placeid=[A-Za-z0-9_-]+)$'
    then return null; end if;

  -- Only bind a current approval. Even a bound link never enables email.
  if not l.paused_by_plan and l.time_zone is not null and exists (
    select 1 from public.memberships m where m.organization_id=l.organization_id and m.role='owner'
    and public.merchant_renewal_at(loc,m.user_id,now())->>'state'='current'
  ) then
    select id into verified from public.business_reviews where location_id=loc and current_review;
  end if;
  insert into public.review_links(location_id,transaction_id,form,zone,transaction_day,review_id)
    values(loc,transaction_key,destination,l.time_zone,(now() at time zone l.time_zone)::date,verified)
    on conflict (location_id,transaction_id) do nothing;
  select token into result from public.review_links
    where location_id=loc and transaction_id=transaction_key and form=destination;
  return result;
end;
$$;

/* ---- Found by the sweep ---- */

-- When the last incident of a kind at a place was fixed. What came before it is not counted again.
create function public.review_fixed_at(what text, org uuid) returns timestamptz
language sql stable security definer set search_path='' as $$
  select coalesce(max(fixed_at),'-infinity') from public.review_incidents
    where kind=what and organization_id is not distinct from org and scope=public.incident_scope(org,null);
$$;
revoke execute on function public.review_fixed_at(text,uuid) from public,anon,authenticated,service_role;

-- Requests handed over in thirty days, and the customers whose mailbox bounced hard or who reported
-- spam: one organization's, or everyone's. One report counts once, however many businesses wrote to
-- that customer.
create function public.review_rates(org uuid, since timestamptz) returns table(sent bigint,bounces bigint,complaints bigint)
language sql stable security definer set search_path='' as $$
  select count(*),count(distinct s.fingerprint) filter(where s.reason='bounce'),
    count(distinct s.fingerprint) filter(where s.reason='complaint')
  from public.review_consents e join public.review_links r on r.token=e.invitation
    join public.locations l on l.id=r.location_id
    left join public.review_mail_choices c on c.receipt=r.cancellation_receipt
    left join public.stopped_addresses s on s.fingerprint=c.fingerprint
  where e.sample_at>greatest(since,public.review_clock()-interval '30 days')
    and (org is null or l.organization_id=org);
$$;
revoke execute on function public.review_rates(uuid,timestamptz) from public,anon,authenticated,service_role;

-- How near the email provider's limits a count is, as a share of them: 4% for bounces and 0.08% for
-- complaints (https://resend.com/legal/acceptable-use, read 2026-12-27).
create function public.review_rate_share(sent bigint, bounces bigint, complaints bigint) returns numeric
language sql immutable set search_path='' as $$
  select case when sent=0 then 0 else greatest(bounces::numeric/sent/0.04,complaints::numeric/sent/0.0008) end;
$$;
revoke execute on function public.review_rate_share(bigint,bigint,bigint) from public,anon,authenticated,service_role;

-- What is wrong now, whether or not an incident is open for it. `reports` is whether the email
-- provider's reports can be recorded.
create function public.review_faults(reports boolean)
returns table(kind text,organization_id uuid,location_id uuid,evidence uuid[])
language sql stable security definer set search_path='' as $$
  -- Someone who said stop still has a request waiting.
  select 'suppression',null::uuid,null::uuid,array_agg(a.id)
    from public.actions a join public.review_links r on r.action_id=a.id
      join public.review_mail_choices c on c.receipt=r.cancellation_receipt
    where a.status in ('proposed','approved') and (c.cancelled_at is not null
      or exists(select from public.business_review_stops s where s.business_key=c.business_key and s.fingerprint=c.fingerprint)
      or exists(select from public.opted_out_addresses o where o.organization_id=c.organization_id and o.fingerprint=c.fingerprint)
      or exists(select from public.stopped_addresses s where s.fingerprint=c.fingerprint))
    having count(*)>0
  union all
  select 'breach',null,null,array_agg(c.request_id) from public.privacy_cases c
    where public.privacy_breach_open(c) having count(*)>0
  union all
  -- The sweep before this one deletes them, so one still here ten minutes late was not deleted.
  select 'overdue_deletion',null,null,'{}' where exists(select from public.review_addresses a
    where a.delete_at<=public.review_clock()-interval '10 minutes')
  union all
  select 'overdue_deletion',b.organization_id,null,array_agg(p.id)
    from public.privacy_cases c join public.privacy_requests p on p.id=c.request_id
      left join lateral (select b.organization_id from public.business_reviews b
        where b.business_key=p.business_key and b.status='verified' and b.location_id is not null
        order by b.current_review desc,b.reviewed_at desc,b.id desc limit 1) b on true
    where p.kind='deletion' and c.closed_at is null and c.carried_out_at is null and c.due_at<=public.review_clock()
    group by b.organization_id
  union all
  select 'complaints',null,null,'{}' where not reports and exists(
    select from public.actions a join public.review_links r on r.action_id=a.id
      left join public.review_consents e on e.invitation=r.token
      where a.status in ('proposed','approved') or e.sample_at>public.review_clock()-interval '24 hours')
  union all
  -- One the provider confirmed later did not fail, though its handoff got no answer.
  select 'delivery_failures',l.organization_id,null,'{}'
    from public.actions a join public.review_links r on r.action_id=a.id join public.locations l on l.id=a.location_id
      cross join lateral (select a.review_delivery in ('failed','expired')
        or (a.status='failed' and coalesce(a.review_delivery,'unknown')='unknown') as failed) d
    where a.attempts>0 and coalesce(a.failed_at,a.done_at)
      >greatest(public.review_clock()-interval '48 hours',public.review_fixed_at('delivery_failures',l.organization_id))
    group by l.organization_id
    having count(*) filter(where d.failed)>=3 and count(*) filter(where d.failed)*2>=count(*)
  union all
  -- A business that may not ask still has requests waiting.
  select 'eligibility',l.organization_id,l.id,array_agg(a.id)
    from public.actions a join public.review_links r on r.action_id=a.id join public.locations l on l.id=a.location_id
      left join public.business_reviews b on b.id=r.review_id
    where a.status in ('proposed','approved')
      and (public.business_category(l.primary_category)<>'allowed' or b.status is distinct from 'verified')
    group by l.organization_id,l.id
  union all
  -- Three quarters of the way to the provider's limit. One alone says nothing about a rate.
  select 'rates',o.id,null,'{}' from (select o.id from public.organizations o where o.is_test union all select null) o
    cross join lateral public.review_rates(o.id,public.review_fixed_at('rates',o.id)) t
    where t.bounces+t.complaints>=2 and public.review_rate_share(t.sent,t.bounces,t.complaints)>=0.75;
$$;
revoke execute on function public.review_faults(boolean) from public,anon,authenticated,service_role;

-- The sweep: opens an incident for each fault, and answers with those the operator has not been told
-- about. No name or customer is in the answer. `stop_key` is what the Worker would record a report
-- with, or null where it could not take one: a key that doesn't match records nothing. Worker only.
create function public.watch_reviews(stop_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  ready boolean := exists(select from public.review_stop_config
    where digest=encode(sha256(convert_to(stop_key,'UTF8')),'hex'));
  wrong jsonb;
  f record;
begin
  select coalesce(jsonb_agg(to_jsonb(x)),'[]') into wrong from public.review_faults(ready) x;
  perform 1 from public.organizations where id in (
    select (v->>'organization_id')::uuid from jsonb_array_elements(wrong) v) order by id for key share;
  for f in select * from jsonb_to_recordset(wrong) as t(kind text,organization_id uuid,location_id uuid,evidence uuid[]) loop
    perform public.open_review_incident(f.kind,f.organization_id,f.location_id,f.evidence);
  end loop;
  update public.review_incidents set reports_at=case when ready then public.review_clock() end
    where kind='complaints' and closed_at is null;
  return coalesce((select jsonb_agg(jsonb_build_object('id',id,'kind',kind,'severity',severity,'scope',scope)
      order by severity,opened_at,id)
    from public.review_incidents where alerted_at is null and closed_at is null),'[]');
end;
$$;
-- On its own, after `watch_reviews()` committed, so it holds no incident while it locks organizations.
create function public.contain_reviews() returns void
language sql security definer set search_path='' as $$ select public.contain_review_incidents(); $$;
create function public.review_incidents_alerted(ids uuid[]) returns void
language sql security definer set search_path='' as $$
  update public.review_incidents set alerted_at=public.review_clock() where id=any(ids) and alerted_at is null;
$$;
revoke execute on function public.watch_reviews(text),public.contain_reviews(),
  public.review_incidents_alerted(uuid[]) from public,anon,authenticated;
grant execute on function public.watch_reviews(text),public.contain_reviews(),
  public.review_incidents_alerted(uuid[]) to service_role;

/* ---- What the operator reads ---- */

create function public.review_incident_view(i public.review_incidents) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',i.id,'kind',i.kind,'severity',i.severity,'scope',i.scope,
    'organization',(select name from public.organizations where id=i.organization_id),
    'location',(select name from public.locations where id=i.location_id),
    'references',cardinality(i.evidence),'suspension_id',i.suspension_id,
    'opened_at',i.opened_at,'alerted_at',i.alerted_at,'contained_at',i.contained_at,
    'owner_at',i.owner_at,'counsel_at',i.counsel_at,'assessed_at',i.assessed_at,'notify',i.notify,
    'notified_at',i.notified_at,'fixed_at',i.fixed_at,'retested_at',i.retested_at,'closed_at',i.closed_at);
$$;
revoke execute on function public.review_incident_view(public.review_incidents)
  from public,anon,authenticated,service_role;

-- The quarter to look back on: the last one that ended, once there was anything to watch in it.
create function public.review_quarter_due() returns date
language sql stable security definer set search_path='' as $$
  select q from (select (date_trunc('quarter',public.review_clock() at time zone 'UTC')-interval '3 months')::date as q) t
  where q>='2026-10-01' and not exists(select from public.operator_actions
    where action='review_quarter' and detail->>'quarter'=q::text);
$$;
revoke execute on function public.review_quarter_due() from public,anon,authenticated,service_role;

-- What deserves a look and stops nothing: one organization's, or everyone's.
create function public.review_advisories(org uuid)
returns table(kind text,organization_id uuid,location_id uuid)
language sql stable security definer set search_path='' as $$
  -- Half of what a location may make in a day.
  select 'volume',l.organization_id,l.id from public.review_links r join public.locations l on l.id=r.location_id
    where r.issued_at>public.review_clock()-interval '1 day' and (org is null or l.organization_id=org) group by l.id having count(*)>=100
  union all
  -- Left out by hand far more often than cancellations and duplicates explain.
  select 'exclusions',l.organization_id,l.id from public.actions a join public.review_links r on r.action_id=a.id
      join public.locations l on l.id=a.location_id
    where r.verified_at>public.review_clock()-interval '30 days' and (org is null or l.organization_id=org) group by l.id
    having count(*) filter(where a.status='declined')>=5
      and count(*) filter(where a.status='declined')*10>=count(*)*3
  union all
  select 'rates',o.id,null from public.organizations o cross join lateral public.review_rates(o.id,'-infinity') t
    where o.is_test and (org is null or o.id=org) and public.review_rate_share(t.sent,t.bounces,t.complaints)>=0.5
  union all
  select 'uncertain',l.organization_id,null from public.actions a join public.review_links r on r.action_id=a.id
      join public.locations l on l.id=a.location_id join public.review_consents e on e.invitation=r.token
    where a.review_delivery in ('unknown','expired') and e.sample_at>public.review_clock()-interval '48 hours'
      and (org is null or l.organization_id=org)
    group by l.organization_id having count(*)>=2
  union all
  -- Four fifths of the month's requests are used.
  select 'capacity',o.id,null from public.organizations o join public.allowance_use u on u.organization_id=o.id
    where o.is_test and (org is null or o.id=org) and u.kind='review_requests'
      and u.month=date_trunc('month',public.review_clock() at time zone 'UTC')::date
      and u.used*5>=4*least(100,case when o.allowances->'review_requests'='true'::jsonb then 100
        else coalesce((o.allowances->>'review_requests')::bigint,0)*o.max_locations end)
  union all
  -- Verification and the agreement run for real businesses too, before anything can be sent.
  select 'renewal',l.organization_id,l.id from public.locations l
      cross join lateral public.merchant_renewal_at(l.id,null,public.review_clock()) m
    where (org is null or l.organization_id=org)
      and exists(select from public.business_reviews b where b.location_id=l.id and b.status='verified')
      and (m->>'state' in ('expired','agreement')
        or (m->>'state'='current' and (m->>'due_at')::timestamptz<=public.review_clock()+interval '30 days'))
  union all
  -- A business did not carry out a stop its customer asked for. Its requests ended when it was late.
  select distinct 'stops',b.organization_id,null::uuid from public.marketing_stops m
      join public.business_reviews b on b.business_key=m.business_key and b.location_id is not null
    where m.failed_at is not null and m.completed_at is null and (org is null or b.organization_id=org)
  union all
  select 'quarter',null,null where org is null and public.review_quarter_due() is not null;
$$;
revoke execute on function public.review_advisories(uuid) from public,anon,authenticated,service_role;

-- Counts of the last thirty days, what is wrong and what deserves a look. No customer is in it. The
-- Worker reads it for the daily digest.
create function public.review_monitor() returns jsonb
language sql stable security definer set search_path='' as $$
  with places as (
    select l.id,public.review_suspended(l.id) as suspended,public.review_paused(l.id) as paused,
      public.merchant_renewal_at(l.id,null,public.review_clock())->>'state' as state
    from public.locations l
    where exists(select from public.business_reviews b where b.location_id=l.id and b.status='verified')
  ), made as (
    select r.*,a.status,a.attempts,a.review_delivery,a.lapse_reason,
      (select max(c.expires_at-interval '32 days') from public.review_mail_choices c where c.invitation=r.token) as code_at,
      (select count(*) from public.review_mail_choices c where c.invitation=r.token) as codes
    from public.review_links r left join public.actions a on a.id=r.action_id
    where r.issued_at>public.review_clock()-interval '30 days'
  ), rates as (select * from public.review_rates(null,'-infinity'))
  select jsonb_build_object(
    'businesses',(select jsonb_build_object(
      'active',count(*) filter(where state='current' and not suspended and not paused),
      'paused',count(*) filter(where paused and not suspended),
      'suspended',count(*) filter(where suspended)) from places),
    'requests',(select jsonb_build_object(
      'invitations',count(*),
      'code_requests',coalesce(sum(codes),0),
      'verified',count(*) filter(where verified_at is not null),
      'abandoned',count(*) filter(where verified_at is null and code_at<=public.review_clock()-interval '10 minutes'),
      'retries',coalesce(sum(greatest(attempts-1,0)),0),
      'handed_over',count(*) filter(where review_delivery is not null),
      'delivered',count(*) filter(where review_delivery in ('delivered','late')),
      'unresolved',count(*) filter(where review_delivery in ('accepted','unknown','expired')),
      'failed',count(*) filter(where review_delivery='failed' or (status='failed' and review_delivery is null)),
      'expired',count(*) filter(where status='lapsed' and lapse_reason='expired'),
      'cancelled',count(*) filter(where release_reason='cancel' and review_delivery is null),
      'excluded',count(*) filter(where status='declined'),
      'duplicates_prevented',count(*) filter(where duplicate_at is not null)) from made),
    'rates',(select jsonb_build_object('sent',sent,'bounces',bounces,'complaints',complaints) from rates),
    'failed_stops',(select count(*) from public.marketing_stops where failed_at is not null and completed_at is null),
    'overdue_deletions',(select count(*) from public.review_addresses where delete_at<=public.review_clock())
      +(select count(*) from public.privacy_cases c join public.privacy_requests p on p.id=c.request_id
        where p.kind='deletion' and c.closed_at is null and c.carried_out_at is null and c.due_at<=public.review_clock()),
    'privacy',public.privacy_attention() || jsonb_build_object(
      'open',(select count(*) from public.privacy_cases where closed_at is null),
      'next_due_at',(select min(due_at) from public.privacy_cases where closed_at is null)),
    'incidents',coalesce((select jsonb_agg(public.review_incident_view(i)
        order by i.closed_at desc nulls first,i.severity,i.opened_at desc,i.id) from public.review_incidents i
      where i.closed_at is null or i.closed_at>public.review_clock()-interval '30 days'),'[]'),
    'advisories',coalesce((select jsonb_agg(jsonb_build_object('kind',v.kind,
        'organization',o.name,'location_id',v.location_id,'location',l.name) order by v.kind,o.name,l.name,v.location_id)
      from public.review_advisories(null) v left join public.organizations o on o.id=v.organization_id
        left join public.locations l on l.id=v.location_id),'[]'),
    'ended',coalesce((select jsonb_agg(id order by id) from public.review_suspensions
      where final and lifted_at is null),'[]'),
    'quarter',public.review_quarter_due());
$$;
revoke execute on function public.review_monitor() from public,anon,authenticated;
grant execute on function public.review_monitor() to service_role;

create function public.operator_review_monitor() returns jsonb
language sql stable security definer set search_path='' as $$
  select case when public.is_operator() then public.review_monitor() end;
$$;
revoke execute on function public.operator_review_monitor() from public,anon,service_role;
grant execute on function public.operator_review_monitor() to authenticated;

/* ---- What the operator does ---- */

-- Reports an incident, or takes one step on it, recorded with who and when (ADR 0005). `look` answers
-- with the references, which nothing else shows. Null for anyone but the operator.
create function public.operator_review_incident(change jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  i public.review_incidents;
  step text := change->>'step';
  instant timestamptz := public.review_clock();
  org uuid;
  loc uuid;
  made uuid;
  about uuid[] := '{}';
  refused text;
begin
  if not coalesce(public.is_operator(),false) then return null; end if;
  if step='report' then
    if change->>'location_id' is not null then
      select id,organization_id into loc,org from public.locations where id=(change->>'location_id')::uuid;
      if not found then return null; end if;
    end if;
    -- A request, or a privacy request, that it is about.
    if change->>'reference' is not null then
      about := array(select id from public.actions where id=(change->>'reference')::uuid and kind='review_request'
        union all select id from public.privacy_requests where id=(change->>'reference')::uuid);
      if about='{}' then
        return jsonb_build_object('incident',null,'references',null,'refused','no_reference');
      end if;
    end if;
    if public.critical_incident(change->>'kind') then
      loc := null; org := null;
      perform public.lock_review_organizations();
    else
      perform 1 from public.organizations where id=org for key share;
    end if;
    made := public.open_review_incident(change->>'kind',org,loc,about,auth.uid());
    -- What waits ends in the same step.
    perform public.end_suspended_reviews(suspension_id) from public.review_incidents
      where id=made and severity='critical';
    update public.review_incidents set contained_at=coalesce(contained_at,instant) where id=made;
  elsif step='quarter' then
    -- A dated look back at the quarter that ended. The findings are kept privately.
    if public.review_quarter_due() is null then refused := 'reviewed';
    else
      insert into public.operator_actions(actor_id,action,detail)
        values(auth.uid(),'review_quarter',jsonb_build_object('quarter',public.review_quarter_due()));
    end if;
    return jsonb_build_object('incident',null,'references',null,'refused',refused);
  else
    select * into i from public.review_incidents where id=(change->>'id')::uuid for update;
    if not found then return null; end if;
    made := i.id;
    if step='look' then null;
    elsif i.closed_at is not null then refused := 'closed';
    elsif step='owner' then
      update public.review_incidents set owner_at=instant where id=i.id;
    elsif step='counsel' then
      update public.review_incidents set counsel_at=instant where id=i.id;
    elsif step='assess' then
      if coalesce(change->>'notify' in ('required','not_required'),false) is false then
        raise exception 'invalid assessment'; end if;
      -- Whether anyone must be told is decided with counsel, never before asking.
      if i.counsel_at is null then refused := 'no_counsel';
      else update public.review_incidents set assessed_at=instant,notify=change->>'notify',notified_at=null where id=i.id;
      end if;
    elsif step='notified' then
      if i.notify is distinct from 'required' then refused := 'nobody_to_notify';
      else update public.review_incidents set notified_at=instant where id=i.id; end if;
    elsif step='fixed' then
      update public.review_incidents set fixed_at=instant,retested_at=null where id=i.id;
    elsif step='retested' then
      if i.fixed_at is null then refused := 'not_fixed';
      else update public.review_incidents set retested_at=instant where id=i.id; end if;
    elsif step='close' then
      refused := case
        when i.contained_at is null then 'not_contained'
        when (i.severity='critical' or i.kind='sensitive_intake') and (i.owner_at is null or i.counsel_at is null)
          then 'not_escalated'
        when (i.severity='critical' or i.kind='sensitive_intake') and i.assessed_at is null then 'not_assessed'
        when i.notify='required' and i.notified_at is null then 'not_notified'
        when i.fixed_at is null then 'not_fixed'
        when i.retested_at is null then 'not_retested'
        -- The database looks again, and believes no report. Only the sweep knows the Worker's key.
        when i.kind='complaints' and coalesce(i.reports_at<i.fixed_at,true) then 'still_wrong'
        when exists(select from public.review_faults(true) f where f.kind=i.kind
          and i.scope=public.incident_scope(f.organization_id,f.location_id)
          and f.organization_id is not distinct from i.organization_id
          and f.location_id is not distinct from i.location_id) then 'still_wrong' end;
      if refused is null then update public.review_incidents set closed_at=instant where id=i.id; end if;
    else raise exception 'invalid step';
    end if;
  end if;
  select * into i from public.review_incidents where id=made;
  if refused is null then
    insert into public.operator_actions(actor_id,organization_id,action,detail)
      values(auth.uid(),i.organization_id,'review_incident',jsonb_strip_nulls(jsonb_build_object(
        'incident',i.id,'step',step,'kind',i.kind,'location_id',i.location_id,
        'notify',case when step='assess' then i.notify end)));
  end if;
  return jsonb_build_object('incident',public.review_incident_view(i),
    'references',case when step='look' then to_jsonb(i.evidence) end,'refused',refused);
end;
$$;
revoke execute on function public.operator_review_incident(jsonb) from public,anon,service_role;
grant execute on function public.operator_review_incident(jsonb) to authenticated;

-- As in 20261224010000. A breach of the terms made again after one was confirmed is final: only an
-- error lifts it. One is confirmed by the owner's correction, or by turning their appeal down. Nothing lifts a suspension while the incident that made it is open.
create or replace function public.operator_review_suspension(change jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  s public.review_suspensions;
  step text := change->>'step';
  why text := change->>'reason';
  instant timestamptz := public.review_clock();
  org uuid;
  loc uuid;
  keys bytea[];
  ended integer;
  also jsonb;
  refused text;
begin
  if not coalesce(public.is_operator(),false) then return null; end if;

  if step='suspend' then
    if not coalesce(change->>'scope' in ('location','organization','service') and why<>'recovery'
      and (change->>'scope'<>'service' or why='incident'),false) then
      raise exception 'invalid suspension';
    end if;
    if change->>'scope'='location' then
      select id,organization_id into loc,org from public.locations where id=(change->>'location_id')::uuid;
      if not found then return null; end if;
    elsif change->>'scope'='organization' then
      select id into org from public.organizations where id=(change->>'organization_id')::uuid;
      if not found then return null; end if;
    end if;
    if change->>'scope'='service' then perform public.lock_review_organizations(); end if;
    -- A business the organization no longer has a location for counts unless another account runs it.
    keys := array(select distinct b.business_key from public.business_reviews b
      where b.organization_id=org and b.status='verified' and case when loc is not null then b.location_id=loc
        else b.location_id is not null or not exists(select from public.business_reviews c
          where c.business_key=b.business_key and c.organization_id<>org
            and c.status='verified' and c.location_id is not null) end);
    insert into public.review_suspensions
      (scope,organization_id,location_id,business_keys,others,branches,reason,suspended_at,suspended_by,final)
      values(change->>'scope',org,loc,keys,
        array(select l.id from public.locations l where loc is not null and l.organization_id=org and l.id<>loc),
        array(select l.id from public.locations l cross join lateral (
            select c.business_key,c.status from public.business_reviews c where c.location_id=l.id
              order by c.current_review desc,c.reviewed_at desc,c.id desc limit 1) k
          where loc is not null and l.organization_id=org and l.id<>loc
            and k.status='verified' and k.business_key=any(keys)),
        why,instant,auth.uid(),
        why in ('consent','manipulation','abuse') and exists(select from public.review_suspensions p
          where p.reason in ('consent','manipulation','abuse') and (p.lift_reason in ('corrected','resolved')
              or (p.lifted_at is null and exists(select from public.review_appeals q
                where q.suspension_id=p.id and q.outcome='rejected')))
            and (p.organization_id=org or p.business_keys && keys)))
      on conflict do nothing returning * into s;
    if not found then
      refused := 'suspended';
      select * into s from public.review_suspensions where scope=change->>'scope' and lifted_at is null
        and organization_id is not distinct from org and location_id is not distinct from loc;
    else
      ended := public.end_suspended_reviews(s.id);
      if org is not null then
        select jsonb_agg(distinct l.organization_id) into also from public.locations l
          where l.organization_id<>org and public.review_suspension_covers(s,l.id);
      end if;
    end if;

  elsif step in ('reinstate','reject') then
    if not coalesce(case step when 'reinstate' then why in ('corrected','in_error','resolved')
      else why in ('not_corrected','unsupported') end,false) then
      raise exception 'invalid decision';
    end if;
    select * into s from public.review_suspensions where id=(change->>'id')::uuid for update;
    if not found then return null; end if;
    if s.lifted_at is not null then
      refused := 'lifted';
    elsif step='reinstate' and exists(select from public.review_incidents
        where suspension_id=s.id and closed_at is null) then
      refused := 'incident';
    elsif step='reinstate' and s.final and why<>'in_error' then
      refused := 'final';
    else
      update public.review_appeals set decided_at=instant,decided_by=auth.uid(),reason=why,
          outcome=case step when 'reinstate' then 'reinstated' else 'rejected' end
        where suspension_id=s.id and decided_at is null;
      if not found and step='reject' then refused := 'no_appeal'; end if;
      if step='reinstate' then
        update public.review_suspensions set lifted_at=instant,lifted_by=auth.uid(),lift_reason=why
          where id=s.id;
      end if;
    end if;
  else raise exception 'invalid step';
  end if;

  -- Named fields only, so nothing a caller adds reaches the record.
  if refused is null then
    insert into public.operator_actions(actor_id,organization_id,action,detail)
      values(auth.uid(),s.organization_id,'review_suspension',jsonb_strip_nulls(jsonb_build_object(
        'suspension',s.id,'step',step,'scope',s.scope,'location_id',s.location_id,
        'reason',why,'ended',ended,'also',also,'final',nullif(step='suspend' and s.final,false))));
  end if;
  return jsonb_build_object('suspension',public.review_suspension_view(s.id),'refused',refused);
end;
$$;

/* ---- What an owner is told ---- */

-- That requests are paused, that access has ended, and what they should look at. Null for anyone but
-- an owner. A pattern in who is left out is the operator's to ask about first.
create function public.review_notices_at(loc uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select case when public.has_org_role(l.organization_id,array['owner']::public.member_role[]) then
    jsonb_build_object('paused',public.review_paused(l.id),
      'ended',exists(select from public.review_suspensions s where s.final and s.lifted_at is null
        and s.organization_id=l.organization_id and public.review_suspension_covers(s,l.id)),
      'watch',coalesce((select jsonb_agg(distinct v.kind) from public.review_advisories(l.organization_id) v
        where v.kind in ('volume','rates') and coalesce(v.location_id,l.id)=l.id),'[]')) end
  from public.locations l where l.id=loc;
$$;
revoke execute on function public.review_notices_at(uuid) from public,anon,service_role;
grant execute on function public.review_notices_at(uuid) to authenticated;
