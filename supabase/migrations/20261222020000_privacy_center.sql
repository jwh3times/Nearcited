-- ADR 0037. What a customer asked the privacy center for, and each opt-out they
-- deliberately lifted. The keyed fingerprint is all that is kept of the mailbox.
-- Independent of the account, like the consent evidence.
create table public.privacy_requests (
  id uuid primary key default gen_random_uuid(),
  business_key bytea not null,
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  kind text not null check (kind in ('access','correction','deletion','resubscribe')),
  subject text check (subject in ('visit','declarations','choice')),
  wording date check (wording=date '2026-12-22'),
  received_at timestamptz not null,
  expires_at timestamptz not null,
  check ((kind='correction') = (subject is not null)),
  check ((kind='resubscribe') = (wording is not null))
);
create index privacy_request_mailbox on public.privacy_requests(business_key,fingerprint);
create index privacy_request_expiry on public.privacy_requests(expires_at);
alter table public.privacy_requests enable row level security;
revoke all on public.privacy_requests from public,anon,authenticated,service_role;
create policy no_direct_access on public.privacy_requests for all using (false) with check (false);

-- The worker proves control of the mailbox first and passes only its fingerprint.
-- Everything read or changed is limited to that mailbox at the one business named.
-- Null means the business could not be identified. A mailbox with no history
-- there gets an empty record, never a hint about another business.
create function public.privacy_center(fp text, place jsonb, change jsonb default null)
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
    -- Submitting the form twice files one request.
    if not exists(select from public.privacy_requests p where p.business_key=business
        and p.fingerprint=fp and p.kind=step and p.subject is not distinct from change->>'subject'
        and p.received_at>instant-interval '1 day') then
      insert into public.privacy_requests(business_key,fingerprint,kind,subject,received_at,expires_at)
        values(business,fp,step,change->>'subject',instant,instant+interval '3 years');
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
revoke execute on function public.privacy_center(text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.privacy_center(text,jsonb,jsonb) to service_role;

-- Hold the mailbox before recording a stop. A resubscription committing between
-- "already stopped" and the acknowledgement would otherwise undo it.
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
      perform pg_advisory_xact_lock(hashtextextended(c.fingerprint,0));
      -- Only legacy links name an entire organization. A signed receipt
      -- follows its verified identity, even if a location changes hands.
      insert into public.business_review_stops values(c.business_key,c.fingerprint) on conflict do nothing;
      perform public.withdraw_review(c.fingerprint,c.organization_id,null,c.business_key);
    else raise exception 'invalid choice'; end if;
  end if;
end;
$$;

create or replace function public.opt_out_address(org uuid, fingerprint text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(opt_out_address.fingerprint,0));
  insert into public.opted_out_addresses (organization_id, fingerprint)
    select o.id, opt_out_address.fingerprint from public.organizations o where o.id = org
    on conflict on constraint opted_out_addresses_pkey do nothing;
end;
$$;

create or replace function public.marketing_choice(capability text, receipt_id uuid, submit boolean)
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
  -- A later resubscription lifted the local stop. Offer that stop again before
  -- reporting on the wider one, which it never changed.
  if task.requested_at is not null and not exists (select from public.business_review_stops
    where business_key=c.business_key and fingerprint=c.fingerprint) then
    if submit then raise exception 'local stop required'; end if;
    return 'unavailable';
  end if;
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

-- The term matches the consent evidence, proposed and pending counsel confirmation.
create or replace function public.drop_spent_contacts() returns integer
language plpgsql security definer set search_path='' as $$
begin
  update public.review_consents set sample_match=null
    where sample_match is not null and sample_at<=now()-interval '12 months';
  delete from public.review_mail_choices where expires_at<=now();
  delete from public.review_consents where expires_at<=now() and (hold_until is null or hold_until<=now());
  update public.review_links set verification_key=null,requested_at=null,consent_version=null
    where verification_key is not null and verified_at<=now()-interval '3 years';
  delete from public.privacy_requests where expires_at<=now();
  delete from public.business_holds where expires_at<=now();
  return public.drop_spent_contacts_only();
end;
$$;
