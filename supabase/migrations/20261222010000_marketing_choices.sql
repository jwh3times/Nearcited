-- Owner-provisioned synthetic fixtures only. Verification includes an agreed
-- completion window and a merchant-owned opaque reference for each mailbox.
create table public.marketing_routes (
  business_key bytea primary key,
  digest bytea unique not null check (octet_length(digest)=32),
  verified_at timestamptz,
  completion_window interval not null check (completion_window>interval '0')
);
create table public.marketing_stops (
  business_key bytea references public.marketing_routes,
  fingerprint text check (fingerprint ~ '^[a-f0-9]{64}$'),
  customer uuid not null,
  id uuid unique not null default gen_random_uuid(),
  requested_at timestamptz,
  due_at timestamptz,
  picked_at timestamptz,
  received_at timestamptz,
  failed_at timestamptz,
  completed_at timestamptz,
  primary key (business_key,fingerprint),
  unique (business_key,customer),
  check ((requested_at is null) = (due_at is null))
);
alter table public.marketing_routes enable row level security;
alter table public.marketing_stops enable row level security;
revoke all on public.marketing_routes,public.marketing_stops from public,anon,authenticated,service_role;
create policy no_direct_access on public.marketing_routes for all using(false) with check(false);
create policy no_direct_access on public.marketing_stops for all using(false) with check(false);
create index outstanding_marketing on public.marketing_stops(business_key,due_at)
  where requested_at is not null and completed_at is null;

create function public.marketing_choice(capability text, receipt_id uuid, submit boolean)
returns text language plpgsql security definer set search_path='' as $$
declare
  c public.review_mail_choices;
  route public.marketing_routes;
  task public.marketing_stops;
  instant timestamptz := public.review_clock();
begin
  if length(coalesce(capability,''))<32 or not exists (select 1 from public.review_stop_config
    where digest=encode(sha256(convert_to(capability,'UTF8')),'hex')) then
    raise exception 'denied' using errcode='42501';
  end if;
  select m.* into c from public.review_mail_choices m join public.organizations o
    on o.id=m.organization_id and o.is_test where m.receipt=receipt_id and m.expires_at>now();
  if not found then return 'unavailable'; end if;
  select * into route from public.marketing_routes where business_key=c.business_key for share;
  select * into task from public.marketing_stops where business_key=c.business_key
    and fingerprint=c.fingerprint for update;
  if not found then return 'unavailable'; end if;
  if task.completed_at is not null then return 'completed'; end if;
  if task.requested_at is not null then return 'pending'; end if;
  if route.verified_at is null or route.verified_at>instant then return 'unavailable'; end if;
  if submit is not true then return 'available'; end if;
  if not exists (select from public.business_review_stops where business_key=c.business_key
    and fingerprint=c.fingerprint) then raise exception 'local stop required'; end if;
  update public.marketing_stops set requested_at=instant,due_at=instant+route.completion_window
    where id=task.id;
  return 'pending';
end;
$$;
revoke execute on function public.marketing_choice(text,uuid,boolean) from public,authenticated,service_role;
grant execute on function public.marketing_choice(text,uuid,boolean) to anon;

-- A compliance suspension retires verification. Completing the request does
-- not restore it. The operator must verify again, and only new transactions
-- can use that review ID. Existing action triggers release reserved capacity.
create function public.enforce_marketing_stop(business bytea) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.marketing_routes where business_key=business for update;
  if not found then return false; end if;
  update public.marketing_stops set failed_at=due_at where business_key=business
    and completed_at is null and failed_at is null and due_at<=public.review_clock();
  if not exists(select from public.marketing_stops where business_key=business
      and completed_at is null and failed_at is not null) then return false; end if;
  update public.business_reviews b set current_review=false from public.organizations o
    where b.business_key=business and b.current_review and o.id=b.organization_id and o.is_test;
  update public.actions a set status='lapsed',lapsed_at=public.review_clock(),lapse_reason='out_of_date'
    from public.review_links r join public.business_reviews b on b.id=r.review_id
    join public.organizations o on o.id=b.organization_id and o.is_test
    where b.business_key=business and r.action_id=a.id and a.status in ('proposed','approved');
  return true;
end;
$$;
revoke execute on function public.enforce_marketing_stop(bytea) from public,anon,authenticated,service_role;

-- At-least-once pickup. Rotate outstanding requests so one lost response
-- cannot starve later ones. Only the stable job ID and merchant reference leave.
create function public.marketing_relay(capability text, merchant_secret text, change jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  business bytea;
  task public.marketing_stops;
  step text := change->>'step';
  instant timestamptz := public.review_clock();
begin
  if length(coalesce(capability,''))<32 or not exists (select 1 from public.review_stop_config
    where digest=encode(sha256(convert_to(capability,'UTF8')),'hex')) then
    raise exception 'denied' using errcode='42501';
  end if;
  select business_key into business from public.marketing_routes
    where digest=sha256(convert_to(merchant_secret,'UTF8')) and length(merchant_secret)>=32
    and verified_at<=instant for update;
  if not found then return null; end if;
  if step='pickup' then
    select * into task from public.marketing_stops where business_key=business
      and requested_at is not null and completed_at is null
      order by picked_at nulls first,requested_at,id limit 1 for update;
    if found then
      update public.marketing_stops set picked_at=clock_timestamp() where id=task.id;
      return jsonb_build_object('stop',jsonb_build_object('id',task.id,'customer',task.customer));
    end if;
  elsif step in ('received','completed','failed') then
    -- A late confirmation must not conceal a missed deadline between sweeps.
    perform public.enforce_marketing_stop(business);
    update public.marketing_stops set
      received_at=coalesce(received_at,instant),
      failed_at=case when step='failed' and completed_at is null then coalesce(failed_at,instant) else failed_at end,
      completed_at=case when step='completed' then coalesce(completed_at,instant) else completed_at end
      where business_key=business and id=(change->>'id')::uuid and picked_at is not null;
    if not found then return null; end if;
    if step='failed' then perform public.enforce_marketing_stop(business); end if;
  else return null;
  end if;
  return jsonb_build_object('stop',null);
end;
$$;
revoke execute on function public.marketing_relay(text,text,jsonb) from public,authenticated,service_role;
grant execute on function public.marketing_relay(text,text,jsonb) to anon;

-- Keep both Worker entry points. Check even when no new handoff is attempted.
alter function public.settle_sample_reviews() rename to settle_sample_deliveries;
revoke execute on function public.settle_sample_deliveries() from public,anon,authenticated,service_role;
create function public.settle_sample_reviews() returns integer
language plpgsql security definer set search_path='' as $$
declare business bytea;
begin
  for business in select distinct business_key from public.marketing_stops
    where completed_at is null and due_at<=public.review_clock() and failed_at is null
    order by business_key
  loop
    perform public.enforce_marketing_stop(business);
  end loop;
  return public.settle_sample_deliveries();
end;
$$;
revoke execute on function public.settle_sample_reviews() from public,anon,authenticated;
grant execute on function public.settle_sample_reviews() to service_role;

alter function public.sample_review_handoff(uuid,jsonb) rename to try_sample_handoff;
revoke execute on function public.try_sample_handoff(uuid,jsonb) from public,anon,authenticated,service_role;
create function public.sample_review_handoff(action uuid, simulation jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare business bytea;
begin
  select c.business_key into business from public.review_links r join public.review_mail_choices c
    on c.receipt=r.cancellation_receipt where r.action_id=action;
  -- Acquire the route lock before checking the send window and readiness.
  if not found or public.enforce_marketing_stop(business) then return false; end if;
  begin
    if not public.try_sample_handoff(action,simulation) then return false; end if;
    if exists(select from public.marketing_stops where business_key=business
        and completed_at is null and due_at<=public.review_clock()) then
      raise exception 'Deadline crossed during handoff' using errcode='PMS01';
    end if;
    return true;
  exception when sqlstate 'PMS01' then
    -- Roll back only the attempt. Keep the suspension and cancellations.
    perform public.enforce_marketing_stop(business);
    return false;
  end;
end;
$$;
revoke execute on function public.sample_review_handoff(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.sample_review_handoff(uuid,jsonb) to service_role;
