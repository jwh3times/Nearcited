-- What a customer reads took a new edition: the consent page, the email with their code and the
-- review email, which an owner approves together in the previews. It says what the business
-- decides, how far each way out reaches and what is kept, which the edition before did not.

-- The edition an owner's approval has to be of. A later one replaces this function and repeats
-- the two statements under it. `CUSTOMER_WORDING_VERSION` is the same day.
create function public.customer_wording() returns text
language sql immutable set search_path='' as $$ select '2026-12-26' $$;
revoke execute on function public.customer_wording() from public,anon,authenticated,service_role;

-- An approval of the earlier edition stays on record under an archived version. Setup goes back to
-- the previews, with the agreement accepted when it was.
update public.merchant_setups set version='2026-12-17/2026-12-21'
  where version='2026-12-17' and previewed_at is not null;
insert into public.merchant_setups(review_id,owner_id,version,confirmed_at,destination_at,accepted_at)
  select review_id,owner_id,'2026-12-17',confirmed_at,destination_at,accepted_at
  from public.merchant_setups where version='2026-12-17/2026-12-21';

-- As before, with the edition read from one place. A page open since before the change sends the
-- earlier edition and is refused, as an outdated acceptance of the terms is.
create or replace function public.merchant_setup_steps(loc uuid, change jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  progress jsonb;
  edition constant text := public.customer_wording();
begin
  if change->>'step'='preview' and change->>'wording' is distinct from edition then
    return null;
  end if;
  progress := public.merchant_setup_progress(loc,change);
  if change->>'step'='preview' and progress->>'step'='test' then
    update public.merchant_setups set email_wording=edition
      where review_id=(progress->>'review_id')::uuid and owner_id=auth.uid()
        and version=progress->>'version';
  end if;
  return progress;
end;
$$;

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
    where r.action_id=action and s.email_wording=public.customer_wording() and s.tested_at is not null
    limit 1;
  if message is null then raise exception 'No approved sample message'; end if;
  return message;
end;
$$;

-- The running Worker still records the edition before.
alter table public.review_consents drop constraint review_consents_consent_version_check;
alter table public.review_consents add constraint review_consents_consent_version_check
  check (consent_version in (date '2026-12-18',date '2026-12-22',date '2026-12-26'));
