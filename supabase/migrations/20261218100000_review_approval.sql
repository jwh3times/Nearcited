-- A link owns the association. An action never contains the invitation token,
-- cancellation receipt, fingerprint or consent record.
alter table public.review_links add column action_id uuid unique references public.actions on delete set null;
alter table public.actions add column review_batch uuid;

-- A verified place already passed the delivery month's capacity check, which
-- can differ from this month's balance. Keep the common standing permission path.
create or replace function public.propose_action(
  location uuid,
  of_kind public.action_kind,
  via uuid,
  about text,
  resting_on text,
  what text,
  was jsonb,
  new_text text,
  author text,
  for_task uuid default null,
  asks_always boolean default false
)
returns setof public.actions
language plpgsql security definer set search_path = ''
as $$
declare
  terms public.action_kind_terms;
  org uuid;
  permission public.standing_permissions;
begin
  if exists (
    select 1 from public.actions a
    where a.location_id = location and a.kind = of_kind and a.subject = about
      and (
        a.status in ('proposed', 'approved')
        or (a.status = 'declined' and a.basis = resting_on)
        or (a.status = 'done' and a.basis = resting_on and exists (
          select 1 from public.actions b where b.takes_back = a.id and b.status = 'done'
        ))
      )
  ) then
    return;
  end if;

  select l.organization_id into org from public.locations l where l.id = location;
  select * into terms from public.action_kind_terms t where t.kind = of_kind;
  if terms.allowance is not null and not (of_kind='review_request' and about like 'invitation:%') then
    if not coalesce(public.allowance_has_room(org, terms.allowance), false) then
      return;
    end if;
  end if;

  if for_task is not null and not exists (
    select 1 from public.recommendations r where r.id = for_task and r.location_id = location
  ) then
    raise exception 'A task belongs to the location its action is for.' using errcode = '22023';
  end if;

  if not coalesce(asks_always, false) then
    select s.* into permission
    from public.standing_permissions s
    join public.organizations o on o.id = s.organization_id
    where s.organization_id = org and s.kind = of_kind and s.ended_at is null
      and o.allowances ? 'standing_permission';
  end if;

  return query
    insert into public.actions
      (location_id, kind, connection_id, subject, basis, summary, seen, proposed_text, written_by,
       recommendation_id, seen_until, always_asks, status, approved_at, approved_under,
       approved_under_by_email, approved_under_at)
    values
      (location, of_kind, via, about, resting_on, what, was, new_text, author, for_task,
       case when was is not null and terms.keeps_seen_days is not null
         then now() + make_interval(days => terms.keeps_seen_days) end,
       coalesce(asks_always, false),
       case when permission.id is null then 'proposed' else 'approved' end::public.action_status,
       case when permission.id is not null then now() end,
       permission.id, permission.given_by_email, permission.given_at)
    returning *;
end;
$$;

create function public.propose_verified_review() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  select id into strict new.action_id from public.propose_action(
    new.location_id,'review_request',null,'invitation:' || gen_random_uuid(),
    'verified', 'Sample Google review request ' || left(new.transaction_id::text,8),
    null,null,'rule'
  );
  update public.actions set not_before=new.reserved_for,lapses_at=new.reserved_for
    where id=new.action_id;
  return new;
end;
$$;
revoke execute on function public.propose_verified_review() from public,anon,authenticated,service_role;
create trigger propose_verified_review before update of verified_at on public.review_links
  for each row when (old.verified_at is null and new.verified_at is not null)
  execute function public.propose_verified_review();

-- After midnight the offer has closed, but yesterday's verification is still
-- eligible until the promised morning. Check its bindings again.
create function public.review_still_eligible(link public.review_links) returns boolean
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
  );
$$;
revoke execute on function public.review_still_eligible(public.review_links) from public,anon,authenticated,service_role;

-- The client never supplies a subset. Serialize with reservation and cancellation.
create function public.approve_review_requests(loc uuid) returns integer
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
    order by a.id for update of a,t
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
revoke execute on function public.approve_review_requests(uuid) from public,anon,service_role;
grant execute on function public.approve_review_requests(uuid) to authenticated;

-- No individual approval, edited text, retry or free-form rejection. The normal
-- decline RPC records actor, time and reason. Terminal states return the place.
create function public.guard_verified_review() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.retry_of is not null or (new.status='approved' and new.approved_under is null
    and new.review_batch is null) then
    raise exception 'Approve all eligible requests together.' using errcode='NC013';
  end if;
  if new.status='declined' and (new.decline_reason is null or new.decline_reason not in
      ('Cancelled transaction','Refund','Duplicate','Incorrect recipient')) then
    raise exception 'Choose an objective exclusion reason.' using errcode='NC013';
  end if;
  if new.not_before is not null then
    new.lapses_at := new.not_before;
    new.due_at := case when new.status='approved' then new.not_before end;
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_verified_review() from public,anon,authenticated,service_role;
-- Runs after set_action_due_at, including when standing permission ends.
create trigger verified_review_guard before insert or update on public.actions
  for each row when (new.kind='review_request' and new.subject like 'invitation:%')
  execute function public.guard_verified_review();

create function public.release_review_action() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.review_links set released_at=now(),release_reason=case
    when new.status='declined' then 'decline'
    when new.lapse_reason='expired' then 'expire' else 'fail' end
    where action_id=new.id and released_at is null;
  return null;
end;
$$;
revoke execute on function public.release_review_action() from public,anon,authenticated,service_role;
create trigger release_review_action after update of status on public.actions
  for each row when (new.kind='review_request' and new.subject like 'invitation:%'
    and new.status in ('declined','lapsed','failed'))
  execute function public.release_review_action();

create function public.end_released_review() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.actions set status='lapsed',lapsed_at=now(),
    lapse_reason=case when new.release_reason='expire' then 'expired' else 'out_of_date' end
    where id=new.action_id and status in ('proposed','approved');
  return null;
end;
$$;
revoke execute on function public.end_released_review() from public,anon,authenticated,service_role;
create trigger end_released_review after update of released_at on public.review_links
  for each row when (old.released_at is null and new.released_at is not null)
  execute function public.end_released_review();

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
