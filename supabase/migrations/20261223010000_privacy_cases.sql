-- ADR 0041. Follows each access, correction or deletion request from filing to verified completion.
--
-- The Worker deployed before this migration keeps working: `privacy_center()` keeps its arguments
-- and the shape of its answer, and nothing else it calls changes shape.

-- The one request a correction is about, by its receipt. Null where it is about every one.
alter table public.privacy_requests add column about uuid;
-- What a customer had corrected. The evidence keeps what it recorded, with this beside it.
alter table public.review_consents add column corrections text[] not null default '{}'
  check (corrections <@ array['visit','declarations','choice']);

-- One case for each request a customer filed. It holds what the operator did and when, and nothing
-- they typed. `receipts` and `invitations` point at the records of the mailbox that asked. They are
-- cleared once no appeal can be made.
create table public.privacy_cases (
  request_id uuid primary key references public.privacy_requests on delete cascade,
  receipts uuid[] not null default '{}',
  invitations uuid[] not null default '{}',
  -- When this round began: the filing, or the customer's appeal.
  round_at timestamptz not null,
  ack_due_at timestamptz not null,
  acknowledged_at timestamptz,
  jurisdiction text check (jurisdiction ~ '^(unknown|[A-Z]{2}(-[A-Z0-9]{1,3})?)$'),
  complex boolean not null default false,
  legal_due_on date,
  due_at timestamptz not null,
  looked_at timestamptz,
  carried_out_at timestamptz,
  breach_at timestamptz,
  breach_case uuid,
  breach_assessed_at timestamptz,
  closed_at timestamptz,
  outcome text check (outcome in ('done','declined')),
  reason text check (reason in ('nothing_held','accurate')),
  kept text[] not null default '{}'
    check (kept <@ array['address','evidence','repeat','stop','links','marketing']),
  appealed_at timestamptz,
  check ((closed_at is null) = (outcome is null)),
  check ((outcome is not distinct from 'declined') = (reason is not null)),
  check ((breach_assessed_at is null) = (breach_case is null))
);
create index privacy_case_open on public.privacy_cases(due_at) where closed_at is null;
alter table public.privacy_cases enable row level security;
revoke all on public.privacy_cases from public,anon,authenticated,service_role;
create policy no_direct_access on public.privacy_cases for all using (false) with check (false);

-- Whose help a case needs. The business, or a company that processes data for us.
create table public.privacy_case_help (
  request_id uuid not null references public.privacy_cases on delete cascade,
  party text not null check (party in ('merchant','supabase','cloudflare','resend')),
  asked_at timestamptz not null,
  confirmed_at timestamptz,
  primary key (request_id,party)
);
alter table public.privacy_case_help enable row level security;
revoke all on public.privacy_case_help from public,anon,authenticated,service_role;
create policy no_direct_access on public.privacy_case_help for all using (false) with check (false);

-- The same time of day so many days on, by the operator's clock. A business day is any weekday: a
-- public holiday counts as one, which only brings the deadline forward.
create function public.privacy_deadline(started timestamptz, days integer, business_days boolean)
returns timestamptz language plpgsql immutable set search_path='' as $$
declare
  t timestamp := started at time zone 'America/New_York';
  remaining integer := days;
begin
  while remaining>0 loop
    t := t+interval '1 day';
    if not business_days or extract(isodow from t)<6 then remaining := remaining-1; end if;
  end loop;
  return t at time zone 'America/New_York';
end;
$$;
revoke execute on function public.privacy_deadline(timestamptz,integer,boolean)
  from public,anon,authenticated,service_role;

-- Seven calendar days for a routine deletion, fourteen for access or a correction, thirty for a
-- complex one, and never later than the end of the day the law sets.
create function public.privacy_due(kind text, started timestamptz, is_complex boolean, legal date)
returns timestamptz language sql immutable set search_path='' as $$
  select least(
    public.privacy_deadline(started,case when is_complex then 30 when kind='deletion' then 7 else 14 end,false),
    (legal+1)::timestamp at time zone 'America/New_York');
$$;
revoke execute on function public.privacy_due(text,timestamptz,boolean,date)
  from public,anon,authenticated,service_role;

-- What must happen next, and by when.
create function public.privacy_next_due(c public.privacy_cases) returns timestamptz
language sql immutable set search_path='' as $$
  select case when c.acknowledged_at is null then least(c.ack_due_at,c.due_at) else c.due_at end;
$$;
create function public.privacy_breach_open(c public.privacy_cases) returns boolean
language sql immutable set search_path='' as $$
  select c.breach_at is not null and c.breach_assessed_at is null;
$$;
revoke execute on function public.privacy_next_due(public.privacy_cases),
  public.privacy_breach_open(public.privacy_cases) from public,anon,authenticated,service_role;

-- Finds the consents a case is about and keeps them with it. A receipt leads to the invitation it
-- verified for about a month. A sent request is also matched, by the key its repeat check is made
-- of, for twelve months. An older one leads back to no mailbox, and the customer's page says so.
create function public.trace_privacy_case(request uuid) returns void
language sql security definer set search_path='' as $$
  update public.privacy_cases c set invitations=array(
      select unnest(c.invitations)
      union select r.token from public.review_mail_choices m
        join public.review_links r on r.token=m.invitation and r.cancellation_receipt=m.receipt
        where m.receipt=any(c.receipts)
      union select e.invitation from public.review_consents e
        where p.about is null and e.consent_at<=p.received_at
          and e.sample_match=sha256(p.business_key || convert_to(p.fingerprint,'UTF8')))
    from public.privacy_requests p where p.id=c.request_id and c.request_id=request;
$$;
revoke execute on function public.trace_privacy_case(uuid) from public,anon,authenticated,service_role;

create function public.start_privacy_case(p public.privacy_requests) returns void
language plpgsql security definer set search_path='' as $$
begin
  insert into public.privacy_cases(request_id,receipts,round_at,ack_due_at,due_at)
    values(p.id,
      array(select m.receipt from public.review_mail_choices m where m.fingerprint=p.fingerprint
        and m.business_key=p.business_key and m.expires_at>now() and m.receipt=coalesce(p.about,m.receipt)),
      p.received_at,public.privacy_deadline(p.received_at,2,true),
      public.privacy_due(p.kind,p.received_at,false,null));
  perform public.trace_privacy_case(p.id);
end;
$$;
revoke execute on function public.start_privacy_case(public.privacy_requests)
  from public,anon,authenticated,service_role;
-- A trigger, so that whatever files a request also starts its clock.
create function public.open_privacy_case() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform public.start_privacy_case(new);
  return null;
end;
$$;
revoke execute on function public.open_privacy_case() from public,anon,authenticated,service_role;
create trigger open_privacy_case after insert on public.privacy_requests
  for each row when (new.kind<>'resubscribe') execute function public.open_privacy_case();

-- How long after a request closes the customer may appeal, and may still read its answer.
create function public.privacy_appeal_until(closed timestamptz) returns timestamptz
language sql immutable set search_path='' as $$ select closed+interval '1440 hours' $$;
revoke execute on function public.privacy_appeal_until(timestamptz)
  from public,anon,authenticated,service_role;

-- What the operator reads of one case. No fingerprint, address, mask or internal key.
create function public.privacy_case_view(request uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'id',p.id,
    'business',(select l.name from public.business_reviews b
      join public.locations l on l.id=b.location_id
      where b.business_key=p.business_key and b.status='verified' and b.current_review
      order by l.created_at,l.id limit 1),
    'kind',p.kind,'subject',p.subject,'received_at',p.received_at,
    'ack_due_at',c.ack_due_at,'acknowledged_at',c.acknowledged_at,
    -- The declaration every consent needs, for the operator to acknowledge by.
    'declared',case when exists(select from public.review_consents e
      where e.invitation=any(c.invitations) and e.nc_resident) then 'US-NC' end,
    'jurisdiction',c.jurisdiction,'complex',c.complex,'legal_due_on',c.legal_due_on,
    'due_at',c.due_at,
    'overdue',c.closed_at is null and public.review_clock()>=public.privacy_next_due(c),
    'looked_at',c.looked_at,'carried_out_at',c.carried_out_at,
    'help',coalesce((select jsonb_agg(jsonb_build_object('party',h.party,'asked_at',h.asked_at,
        'confirmed_at',h.confirmed_at) order by h.party)
      from public.privacy_case_help h where h.request_id=p.id),'[]'),
    'breach_at',c.breach_at,'breach_assessed_at',c.breach_assessed_at,
    'closed_at',c.closed_at,'outcome',c.outcome,'reason',c.reason,'kept',to_jsonb(c.kept),
    'appealed_at',c.appealed_at)
  from public.privacy_requests p join public.privacy_cases c on c.request_id=p.id
  where p.id=request and p.expires_at>now();
$$;
revoke execute on function public.privacy_case_view(uuid)
  from public,anon,authenticated,service_role;

-- Every open case and those closed within the time a customer has to appeal. A suspected breach comes
-- first, on a closed case too, then the open ones by their next deadline. One value, so no page limit cuts it short.
create function public.operator_privacy_cases() returns jsonb
language sql stable security definer set search_path='' as $$
  select case when public.is_operator() then coalesce(
    (select jsonb_agg(v.item order by not public.privacy_breach_open(c),
        c.closed_at is not null,
        case when c.closed_at is null then public.privacy_next_due(c) end,
        c.closed_at desc,c.request_id)
      from public.privacy_cases c cross join lateral (select public.privacy_case_view(c.request_id) as item) v
      where v.item is not null and (c.closed_at is null
        or public.review_clock()<public.privacy_appeal_until(c.closed_at)
        or public.privacy_breach_open(c))),'[]') end;
$$;
revoke execute on function public.operator_privacy_cases() from public,anon,service_role;
grant execute on function public.operator_privacy_cases() to authenticated;

-- An uncorrected record keeps the shape the Worker deployed before this migration reads.
create or replace function public.review_consent(link_token uuid, fingerprint text) returns jsonb
language sql stable security definer set search_path='' as $$
  select (to_jsonb(c) - 'address_key' - 'hold_case' - 'hold_until' - 'sample_match'
    - 'sample_at' - 'sample_response' - 'sample_result' - 'corrections') || jsonb_build_object('outcome',
      coalesce('sample_' || coalesce(c.sample_result,c.sample_response),c.outcome))
    || case when c.corrections='{}' then '{}'::jsonb else jsonb_build_object('corrections',c.corrections) end
  from public.review_consents c where invitation=link_token and address_key=fingerprint
    and (expires_at>now() or hold_until>now());
$$;

-- The mailbox's requests that could still be sent, of those it had when it asked. One it made
-- since is a fresh choice, and no case touches it.
create function public.privacy_unsent(request uuid) returns table(receipt uuid)
language sql stable security definer set search_path='' as $$
  select m.receipt from public.privacy_cases c join public.review_mail_choices m on m.receipt=any(c.receipts)
    join public.review_links r on r.token=m.invitation
  where c.request_id=request and m.cancelled_at is null and r.released_at is null
    and not exists(select from public.review_consents e where e.invitation=m.invitation and e.sample_at is not null)
  order by m.organization_id,m.receipt;
$$;
revoke execute on function public.privacy_unsent(uuid) from public,anon,authenticated,service_role;

-- The restricted lookup: how much is held for the one mailbox at the one business, in counts. A
-- bounce, a complaint and an organization's repeat check are left out, since each may tell of
-- another business.
create function public.privacy_held(request uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'unsent',(select count(*) from public.privacy_unsent(request)),
    'addresses',(select count(*) from public.review_addresses a where a.receipt=any(c.receipts)),
    'links',(select count(*) from public.review_mail_choices m
      where m.receipt=any(c.receipts) and m.expires_at>now()),
    'consents',count(e.invitation),
    'repeat',coalesce(bool_or(e.sample_match is not null),false),
    'opted_out',exists(select from public.business_review_stops s
      where s.business_key=p.business_key and s.fingerprint=p.fingerprint)
      -- As privacy_center() shows it to the customer, an opt-out from an earlier link included.
      or exists(select from public.opted_out_addresses s join public.business_reviews b using(organization_id)
        join public.organizations o on o.id=b.organization_id and o.is_test
        where s.fingerprint=p.fingerprint and b.business_key=p.business_key and b.status='verified'),
    'marketing',exists(select from public.marketing_stops s where s.business_key=p.business_key
      and s.fingerprint=p.fingerprint and s.requested_at is not null))
  from public.privacy_requests p join public.privacy_cases c on c.request_id=p.id
  left join public.review_consents e on e.invitation=any(c.invitations)
    and (e.expires_at>now() or e.hold_until>now())
  where p.id=request group by p.id,c.request_id;
$$;
revoke execute on function public.privacy_held(uuid) from public,anon,authenticated,service_role;
create function public.privacy_nothing_held() returns jsonb language sql immutable set search_path='' as $$
  select '{"unsent":0,"addresses":0,"links":0,"consents":0,"repeat":false,"opted_out":false,"marketing":false}'::jsonb;
$$;
revoke execute on function public.privacy_nothing_held() from public,anon,authenticated,service_role;

-- One step of the operator's on one case, recorded in the same transaction (ADR 0005). Null where
-- the caller may not, or there is no such case. A step that does not fit changes nothing and says
-- why in `refused`. The mailbox's lock comes first, as in every stop and withdrawal.
create function public.operator_privacy_step(request uuid, change jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  p public.privacy_requests;
  c public.privacy_cases;
  step text := change->>'step';
  instant timestamptz := public.review_clock();
  due timestamptz;
  held jsonb;
  refused text;
begin
  if not coalesce(public.is_operator(),false) then return null; end if;
  select * into p from public.privacy_requests where id=request and expires_at>now();
  if not found then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(p.fingerprint,0));
  select * into c from public.privacy_cases where request_id=request for update;
  if not found then return null; end if;

  if step='breach' then
    if public.privacy_breach_open(c) then refused := 'breach_open';
    else
      update public.privacy_cases set breach_at=instant,breach_case=null,breach_assessed_at=null
        where request_id=request;
    end if;
  elsif step='assess' then
    -- The incident's own restricted file holds what was found and who was told.
    update public.privacy_cases set breach_case=(change->>'breach_case')::uuid,breach_assessed_at=instant
      where request_id=request and breach_at is not null and breach_assessed_at is null;
    if not found then refused := 'no_breach'; end if;
  elsif c.closed_at is not null then refused := 'closed';
  elsif step='acknowledge' then
    if c.acknowledged_at is not null then refused := 'acknowledged';
    else
      update public.privacy_cases set acknowledged_at=instant,jurisdiction=change->>'jurisdiction',
        legal_due_on=(change->>'legal_due_on')::date,
        due_at=public.privacy_due(p.kind,c.round_at,c.complex,(change->>'legal_due_on')::date)
        where request_id=request;
    end if;
  elsif c.acknowledged_at is null then refused := 'not_acknowledged';
  elsif step='deadline' then
    due := public.privacy_due(p.kind,c.round_at,(change->>'complex')::boolean,(change->>'legal_due_on')::date);
    -- A deadline that was missed stays missed.
    if instant>=c.due_at and due>c.due_at then refused := 'too_late';
    else
      update public.privacy_cases set complex=(change->>'complex')::boolean,
        legal_due_on=(change->>'legal_due_on')::date,due_at=due where request_id=request;
    end if;
  elsif step='ask' then
    if change->>'party'='merchant' and not exists(select from public.business_reviews b
      where b.business_key=p.business_key and b.status='verified' and b.current_review
        and b.location_id is not null) then refused := 'no_owner';
    else
      insert into public.privacy_case_help values(request,change->>'party',instant)
        on conflict (request_id,party) do update set asked_at=excluded.asked_at,confirmed_at=null;
    end if;
  elsif step='confirm' then
    update public.privacy_case_help set confirmed_at=instant
      where request_id=request and party=change->>'party' and confirmed_at is null;
    if not found then refused := 'not_asked'; end if;
  elsif step='look' then
    -- One verified since the filing is found now, and again before anything rests on the lookup.
    perform public.trace_privacy_case(request);
    update public.privacy_cases set looked_at=instant where request_id=request;
    held := public.privacy_held(request);
  elsif step in ('carry_out','close') and c.looked_at is null then refused := 'not_looked';
  elsif step='carry_out' then
    if p.kind='access' then refused := 'nothing_to_do';
    else
      perform public.trace_privacy_case(request);
      -- What rests on a record the customer disputes cannot be sent either.
      perform public.withdraw_review(p.fingerprint,null,u.receipt,null)
        from public.privacy_unsent(request) u;
      delete from public.review_addresses where receipt=any(c.receipts);
      if p.kind='correction' then
        update public.review_consents e set corrections=e.corrections || p.subject
          from public.privacy_cases k where k.request_id=request and e.invitation=any(k.invitations)
            and not p.subject=any(e.corrections);
      end if;
      update public.privacy_cases set carried_out_at=instant where request_id=request;
      held := public.privacy_held(request);
    end if;
  elsif step='close' then
    if not coalesce((change->>'outcome'='done' and change->>'reason' is null)
      or (change->>'outcome'='declined' and (change->>'reason'='nothing_held'
        or (change->>'reason'='accurate' and p.kind='correction'))),false) then
      raise exception 'invalid outcome';
    end if;
    -- The second lookup. The database looks again as it closes the case, and believes no report.
    perform public.trace_privacy_case(request);
    held := public.privacy_held(request);
    if public.privacy_breach_open(c) then refused := 'breach_open';
    elsif exists(select from public.privacy_case_help where request_id=request and confirmed_at is null)
      then refused := 'waiting_on_help';
    -- A correction is about a consent record, whatever else is held.
    elsif change->>'reason'='nothing_held' then
      if (p.kind='correction' and (held->>'consents')::integer>0)
        or (p.kind<>'correction' and held<>public.privacy_nothing_held()) then refused := 'still_held'; end if;
    elsif p.kind='correction' and (held->>'consents')::integer=0 then refused := 'nothing_held';
    elsif change->>'outcome'='done' and p.kind<>'access' then
      if c.carried_out_at is null then refused := 'not_carried_out';
      elsif (held->>'unsent')::integer>0 or (held->>'addresses')::integer>0
        or (p.kind='correction' and exists(select from public.privacy_cases k join public.review_consents e
          on e.invitation=any(k.invitations) where k.request_id=request and not p.subject=any(e.corrections)))
        then refused := 'still_held';
      end if;
    end if;
    if refused is null then
      update public.privacy_cases set closed_at=instant,outcome=change->>'outcome',
        reason=change->>'reason',
        kept=case when p.kind<>'correction' and change->>'outcome'='done' then array_remove(array[
          case when (held->>'addresses')::integer>0 then 'address' end,
          case when (held->>'consents')::integer>0 then 'evidence' end,
          case when (held->>'repeat')::boolean then 'repeat' end,
          case when (held->>'opted_out')::boolean then 'stop' end,
          case when (held->>'links')::integer>0 then 'links' end,
          case when (held->>'marketing')::boolean then 'marketing' end],null) else '{}' end
        where request_id=request;
    end if;
  else raise exception 'invalid step';
  end if;

  -- Named fields only, so nothing a caller adds reaches the record.
  if refused is null then
    insert into public.operator_actions(actor_id,action,detail)
      values(auth.uid(),'privacy_request',jsonb_strip_nulls(jsonb_build_object('request',request,
        'step',step,
        'jurisdiction',case when step='acknowledge' then change->>'jurisdiction' end,
        'complex',case when step='deadline' then (change->>'complex')::boolean end,
        'legal_due_on',case when step in ('acknowledge','deadline') then (change->>'legal_due_on')::date end,
        'party',case when step in ('ask','confirm') then change->>'party' end,
        'outcome',case when step='close' then change->>'outcome' end,
        'reason',case when step='close' then change->>'reason' end,
        'breach_case',case when step='assess' then (change->>'breach_case')::uuid end)));
  end if;
  return jsonb_build_object('case',public.privacy_case_view(request),'held',held,'refused',refused);
end;
$$;
revoke execute on function public.operator_privacy_step(uuid,jsonb) from public,anon,service_role;
grant execute on function public.operator_privacy_step(uuid,jsonb) to authenticated;

-- What an organization's owner is asked to help with, and nothing else about any request. A
-- disputed visit is named by its day, at their own locations, so that they can check it.
create function public.privacy_help(org uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select case when public.has_org_role(org,array['owner']::public.member_role[]) then coalesce(
    (select jsonb_agg(jsonb_build_object('id',p.id,
        'business',(select l.name from public.business_reviews b join public.locations l on l.id=b.location_id
          where b.organization_id=org and b.business_key=p.business_key and b.status='verified'
            and b.current_review order by l.created_at,l.id limit 1),
        'kind',p.kind,'subject',p.subject,'asked_at',h.asked_at,'due_at',c.due_at,
        'days',coalesce((select jsonb_agg(distinct r.transaction_day)
          from public.review_links r
          join public.locations l on l.id=r.location_id and l.organization_id=org
          where p.subject='visit' and r.token=any(c.invitations)),'[]'))
        order by c.due_at,p.id)
      from public.privacy_case_help h join public.privacy_cases c using(request_id)
      join public.privacy_requests p on p.id=h.request_id
      where h.party='merchant' and h.confirmed_at is null and c.closed_at is null
        and exists(select from public.business_reviews b where b.organization_id=org
          and b.business_key=p.business_key and b.status='verified' and b.current_review
          and b.location_id is not null)),'[]') end;
$$;
revoke execute on function public.privacy_help(uuid) from public,anon,service_role;
grant execute on function public.privacy_help(uuid) to authenticated;

-- What the customer reads of their own case, once they have verified their mailbox again.
create function public.privacy_answer(request uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'state',case when c.closed_at is not null then 'closed'
      when c.acknowledged_at is not null then 'acknowledged' else 'received' end,
    'ack_due_at',c.ack_due_at,'due_at',c.due_at,'closed_at',c.closed_at,
    'outcome',c.outcome,'reason',c.reason,'kept',to_jsonb(c.kept),
    'appealed_at',c.appealed_at,
    'appeal_until',case when c.appealed_at is null
      and public.review_clock()<public.privacy_appeal_until(c.closed_at)
      then public.privacy_appeal_until(c.closed_at) end,
    -- The answer to a request to see what is held, once the operator has released it and while the
    -- case still says which records it was about.
    'consents_until',case when p.kind='access' and c.outcome='done'
      and public.review_clock()<public.privacy_appeal_until(c.closed_at)
      then public.privacy_appeal_until(c.closed_at) end,
    'consents',case when p.kind='access' and c.outcome='done'
      and public.review_clock()<public.privacy_appeal_until(c.closed_at) then coalesce((
      select jsonb_agg(jsonb_build_object('consent_at',e.consent_at,'verified_at',e.verified_at,
          'consent_version',e.consent_version,'adult',e.adult,'nc_resident',e.nc_resident,
          'withdrawn_at',e.withdrawn_at,
          'outcome',coalesce('sample_' || coalesce(e.sample_result,e.sample_response),e.outcome),
          'corrections',e.corrections,'expires_at',greatest(e.expires_at,e.hold_until),
          -- Named only as reviewed, as in privacy_center().
          'location',(select l.name from public.business_reviews b join public.locations l on l.id=b.location_id
            where b.location_id=e.location_id and b.business_key=p.business_key and b.status='verified'
              and b.current_review limit 1),
          'transaction_id',e.transaction_id,'sent_at',e.sample_at) order by e.consent_at,e.invitation)
      from public.review_consents e where e.invitation=any(c.invitations)
        and (e.expires_at>now() or e.hold_until>now())),'[]') end)
  from public.privacy_requests p join public.privacy_cases c on c.request_id=p.id where p.id=request;
$$;
revoke execute on function public.privacy_answer(uuid) from public,anon,authenticated,service_role;

-- As before, but for what files a request.
create or replace function public.privacy_center(fp text, place jsonb, change jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  business bytea;
  orgs uuid[];
  choice public.review_mail_choices;
  step text := change->>'step';
  instant timestamptz := public.review_clock();
  wider boolean := false;
  lifted boolean;
begin
  if coalesce(fp,'') !~ '^[a-f0-9]{64}$' then return null; end if;
  if place ? 'receipt' then
    select business_key into business from public.review_mail_choices
      where receipt=(place->>'receipt')::uuid and expires_at>now();
  else
    -- Only a site the operator reviewed counts. An edit ends the review, so typing in
    -- another business's site neither takes nor blocks it. A site at locations that
    -- two verified businesses have used identifies neither.
    select decode(min(encode(b.business_key,'hex')),'hex') into business from public.business_reviews b
      where b.status='verified' and b.location_id in (select c.location_id
        from public.business_reviews c join public.locations l on l.id=c.location_id
        join public.organizations o on o.id=c.organization_id and o.is_test
        where c.current_review and c.status='verified'
          and public.site_host(l.website)=place->>'website')
      having count(distinct b.business_key)=1;
  end if;
  if business is null then return null; end if;

  -- Taken before any stop is read, in the order withdraw_review() takes its locks.
  perform pg_advisory_xact_lock(hashtextextended(fp,0));
  select array_agg(distinct b.organization_id) into orgs from public.business_reviews b
    join public.organizations o on o.id=b.organization_id and o.is_test
    where b.business_key=business and b.status='verified';

  if step='cancel' then
    select * into choice from public.review_mail_choices where receipt=(change->>'receipt')::uuid
      and fingerprint=fp and business_key=business and expires_at>now();
    if found then
      perform public.withdraw_review(fp,choice.organization_id,choice.receipt,null);
    end if;
  elsif step='stop' then
    insert into public.business_review_stops values(business,fp) on conflict do nothing;
    perform public.withdraw_review(fp,null,null,business);
  elsif step='resubscribe' and change->>'version'='2026-12-22' then
    -- An earlier opt-out names an organization. Where that covers any other
    -- business, or a location nobody verified, lifting it would lift theirs too.
    if exists(select from public.opted_out_addresses s join public.locations l
        on l.organization_id=s.organization_id
        where s.organization_id=any(orgs) and s.fingerprint=fp
        and not exists(select from public.business_reviews b where b.location_id=l.id
          and b.status='verified' and b.business_key=business))
      or exists(select from public.opted_out_addresses s join public.business_reviews b
        using(organization_id) where s.organization_id=any(orgs) and s.fingerprint=fp
        and b.status='verified' and b.business_key<>business) then
      wider := true;
    end if;
    if not wider then
      delete from public.business_review_stops where business_key=business and fingerprint=fp;
      lifted := found;
      delete from public.opted_out_addresses where organization_id=any(orgs) and fingerprint=fp;
      if lifted or found then
        -- Whatever waited under the stop stays cancelled.
        perform public.withdraw_review(fp,null,null,business);
        insert into public.privacy_requests(business_key,fingerprint,kind,wording,received_at,expires_at)
          values(business,fp,'resubscribe','2026-12-22',instant,instant+interval '3 years');
      end if;
    end if;
  elsif step in ('access','correction','deletion') then
    -- A correction can name one of the mailbox's own requests. Naming any other files nothing.
    -- Submitting the form twice files one request, but an answered one, or one made before the
    -- mailbox had what it has now, does not stand in for this.
    if (not change ? 'receipt' or exists(select from public.review_mail_choices m
        where m.receipt=(change->>'receipt')::uuid and m.fingerprint=fp and m.business_key=business
          and m.expires_at>now()))
      and not exists(select from public.privacy_requests p join public.privacy_cases c on c.request_id=p.id
        where p.business_key=business and p.fingerprint=fp and p.kind=step
          and p.subject is not distinct from change->>'subject'
          and p.about is not distinct from (change->>'receipt')::uuid
          and p.received_at>instant-interval '1 day' and c.closed_at is null
          and (p.about is not null or not exists(select from public.review_mail_choices m
            where m.fingerprint=fp and m.business_key=business and m.expires_at>now()
              and not m.receipt=any(c.receipts)))) then
      insert into public.privacy_requests(business_key,fingerprint,kind,subject,about,received_at,expires_at)
        values(business,fp,step,change->>'subject',(change->>'receipt')::uuid,instant,instant+interval '3 years');
    end if;
  end if;

  return jsonb_build_object(
    -- The name as reviewed, from the location the customer named where it still has one.
    -- A location that changed hands never lends its new name to the business before it.
    'business',(select l.name from public.business_reviews b
      join public.locations l on l.id=b.location_id
      where b.business_key=business and b.status='verified' and b.current_review
        and b.organization_id=any(orgs)
      order by coalesce(public.site_host(l.website)=place->>'website',false) desc,
        exists(select from public.review_mail_choices m
          join public.review_links r on r.token=m.invitation and r.location_id=l.id
          where m.receipt=(place->>'receipt')::uuid) desc,
        l.created_at,l.id limit 1),
    'stopped',exists(select from public.business_review_stops s
        where s.business_key=business and s.fingerprint=fp)
      or exists(select from public.opted_out_addresses s
        where s.organization_id=any(orgs) and s.fingerprint=fp),
    'requests',coalesce((select jsonb_agg(jsonb_build_object(
        'receipt',c.receipt,
        'consent_at',e.consent_at,
        'status',case
          when e.invitation is not null then
            coalesce('sample_' || coalesce(e.sample_result,e.sample_response),e.outcome)
          when c.cancelled_at is not null then 'cancel'
          when r.token is null then 'ended'
          else 'unverified' end,
        'cancellable',c.cancelled_at is null and r.token is not null and case
          when e.invitation is null then
            (instant at time zone r.zone)::date=r.transaction_day and r.verified_at is null
          else r.released_at is null and e.sample_at is null
            and instant<r.reserved_for+interval '15 minutes' end
      ) order by e.consent_at desc nulls last,c.receipt)
      from public.review_mail_choices c
      left join public.review_links r on r.token=c.invitation
      -- Another mailbox may have verified the same invitation. Its evidence is not this one's.
      left join public.review_consents e on e.invitation=r.token
        and r.cancellation_receipt=c.receipt
      where c.fingerprint=fp and c.business_key=business and c.expires_at>now()),'[]'),
    'filed',coalesce((select jsonb_agg(jsonb_build_object(
        'id',p.id,'kind',p.kind,'subject',p.subject,'received_at',p.received_at)
        order by p.received_at desc,p.id)
      from public.privacy_requests p
      where p.fingerprint=fp and p.business_key=business and p.expires_at>now()),'[]')
  );
end;
$$;

-- `privacy_center()` with the state of each request beside it. It resolves the business, limits
-- everything to the one mailbox and takes that mailbox's lock.
create function public.privacy_record(fp text, place jsonb, change jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  appealed uuid := case when change->>'step'='appeal' then (change->>'request')::uuid end;
  instant timestamptz := public.review_clock();
  record jsonb := public.privacy_center(fp,place,case when appealed is null then change end);
begin
  if record is null then return null; end if;
  -- An appeal is a new round, with thirty days to answer it. Nothing the first round found or did
  -- stands for the second.
  if record->'filed' @> jsonb_build_array(jsonb_build_object('id',appealed)) then
    update public.privacy_cases set round_at=instant,appealed_at=instant,complex=true,legal_due_on=null,
      ack_due_at=public.privacy_deadline(instant,2,true),
      due_at=public.privacy_due((select kind from public.privacy_requests where id=appealed),instant,true,null),
      acknowledged_at=null,jurisdiction=null,looked_at=null,carried_out_at=null,
      closed_at=null,outcome=null,reason=null,kept='{}'
      where request_id=appealed and appealed_at is null
        and instant<public.privacy_appeal_until(closed_at);
  end if;
  return record || jsonb_build_object('filed',coalesce((
    select jsonb_agg(f.item || jsonb_build_object('answer',public.privacy_answer((f.item->>'id')::uuid))
      order by f.position)
    from jsonb_array_elements(record->'filed') with ordinality as f(item,position)),'[]'));
end;
$$;
revoke execute on function public.privacy_record(text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.privacy_record(text,jsonb,jsonb) to service_role;

-- For the scheduled run, which says so in the log until each is dealt with. Counts alone.
create function public.privacy_attention() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'breaches',count(*) filter(where public.privacy_breach_open(c)),
    'unacknowledged',count(*) filter(where closed_at is null and acknowledged_at is null
      and ack_due_at<=public.review_clock()),
    'overdue',count(*) filter(where closed_at is null and due_at<=public.review_clock()))
  from public.privacy_cases c;
$$;
revoke execute on function public.privacy_attention() from public,anon,authenticated;
grant execute on function public.privacy_attention() to service_role;

-- Runs every quarter of an hour, as before. It also lets go of which records a closed case was
-- about, once no appeal can be made and no suspected breach is open.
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
  update public.privacy_cases c set receipts='{}',invitations='{}'
    where public.privacy_appeal_until(closed_at)<=public.review_clock()
      and (receipts<>'{}' or invitations<>'{}') and not public.privacy_breach_open(c);
  delete from public.business_holds where expires_at<=now();
  return public.drop_spent_contacts_only();
end;
$$;

-- Requests already filed when this runs. No deployment has taken any, so this is for a restored or
-- shared test database, where each one's clock starts at its filing.
select public.start_privacy_case(p) from public.privacy_requests p where p.kind<>'resubscribe';
