-- Keep earlier receipts intact under an archived edition. Resume at preview
-- without renewing the agreement's original acceptance date.
alter table public.merchant_setups add column email_wording text;
update public.merchant_setups set version='2026-12-17/initial'
  where version='2026-12-17' and previewed_at is not null;
insert into public.merchant_setups(review_id,owner_id,version,confirmed_at,destination_at,accepted_at)
  select review_id,owner_id,'2026-12-17',confirmed_at,destination_at,accepted_at
  from public.merchant_setups where version='2026-12-17/initial';

alter function public.merchant_setup_steps(uuid,jsonb) rename to merchant_setup_progress;
create function public.merchant_setup_steps(loc uuid, change jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  progress jsonb;
  edition constant text := '2026-12-21';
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
revoke execute on function public.merchant_setup_steps(uuid,jsonb) from public,anon,authenticated,service_role;

-- Read the verified variables in the same transaction as the final eligibility
-- checks. No recipient address, provider credentials or live transport.
create function public.sample_review_message(action uuid, simulation jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  message jsonb;
begin
  if not public.sample_review_handoff(action,simulation) then return null; end if;
  select jsonb_build_object('business',l.name,'form',r.form,'receipt',r.cancellation_receipt,
    'reply_email',b.evidence->>'reply_email','postal_address',b.evidence->>'postal_address',
    'wording',s.email_wording) into message
    from public.review_links r join public.locations l on l.id=r.location_id
    join public.business_reviews b on b.id=r.review_id
    join public.merchant_setups s on s.review_id=b.id
    where r.action_id=action and s.email_wording='2026-12-21' and s.tested_at is not null
    limit 1;
  if message is null then raise exception 'No approved sample message'; end if;
  return message;
end;
$$;
revoke execute on function public.sample_review_message(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.sample_review_message(uuid,jsonb) to service_role;
