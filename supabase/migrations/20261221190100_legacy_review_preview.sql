-- Keep unversioned previews from the prior Worker separate during rollout.
-- They cannot complete the current setup or authorize the new invitation.
alter table public.merchant_setups
  add column legacy_previewed_at timestamptz,
  add column legacy_tested_at timestamptz;
update public.merchant_setups current_setup
  set legacy_previewed_at=old.previewed_at, legacy_tested_at=old.tested_at
  from public.merchant_setups old
  where old.review_id=current_setup.review_id and old.owner_id=current_setup.owner_id
    and old.version='2026-12-17/initial' and current_setup.version='2026-12-17';

alter function public.merchant_setup(uuid,jsonb) rename to merchant_email_setup;
create function public.merchant_setup(loc uuid, change jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  progress jsonb;
  setup public.merchant_setups;
begin
  if change is not null and change->>'step' not in ('preview','test') then
    return public.merchant_email_setup(loc,change);
  end if;
  -- The current function checks owner authority and the active review.
  progress := public.merchant_email_setup(loc,null);
  if progress is null then return null; end if;
  if progress->>'step'<>'preview' then
    if change is null then return progress; end if;
    return null;
  end if;
  select * into setup from public.merchant_setups
    where review_id=(progress->>'review_id')::uuid and owner_id=auth.uid()
      and version=progress->>'version' for update;
  if not found then return null; end if;
  if change is not null then
    if change->>'version' is distinct from setup.version
      or change->>'review_id' is distinct from setup.review_id::text
      or change ? 'wording' then return null; end if;
    if setup.legacy_previewed_at is null and change @> '{"step":"preview","approved":true}' then
      setup.legacy_previewed_at := now();
    elsif setup.legacy_previewed_at is not null and setup.legacy_tested_at is null
      and change @> '{"step":"test","code":"482615"}' then
      setup.legacy_tested_at := now();
    else return null; end if;
    update public.merchant_setups set legacy_previewed_at=setup.legacy_previewed_at,
      legacy_tested_at=setup.legacy_tested_at
      where review_id=setup.review_id and owner_id=setup.owner_id and version=setup.version;
  end if;
  return progress || jsonb_build_object('tested_at',setup.legacy_tested_at,'step',
    case when setup.legacy_tested_at is not null then 'pending'
      when setup.legacy_previewed_at is not null then 'test' else 'preview' end);
end;
$$;
revoke execute on function public.merchant_setup(uuid,jsonb) from public,anon,service_role;
grant execute on function public.merchant_setup(uuid,jsonb) to authenticated;
