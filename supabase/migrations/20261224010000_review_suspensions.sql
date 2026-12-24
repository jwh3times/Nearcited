-- ADR 0042. Lets the operator suspend review requests at one location, one organization or
-- everywhere, and an owner answer it.
--
-- The Worker deployed before this migration keeps working. Everything it calls keeps its name and
-- the shape of its answer, and a suspended location answers `restricted`, which it already reads.

-- What a request ends as when its location is suspended. Nothing writes it until one is.
alter table public.actions drop constraint actions_lapse_reason_check;
alter table public.actions add constraint actions_lapse_reason_check
  check (lapse_reason in ('expired','out_of_date','turned_off','suspended'));

-- One decision of the operator's to stop review requests, kept after it is lifted: an invitation
-- issued before that day never offers the email again. It goes with its organization, because
-- keeping a restriction past closure needs the separate approval business_holds records.
create table public.review_suspensions (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('location','organization','service')),
  organization_id uuid references public.organizations on delete cascade,
  location_id uuid references public.locations on delete set null,
  -- The verified businesses there when it was made, still known once a location is removed.
  business_keys bytea[] not null default '{}',
  -- For one location, the organization's others at that moment, and those of them verified as the
  -- same business. Kept here because a member can write when a location was made.
  others uuid[] not null default '{}',
  branches uuid[] not null default '{}',
  reason text not null check (reason in
    ('consent','manipulation','abuse','volume','exclusions','complaints','opt_outs','incident','recovery')),
  suspended_at timestamptz not null,
  suspended_by uuid references auth.users on delete set null,
  lifted_at timestamptz,
  lifted_by uuid references auth.users on delete set null,
  lift_reason text check (lift_reason in ('corrected','in_error','resolved')),
  check ((scope='service') = (organization_id is null)),
  check (scope='location' or location_id is null),
  check ((lifted_at is null) = (lift_reason is null))
);
-- One at a time for each place. A location since deleted is no place any more.
create unique index review_suspension_active
  on public.review_suspensions(scope,coalesce(location_id,organization_id,'00000000-0000-0000-0000-000000000000'))
  where lifted_at is null and (scope<>'location' or location_id is not null);
create index review_suspension_organization on public.review_suspensions(organization_id);
create index review_suspension_location on public.review_suspensions(location_id);
alter table public.review_suspensions enable row level security;
revoke all on public.review_suspensions from public,anon,authenticated,service_role;
create policy no_direct_access on public.review_suspensions for all using (false) with check (false);

-- Whether a suspension reaches a location. It follows the verified business, so opening another
-- account, or adding the place again, does not get round it. Only a verified reference counts: one
-- somebody merely claimed must not restrict the business it belongs to. Another location that was
-- there already is left alone when one location is suspended, unless it turns into that business.
-- Once the suspended location is removed, one added since is taken for it until it is verified as
-- another business.
create function public.review_suspension_covers(s public.review_suspensions, loc uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.locations l
    left join lateral (select c.business_key,c.status from public.business_reviews c where c.location_id=l.id
      order by c.current_review desc,c.reviewed_at desc,c.id desc limit 1) k on true
    cross join lateral (select coalesce(k.business_key=any(s.business_keys),false) or exists(
      select from public.business_reviews b where b.organization_id=s.organization_id and b.status='verified'
        and (b.location_id=s.location_id
          or (s.scope='organization' and (b.location_id is not null or b.reviewed_at>s.suspended_at)))
        and b.business_key=k.business_key) as same_business) m
    where l.id=loc and case s.scope
      when 'service' then true
      when 'organization' then l.organization_id=s.organization_id or m.same_business
      else l.id=s.location_id
        or (m.same_business and l.id<>all(s.branches))
        or (s.location_id is null and l.organization_id=s.organization_id and l.id<>all(s.others)
          and (s.business_keys='{}' or k.status is distinct from 'verified'))
      end);
$$;
revoke execute on function public.review_suspension_covers(public.review_suspensions,uuid)
  from public,anon,authenticated,service_role;

-- Whether a location is suspended now. Given when an invitation was issued, also whether a
-- suspension was still in force then or since: only a new transaction counts after one is lifted.
create function public.review_suspended(loc uuid, issued timestamptz default null) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.review_suspensions s
    where (s.lifted_at is null or s.lifted_at>=issued) and public.review_suspension_covers(s,loc));
$$;
revoke execute on function public.review_suspended(uuid,timestamptz)
  from public,anon,authenticated,service_role;

-- Ends these requests for good and gives back what they held. One a worker is sending this moment
-- is left to finish_action(): it may be out already.
create function public.lapse_suspended_reviews(ids uuid[]) returns integer
language plpgsql security definer set search_path='' as $$
declare ended integer;
begin
  perform 1 from public.actions a where a.id=any(ids) order by a.id for update;
  perform public.release_allowance(l.organization_id,t.allowance,a.allowance_month)
    from public.actions a join public.locations l on l.id=a.location_id
      join public.action_kind_terms t on t.kind=a.kind
    where a.id=any(ids) and a.status in ('proposed','approved') and a.allowance_month is not null
      and (a.carrying_since is null or a.carrying_since<now()-interval '10 minutes');
  update public.actions a set status='lapsed',lapsed_at=public.review_clock(),lapse_reason='suspended',
      due_at=null,carrying_since=null,allowance_month=null
    where a.id=any(ids) and a.status in ('proposed','approved')
      and (a.carrying_since is null or a.carrying_since<now()-interval '10 minutes');
  get diagnostics ended = row_count;
  return ended;
end;
$$;
revoke execute on function public.lapse_suspended_reviews(uuid[]) from public,anon,authenticated,service_role;

-- What a new suspension does to the locations it reaches. Organizations before actions before
-- links, as in every reservation, handoff, withdrawal, claim and retry, so each of those either
-- finished first or sees the suspension. Every readable address goes too: nothing may be sent to it now, and a
-- later request needs the customer to choose again. Delivery reports, opt-outs, consent evidence
-- and the repeat check are not touched.
create function public.end_suspended_reviews(suspension uuid) returns integer
language plpgsql security definer set search_path='' as $$
declare
  locs uuid[];
  ended integer;
begin
  select array_agg(l.id) into locs from public.locations l
    join public.review_suspensions s on s.id=suspension
    where public.review_suspension_covers(s,l.id);
  perform 1 from public.organizations o
    where o.id in (select l.organization_id from public.locations l where l.id=any(locs))
    order by o.id for update;
  ended := public.lapse_suspended_reviews(array(select a.id from public.actions a
    where a.location_id=any(locs) and a.kind='review_request' and a.status in ('proposed','approved')));
  delete from public.review_addresses where location_id=any(locs);
  delete from public.customer_contacts where location_id=any(locs);
  return ended;
end;
$$;
revoke execute on function public.end_suspended_reviews(uuid) from public,anon,authenticated,service_role;

-- As before, and a suspended location is restricted whatever its verification says. Offers,
-- approval, the handoff and setup all ask this, so none of them can pass a suspension by.
create or replace function public.merchant_renewal_at(loc uuid, actor uuid, instant timestamptz)
returns jsonb language plpgsql stable security definer set search_path = '' set timezone = 'UTC' as $$
declare
  l public.locations;
  r public.business_reviews;
  s public.merchant_setups;
  edition constant text := '2026-12-17';
  due timestamptz;
  result text;
begin
  select * into l from public.locations where id=loc;
  if not found or exists (select 1 from public.organizations
    where id=l.organization_id and closing_at is not null) then return null; end if;
  select * into r from public.business_reviews where location_id=loc
    order by current_review desc, reviewed_at desc, id desc limit 1;
  if not found then
    result := 'unstarted';
  elsif r.status='denied' or exists (
    select 1 from public.business_reviews where business_key=r.business_key and restricted
  ) or exists (
    select 1 from public.business_holds where business_key=r.business_key and expires_at>instant
  ) or public.review_suspended(loc) then
    result := 'restricted';
  elsif not r.current_review or r.status<>'verified'
    or public.business_category(l.primary_category)<>'allowed'
    or not exists (select 1 from public.memberships where organization_id=l.organization_id and role='owner')
    or (not (r.evidence @> '{"all_owners_confirmed":true}') and
        (select count(*) from public.memberships where organization_id=l.organization_id and role='owner')>1)
    or exists (select 1 from public.business_reviews where business_key=r.business_key
      and organization_id<>l.organization_id and current_review and location_id is not null)
    then result := 'review';
  else
    select ms.* into s from public.merchant_setups ms
      join public.memberships m on m.user_id=ms.owner_id and m.organization_id=l.organization_id
      where ms.review_id=r.id and m.role='owner' and (actor is null or ms.owner_id=actor)
      order by (ms.version=edition) desc, ms.tested_at desc nulls last, ms.confirmed_at desc limit 1;
    due := least(r.reviewed_at + interval '1 year',s.accepted_at + interval '1 year');
    result := case
      when due<=instant then 'expired'
      when s.version<>edition then 'agreement'
      when s.tested_at is null or s.accepted_at is null then 'setup'
      else 'current' end;
  end if;
  return jsonb_build_object('state',result,'reviewed_at',r.reviewed_at,
    'accepted_at',s.accepted_at,'tested_at',s.tested_at,'due_at',due,
    'notice',result in ('review','restricted','expired','agreement')
      or coalesce(due<=instant+interval '30 days',false));
end;
$$;

-- As before, and a suspended location gets no new invitation. Those already shared, and the
-- printed code, still lead straight to the review form.
create or replace function public.issue_review_link(loc uuid, transaction_key uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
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

-- As before, and an invitation from before a suspension was lifted never offers the email again.
create or replace function public.open_review_link(link_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('form',r.form,'expired',
    coalesce((now() at time zone r.zone)::date > r.transaction_day, false))
  || case when o.is_test and not l.paused_by_plan and l.country_code='US' and l.region='NC'
    and r.zone=l.time_zone and r.transaction_day=(now() at time zone r.zone)::date
    and exists (select 1 from public.business_reviews b
      where b.location_id=l.id and b.id=r.review_id and b.current_review)
    and exists (select 1 from public.memberships m where m.organization_id=o.id and m.role='owner'
      and public.merchant_renewal_at(l.id,m.user_id,now())->>'state'='current')
    and not public.review_suspended(l.id,r.issued_at)
    then jsonb_build_object('sample_offer',jsonb_build_object(
      'business',l.name,'location_id',l.id,'zone',r.zone,'transaction_day',r.transaction_day))
    else '{}'::jsonb end
  from public.review_links r
    join public.listings s on s.location_id=r.location_id and s.site='google.com' and s.url=r.form
    join public.locations l on l.id=r.location_id
    join public.organizations o on o.id=l.organization_id and o.closing_at is null
  where r.token=link_token;
$$;
-- As before, and a request agreed to before then is not approved or sent.
create or replace function public.review_still_eligible(link public.review_links) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.locations l
    join public.organizations o on o.id=l.organization_id
    join public.business_reviews b on b.location_id=l.id and b.id=link.review_id and b.current_review
    join public.review_consents c on c.invitation=link.token and c.location_id=l.id
    join public.listings s on s.location_id=l.id and s.site='google.com' and s.url=link.form
    where l.id=link.location_id and o.is_test and o.closing_at is null
      and o.allowances ? 'review_requests'
      and not l.paused_by_plan and l.country_code='US' and l.region='NC' and l.time_zone=link.zone
      and link.verified_at is not null and link.released_at is null
      and c.withdrawn_at is null and c.outcome='sample_unsent'
      and exists (select 1 from public.memberships m where m.organization_id=o.id and m.role='owner'
        and public.merchant_renewal_at(l.id,m.user_id,now())->>'state'='current')
      and not public.review_suspended(l.id,link.issued_at)
  );
$$;
-- As before, and nothing is tried again at a suspended location.
create or replace function public.claim_action(action uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  a public.actions;
  org uuid;
  terms public.action_kind_terms;
  claim record;
  took date;
  try integer;
begin
  -- The organization before the request, as a suspension takes them. Claiming its allowance below
  -- takes the same lock, so this one is no weaker.
  perform 1 from public.organizations o where o.id = (
    select l.organization_id from public.actions r join public.locations l on l.id = r.location_id
    where r.id = action and r.kind = 'review_request') for update;
  select * into a from public.actions where id = action for update;
  if not found or a.status <> 'approved'
    or (a.carrying_since is not null and a.carrying_since >= now() - interval '10 minutes')
    or a.due_at > now()
  then
    return 0;
  end if;
  select l.organization_id into org from public.locations l where l.id = a.location_id;
  if public.organization_held(org) then
    return 0;
  end if;

  -- One that was with a worker when its location was suspended ends here, before another try.
  if a.kind='review_request' and public.review_suspended(a.location_id,a.proposed_at) then
    perform public.lapse_suspended_reviews(array[a.id]);
    return 0;
  end if;

  if a.approved_under is not null and (
    a.always_asks
    or not exists (
      select 1 from public.standing_permissions s
      join public.organizations o on o.id = s.organization_id
      where s.id = a.approved_under and s.ended_at is null
        and o.allowances ? 'standing_permission'
    )
  ) then
    perform public.return_to_waiting(action);
    return 0;
  end if;

  -- Approval alone is not delivery. Recheck standing permission above and
  -- eligibility here, without entering the receipt path or spending a place.
  if a.kind='review_request' and a.subject like 'invitation:%' then
    if now()>=a.not_before+interval '15 minutes' or not exists (
      select 1 from public.review_links r where r.action_id=a.id and public.review_still_eligible(r)
    ) then
      update public.actions set status='lapsed',lapsed_at=now(),
        lapse_reason=case when now()>=a.not_before+interval '15 minutes' then 'expired' else 'out_of_date' end
        where id=a.id;
    end if;
    return 0;
  end if;

  select * into terms from public.action_kind_terms t where t.kind = a.kind;
  if terms.allowance is not null and a.allowance_month is null then
    select * into claim from public.claim_allowance(org, terms.allowance);
    if not coalesce(claim.claimed, false) then
      update public.actions
      set status = 'failed', failed_at = now(), carrying_since = null,
          failure = 'Your plan has no more of these this month.'
      where id = action;
      return 0;
    end if;
    -- A kind included without a number counts nothing, so there is nothing to give back.
    if claim.allowed is not null then
      took := date_trunc('month', now() at time zone 'UTC')::date;
    end if;
  end if;

  update public.actions
  set carrying_since = now(), attempts = attempts + 1,
      allowance_month = coalesce(took, allowance_month)
  where id = action
  returning attempts into try;
  return try;
end;
$$;
-- As before, and a suspended location takes in no receipt, as one with its requests off.
create or replace function public.receive_receipt(
  connection uuid,
  sender text,
  customer text,
  day date,
  sample boolean default false
)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  s public.review_request_settings;
  from_sender public.receipt_senders;
  kept text;
begin
  select * into s from public.review_request_settings x where x.connection_id = connection;
  if not found or s.location_id is null then
    return 'unknown';
  end if;
  -- The lock a suspension waits for, so a receipt is either ended by it or sees it.
  perform 1 from public.organizations o where o.id = s.organization_id for key share;
  if s.released_at is not null or public.review_suspended(s.location_id) or not exists (
    select 1 from public.connections c
    where c.id = connection and c.status not in ('paused', 'removing', 'removed')
  ) then
    perform public.record_receipt_drop(s.location_id, 'not_on');
    return 'not_on';
  end if;

  insert into public.receipt_senders (organization_id, location_id, address)
  values (s.organization_id, s.location_id, lower(sender))
  on conflict (location_id, address) do nothing;
  select * into from_sender from public.receipt_senders r
  where r.location_id = s.location_id and r.address = lower(sender);
  if from_sender.status = 'declined' then
    perform public.record_receipt_drop(s.location_id, 'declined_sender');
    return 'declined_sender';
  end if;

  kept := case from_sender.status when 'confirmed' then 'ready' else 'held' end;
  insert into public.customer_contacts
    (organization_id, location_id, sender_id, address, job_day, status, sample_data)
  values (s.organization_id, s.location_id, from_sender.id, lower(customer), day, kept, sample)
  on conflict (location_id, address, job_day) do nothing;
  if kept = 'held' then
    update public.receipt_senders set untold = true where id = from_sender.id;
  end if;
  return kept;
end;
$$;
-- As before, and nobody is asked for a suspended location.
create or replace function public.propose_review_request(
  contact uuid,
  fingerprint text,
  what text,
  wording text
)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  c public.customer_contacts;
  s public.review_request_settings;
  zone text;
  allowance jsonb;
  locations integer;
  spoken_for integer;
  made public.actions;
begin
  -- The lock a suspension waits for, taken before the contact's, as a suspension does.
  perform 1 from public.organizations o where o.id =
    (select x.organization_id from public.customer_contacts x where x.id = contact) for key share;
  select * into c from public.customer_contacts x where x.id = contact for update;
  if not found or c.status <> 'ready' then
    return 'not_ready';
  end if;
  if exists (select 1 from public.actions a where a.contact_id = contact) then
    return 'already_proposed';
  end if;
  select o.allowances -> 'review_requests', o.max_locations into allowance, locations
  from public.organizations o where o.id = c.organization_id;
  if allowance is null then
    return 'not_included';
  end if;
  select * into s from public.review_request_settings x
  where x.location_id = c.location_id and x.released_at is null;
  if not found or public.review_suspended(c.location_id) or not exists (
    select 1 from public.connections x where x.id = s.connection_id and x.status = 'working'
  ) then
    return 'not_on';
  end if;
  select coalesce(l.time_zone, 'UTC') into zone from public.locations l where l.id = c.location_id;

  -- Nobody is asked once the week after the job is over, and nothing of them is kept.
  if ((c.job_day + 7) + time '10:00') at time zone zone <= now() then
    delete from public.customer_contacts where id = contact;
    return 'too_late';
  end if;

  -- Nobody whose address bounced hard or complained is asked by any organization again, and
  -- nothing of them is kept.
  if exists (
    select 1 from public.stopped_addresses stopped
    where stopped.fingerprint = propose_review_request.fingerprint
  ) then
    delete from public.customer_contacts where id = contact;
    return 'stopped';
  end if;

  -- Nobody the organization asked within twelve months, or who opted out of it, is asked, and
  -- nothing of them is kept.
  if exists (
    select 1 from public.opted_out_addresses o
    where o.organization_id = c.organization_id and o.fingerprint = propose_review_request.fingerprint
  ) then
    delete from public.customer_contacts where id = contact;
    return 'opted_out';
  end if;
  if exists (
    select 1 from public.asked_addresses o
    where o.organization_id = c.organization_id and o.fingerprint = propose_review_request.fingerprint
      and o.asked_at > now() - interval '12 months'
  ) then
    delete from public.customer_contacts where id = contact;
    return 'asked_before';
  end if;

  -- Once what the month allows is spoken for, by what was taken from it and by what is waiting or
  -- on its way, nobody more is asked: each is counted for the location, and nothing of them kept.
  if allowance <> 'true'::jsonb then
    select coalesce(sum(u.used), 0)::integer into spoken_for
    from public.allowance_use u
    where u.organization_id = c.organization_id and u.kind = 'review_requests'
      and u.month = date_trunc('month', now() at time zone 'UTC')::date;
    select spoken_for + count(*)::integer into spoken_for
    from public.actions a
    join public.locations l on l.id = a.location_id
    where l.organization_id = c.organization_id and a.kind = 'review_request'
      and a.allowance_month is null
      and (a.status = 'approved' or (a.status = 'proposed' and a.lapses_at > now()));
    if spoken_for >= (allowance #>> '{}')::integer * locations then
      perform public.record_receipt_drop(c.location_id, 'allowance_used');
      delete from public.customer_contacts where id = contact;
      return 'allowance_used';
    end if;
  end if;

  if wording is null then
    return 'no_wording';
  end if;

  select * into made from public.propose_action(
    c.location_id, 'review_request', s.connection_id, 'contact:' || contact, wording, what,
    jsonb_build_object('text', null), wording, 'rule'
  );
  if made.id is null then
    return 'not_proposed';
  end if;
  update public.actions
  set contact_id = contact,
      not_before = ((c.job_day + 1) + time '10:00') at time zone zone,
      lapses_at = ((c.job_day + 7) + time '10:00') at time zone zone
  where id = made.id
  returning * into made;
  return made.status::text;
end;
$$;
-- As before, and a request that failed is not asked for again while its location is suspended, or
-- after a suspension it was made before.
create or replace function public.retry_action(action uuid)
returns setof public.actions
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  a public.actions;
  terms public.action_kind_terms;
begin
  perform 1 from public.organizations o where o.id = (
    select l.organization_id from public.actions r join public.locations l on l.id = r.location_id
    where r.id = action and r.kind = 'review_request') for key share;
  select * into a from public.actions where id = action for update;
  if not found or not public.can_access_location(a.location_id) then
    return;
  end if;
  if a.status <> 'failed' then
    raise exception 'Only an action that failed can be asked for again.' using errcode = 'NC013';
  end if;
  if a.kind = 'review_request' and public.review_suspended(a.location_id, a.proposed_at) then
    raise exception 'Nearcited suspended review requests here, so this is not asked for again.'
      using errcode = 'NC013';
  end if;
  if a.not_before is not null and a.lapses_at <= now() then
    raise exception 'This is not asked for again: the week after the job is over.'
      using errcode = 'NC013';
  end if;
  if exists (
    select 1 from public.actions o
    where o.location_id = a.location_id and o.kind = a.kind and o.subject = a.subject
      and o.status in ('proposed', 'approved')
  ) then
    raise exception 'There is already one of these waiting or on its way.' using errcode = 'NC013';
  end if;
  select * into terms from public.action_kind_terms t where t.kind = a.kind;
  if terms.allowance is not null and not coalesce(public.allowance_has_room(
    (select l.organization_id from public.locations l where l.id = a.location_id),
    terms.allowance), false)
  then
    raise exception 'Your plan has no more of these this month.' using errcode = 'NC013';
  end if;

  return query
    insert into public.actions
      (location_id, kind, connection_id, subject, basis, summary, seen, proposed_text,
       written_by, status, approved_by, approved_by_email, approved_at, approved_text, retry_of,
       recommendation_id, seen_until, seen_dropped_at, contact_id, not_before, lapses_at)
    values
      (a.location_id, a.kind, a.connection_id, a.subject, a.basis, a.summary, a.seen,
       a.proposed_text, a.written_by, 'approved', caller,
       (select u.email from auth.users u where u.id = caller), now(), a.approved_text, a.id,
       a.recommendation_id, a.seen_until, a.seen_dropped_at, a.contact_id, a.not_before,
       case when a.not_before is null then now() + interval '14 days' else a.lapses_at end)
    returning *;
end;
$$;
-- As before, and the whole service is suspended until the operator lifts it. A backup may be older
-- than a suspension, and nothing in it says so.
create or replace function public.end_reviews_after_restore() returns integer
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
  insert into public.review_suspensions(scope,reason,suspended_at)
    values('service','recovery',public.review_clock()) on conflict do nothing;
  return ended;
end;
$$;
-- An owner's answer to a suspension: what happened, what they changed, and the operator's dated
-- decision. The words are the owner's own and are never logged or recorded anywhere else.
create table public.review_appeals (
  id uuid primary key default gen_random_uuid(),
  suspension_id uuid not null references public.review_suspensions on delete cascade,
  statement text not null check (char_length(statement) between 20 and 2000),
  submitted_at timestamptz not null,
  submitted_by uuid references auth.users on delete set null,
  due_at timestamptz not null,
  decided_at timestamptz,
  decided_by uuid references auth.users on delete set null,
  outcome text check (outcome in ('reinstated','rejected')),
  reason text,
  check ((decided_at is null) = (outcome is null) and (decided_at is null) = (reason is null)),
  check (outcome<>'reinstated' or reason in ('corrected','in_error','resolved')),
  check (outcome<>'rejected' or reason in ('not_corrected','unsupported'))
);
create unique index review_appeal_open on public.review_appeals(suspension_id) where decided_at is null;
create index review_appeal_suspension on public.review_appeals(suspension_id);
alter table public.review_appeals enable row level security;
revoke all on public.review_appeals from public,anon,authenticated,service_role;
create policy no_direct_access on public.review_appeals for all using (false) with check (false);

-- The appeals against one suspension, the latest first.
create function public.review_appeals_of(suspension uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('statement',a.statement,
      'submitted_at',a.submitted_at,'due_at',a.due_at,
      'overdue',a.decided_at is null and a.due_at<=public.review_clock(),
      'decided_at',a.decided_at,'outcome',a.outcome,'reason',a.reason)
    order by a.submitted_at desc,a.id),'[]')
  from public.review_appeals a where a.suspension_id=suspension;
$$;
revoke execute on function public.review_appeals_of(uuid) from public,anon,authenticated,service_role;

-- The operator's record of one suspension.
create function public.review_suspension_view(suspension uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',s.id,'scope',s.scope,
    'organization_id',s.organization_id,'organization',o.name,
    'location_id',s.location_id,'location',l.name,
    'reason',s.reason,'suspended_at',s.suspended_at,
    'lifted_at',s.lifted_at,'lift_reason',s.lift_reason,'appeals',public.review_appeals_of(s.id))
  from public.review_suspensions s
    left join public.organizations o on o.id=s.organization_id
    left join public.locations l on l.id=s.location_id
  where s.id=suspension;
$$;
revoke execute on function public.review_suspension_view(uuid) from public,anon,authenticated,service_role;

-- Every suspension in force, and those lifted in the last thirty days: appeals waiting for an
-- answer first, the soonest due at the top. Given a location, only those in force that reach it,
-- wherever they were made. Null for anyone but the operator.
create function public.operator_review_suspensions(loc uuid default null) returns jsonb
language sql stable security definer set search_path='' as $$
  select case when coalesce(public.is_operator(),false) then coalesce(
    (select jsonb_agg(public.review_suspension_view(s.id)
        order by a.due_at nulls last,s.lifted_at desc nulls first,s.suspended_at desc,s.id)
      from public.review_suspensions s
        left join public.review_appeals a on a.suspension_id=s.id and a.decided_at is null
      where case when loc is null
        then s.lifted_at is null or s.lifted_at>public.review_clock()-interval '30 days'
        else s.lifted_at is null and public.review_suspension_covers(s,loc) end),'[]') end;
$$;
revoke execute on function public.operator_review_suspensions(uuid) from public,anon,service_role;
grant execute on function public.operator_review_suspensions(uuid) to authenticated;

-- One step of the operator's, recorded in the same transaction (ADR 0005). Null where the caller
-- may not, or what it names is not there. A step that does not fit changes nothing and says why in
-- `refused`. A reason is a choice, so no record carries words about a customer.
create function public.operator_review_suspension(change jsonb) returns jsonb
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
    -- A business the organization no longer has a location for counts unless another account runs it.
    keys := array(select distinct b.business_key from public.business_reviews b
      where b.organization_id=org and b.status='verified' and case when loc is not null then b.location_id=loc
        else b.location_id is not null or not exists(select from public.business_reviews c
          where c.business_key=b.business_key and c.organization_id<>org
            and c.status='verified' and c.location_id is not null) end);
    insert into public.review_suspensions
      (scope,organization_id,location_id,business_keys,others,branches,reason,suspended_at,suspended_by)
      values(change->>'scope',org,loc,keys,
        array(select l.id from public.locations l where loc is not null and l.organization_id=org and l.id<>loc),
        array(select l.id from public.locations l cross join lateral (
            select c.business_key,c.status from public.business_reviews c where c.location_id=l.id
              order by c.current_review desc,c.reviewed_at desc,c.id desc limit 1) k
          where loc is not null and l.organization_id=org and l.id<>loc
            and k.status='verified' and k.business_key=any(keys)),
        why,instant,auth.uid())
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
        'reason',why,'ended',ended,'also',also)));
  end if;
  return jsonb_build_object('suspension',public.review_suspension_view(s.id),'refused',refused);
end;
$$;
revoke execute on function public.operator_review_suspension(jsonb) from public,anon,service_role;
grant execute on function public.operator_review_suspension(jsonb) to authenticated;

-- What an owner reads about one location: each suspension that reaches it, and for thirty days one
-- that was lifted. One made against another account of the same business shows as `business` alone,
-- because the rest is that account's. Null for anyone but an owner.
create function public.review_suspensions_at(loc uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select case when public.has_org_role(l.organization_id,array['owner']::public.member_role[]) then
    coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'scope',s.scope,'location_id',s.location_id,
        'reason',s.reason,'suspended_at',s.suspended_at,'lifted_at',s.lifted_at,'lift_reason',s.lift_reason,
        'can_appeal',s.scope<>'service' and s.lifted_at is null and not exists(
          select from public.review_appeals a where a.suspension_id=s.id and a.decided_at is null),
        'appeals',public.review_appeals_of(s.id))
        order by s.lifted_at desc nulls first,s.suspended_at desc,s.id)
      from public.review_suspensions s
      where (s.scope='service' or s.organization_id=l.organization_id)
        and (s.lifted_at is null or s.lifted_at>public.review_clock()-interval '30 days')
        and public.review_suspension_covers(s,l.id)),'[]')
    || case when exists(select from public.review_suspensions s where s.organization_id<>l.organization_id
        and s.lifted_at is null and public.review_suspension_covers(s,l.id))
      then jsonb_build_array(jsonb_build_object('id',null,'scope','business','location_id',null,
        'reason',null,'suspended_at',null,'lifted_at',null,'lift_reason',null,
        'can_appeal',false,'appeals','[]'::jsonb))
      else '[]' end end
  from public.locations l where l.id=loc;
$$;
revoke execute on function public.review_suspensions_at(uuid) from public,anon,service_role;
grant execute on function public.review_suspensions_at(uuid) to authenticated;

-- Takes an owner's appeal, due for an answer in five business days. It lifts nothing. Answers
-- `received`, or why not: `open` while one waits, `lifted`, or `unusable` for a statement of the
-- wrong length or with an email address in it. Null for anyone but an owner of the organization.
create function public.appeal_review_suspension(suspension uuid, statement text) returns text
language plpgsql security definer set search_path='' as $$
declare
  s public.review_suspensions;
  said text := btrim(statement,E' \t\r\n');
  instant timestamptz := public.review_clock();
begin
  select * into s from public.review_suspensions where id=suspension for update;
  if not found or not coalesce(
    public.has_org_role(s.organization_id,array['owner']::public.member_role[]),false) then return null; end if;
  if s.lifted_at is not null then return 'lifted'; end if;
  -- Checked here, so a failed insert never writes the words to the database's log.
  if said is null or char_length(said) not between 20 and 2000
    or said ~ '[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+' then return 'unusable'; end if;
  insert into public.review_appeals(suspension_id,statement,submitted_at,submitted_by,due_at)
    values(s.id,said,instant,auth.uid(),public.privacy_deadline(instant,5,true))
    on conflict do nothing;
  return case when found then 'received' else 'open' end;
end;
$$;
revoke execute on function public.appeal_review_suspension(uuid,text) from public,anon,service_role;
grant execute on function public.appeal_review_suspension(uuid,text) to authenticated;

-- What an owner downloads now holds the organization's suspensions and appeals. Otherwise the
-- function is as 20261111000000_found_answers.sql left it.
create or replace function public.export_organization(org uuid)
returns jsonb
language sql
stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'version', 1,
    'exported_at', now(),
    'organization', (
      select to_jsonb(r) from (
        select id, name, max_locations, max_queries_per_location, max_manual_scans_per_month,
          scan_every_days, surfaces, stronger_surfaces, is_test, emails_report, allowances,
          plan_key, created_at
        from public.organizations where id = o.id
      ) r
    ),
    'subscription_status', (
      select s.status from public.subscriptions s where s.organization_id = o.id
    ),
    'members', coalesce((
      select jsonb_agg(
        jsonb_build_object('email', u.email, 'role', m.role, 'joined_at', m.created_at)
        order by m.created_at, m.role, u.email
      )
      from public.memberships m
      left join auth.users u on u.id = m.user_id
      where m.organization_id = o.id
    ), '[]'),
    'locations', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.created_at, r.id) from (
        select id, organization_id, name, website, phone, address_line, city, region,
          postal_code, country_code, google_place_id, latitude, longitude, point_source,
          geocoded_from, primary_category, what_we_do, time_zone, paused_by_plan, last_scanned_at,
          created_at
        from public.locations where organization_id = o.id
      ) r
    ), '[]'),
    'prompts', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.created_at, r.id) from (
        select q.id, q.location_id, q.kind, q.text, q.is_active, q.set_aside_by_plan, q.created_at
        from public.tracked_queries q
        join public.locations l on l.id = q.location_id
        where l.organization_id = o.id
      ) r
    ), '[]'),
    'scans', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.created_at, r.id) from (
        select s.id, s.location_id, s.status, s.trigger, s.visibility_score, s.error,
          s.sample_data, s.tiers, s.created_at, s.started_at, s.finished_at
        from public.scans s
        join public.locations l on l.id = s.location_id
        where l.organization_id = o.id
      ) r
    ), '[]'),
    'answers', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.sampled_at, r.id) from (
        select x.id, x.scan_id, x.tracked_query_id, x.surface, x.shown, x.mentioned, x.position,
          x.competitors, x.cited_urls, x.answer_excerpt, x.phones, x.tier, x.sampled_at
        from public.scan_results x
        join public.scans s on s.id = x.scan_id
        join public.locations l on l.id = s.location_id
        where l.organization_id = o.id
      ) r
    ), '[]'),
    'tasks', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.created_at, r.id) from (
        select t.id, t.location_id, t.scan_id, t.rule, t.title, t.detail, t.status, t.acted_at,
          t.acted_by_action, t.created_at
        from public.recommendations t
        join public.locations l on l.id = t.location_id
        where l.organization_id = o.id
      ) r
    ), '[]'),
    'alerts', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.raised_at, r.id) from (
        select a.id, a.location_id, a.kind, a.tracked_query_id, a.surface, a.tier, a.facts, a.since,
          a.scan_id, a.raised_at, a.cleared_at, a.clear_reason, a.dismissed_at,
          a.dismissed_by_email
        from public.alerts a
        join public.locations l on l.id = a.location_id
        where l.organization_id = o.id
      ) r
    ), '[]'),
    'drafts', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.asked_at, r.id) from (
        select d.id, d.location_id, d.recommendation_id, d.status, d.asked_by_email, d.asked_at,
          d.failure, d.kind, d.text, d.written_at, d.sample_data
        from public.drafts d
        join public.locations l on l.id = d.location_id
        where l.organization_id = o.id
      ) r
    ), '[]'),
    'actions', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.proposed_at, r.id) from (
        select a.id, a.location_id, a.kind, a.connection_id, a.summary, a.seen,
          a.seen_dropped_at, a.proposed_text, a.written_by, a.status, a.proposed_at, a.lapses_at,
          a.due_at,
          a.approved_by_email, a.approved_at, a.approved_text, a.declined_by_email,
          a.declined_at, a.decline_reason, a.done_at, a.failed_at, a.failure, a.lapsed_at,
          a.lapse_reason, a.retry_of, a.takes_back, a.approved_under, a.approved_under_by_email,
          a.approved_under_at, a.always_asks
        from public.actions a
        join public.locations l on l.id = a.location_id
        where l.organization_id = o.id
      ) r
    ), '[]'),
    'standing_permissions', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.given_at, r.id) from (
        select s.id, s.kind, s.given_by_email, s.given_at, s.ended_at, s.ended_by_email,
          s.end_reason, s.ended_by_action
        from public.standing_permissions s where s.organization_id = o.id
      ) r
    ), '[]'),
    'invitations', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.created_at, r.id) from (
        select i.id, i.organization_id, i.email, i.role, i.invited_by_email, i.created_at,
          i.sent_at, i.expires_at, i.ended_at, i.outcome
        from public.invitations i where i.organization_id = o.id
      ) r
    ), '[]'),
    'connections', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.connected_at, r.id) from (
        select c.id, c.organization_id, c.kind, c.label, c.status, c.connected_by_email,
          c.connected_at, c.removed_by_email, c.removal_requested_at, c.removed_at,
          c.broken_reason, c.broken_at, c.paused_at, c.removal_reason, c.last_synced_at,
          c.choices,
          coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'location_id', cl.location_id, 'external_id', cl.external_id,
                'external_label', cl.external_label, 'matched_at', cl.matched_at
              )
              order by cl.matched_at, cl.location_id
            )
            from public.connection_locations cl where cl.connection_id = c.id
          ), '[]') as matches
        from public.connections c where c.organization_id = o.id
      ) r
    ), '[]'),
    'listings', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.set_at, r.site) from (
        select g.location_id, g.site, g.url, g.set_by_email, g.set_at
        from public.listings g
        join public.locations l on l.id = g.location_id
        where l.organization_id = o.id
      ) r
    ), '[]'),
    'page_addresses', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.set_at, r.recommendation_id) from (
        select p.location_id, p.recommendation_id, p.url, p.set_by_email, p.set_at, p.action_id
        from public.prompt_pages p
        join public.locations l on l.id = p.location_id
        where l.organization_id = o.id
      ) r
    ), '[]'),
    'visits', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.day, r.location_id, r.assistant, r.path) from (
        select v.location_id, v.day, v.assistant, v.path, v.count
        from public.visits v
        join public.locations l on l.id = v.location_id
        where l.organization_id = o.id
      ) r
    ), '[]'),
    'hosted_pages', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.published_at, r.id) from (
        select h.id, h.location_id, n.hostname, h.slug, h.title, h.copy, h.published_at,
          h.taken_back_at
        from public.hosted_pages h
        join public.locations l on l.id = h.location_id
        left join public.answer_subdomains n on n.connection_id = h.connection_id
        where l.organization_id = o.id
      ) r
    ), '[]'),
    'page_fetches', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.day, r.hosted_page_id, r.fetcher) from (
        select f.hosted_page_id, f.location_id, f.day, f.fetcher, f.count
        from public.hosted_page_fetches f
        join public.locations l on l.id = f.location_id
        where l.organization_id = o.id
      ) r
    ), '[]'),
    'site_fetches', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.day, r.location_id, r.fetcher, r.path) from (
        select f.location_id, f.day, f.fetcher, f.path, f.count, f.sample_data
        from public.site_fetches f
        join public.locations l on l.id = f.location_id
        where l.organization_id = o.id
      ) r
    ), '[]'),
    'analytics_visits', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.day, r.location_id, r.assistant, r.path) from (
        select a.location_id, a.day, a.assistant, a.path, a.count, a.sample_data
        from public.analytics_visits a
        join public.locations l on l.id = a.location_id
        where l.organization_id = o.id
      ) r
    ), '[]'),
    -- The receipt address is written out whole, as the shared package's receiptAddress() writes
    -- it: a subaddress of the receipts mailbox.
    'review_requests', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.address_made_at, r.connection_id) from (
        select s.connection_id, s.location_id,
          'receipts+' || s.receipt_address || '@nearcited.com' as receipt_address,
          s.address_made_at, s.site, s.reply_to, s.released_at
        from public.review_request_settings s
        where s.organization_id = o.id
      ) r
    ), '[]'),
    'found_answers', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.month, r.location_id, r.answer, r.assistant) from (
        select f.location_id, to_char(f.month, 'YYYY-MM') as month, f.answer, f.assistant,
          f.count, f.sample_data
        from public.found_answers f
        join public.locations l on l.id = f.location_id
        where l.organization_id = o.id
      ) r
    ), '[]'),
    -- The organization's own, without who decided or the business's fingerprints.
    'review_suspensions', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.suspended_at, r.id) from (
        select s.id, s.scope, s.location_id, s.reason, s.suspended_at, s.lifted_at, s.lift_reason,
          public.review_appeals_of(s.id) as appeals
        from public.review_suspensions s where s.organization_id = o.id
      ) r
    ), '[]')
  )
  from public.organizations o
  where o.id = org
    and exists (
      select 1 from public.memberships m
      where m.organization_id = o.id and m.user_id = (select auth.uid()) and m.role = 'owner'
    );
$$;
