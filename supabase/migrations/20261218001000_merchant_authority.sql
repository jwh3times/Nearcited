-- A legacy attestation for one unnamed owner cannot authorize additional owners.
-- Changes to the set of owners already retire the current business review.
alter function public.merchant_setup(uuid,jsonb) rename to merchant_setup_steps;
revoke execute on function public.merchant_setup_steps(uuid,jsonb) from public, anon, authenticated, service_role;

create function public.merchant_setup(loc uuid, change jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
  evidence jsonb;
begin
  select organization_id into org from public.locations where id=loc;
  if org is null or not public.has_org_role(org,array['owner']::public.member_role[])
    or public.is_operator() then return null; end if;
  if change is not null then
    perform 1 from public.locations where id=loc for update;
  end if;
  select r.evidence into evidence from public.business_reviews r
    where r.location_id=loc and r.current_review for share;
  if not found or (
    not (evidence @> '{"all_owners_confirmed":true}')
    and exists (select 1 from public.memberships where organization_id=org
      and role='owner' and user_id<>auth.uid())
  ) then return null; end if;
  return public.merchant_setup_steps(loc,change);
end;
$$;
revoke execute on function public.merchant_setup(uuid,jsonb) from public, anon, service_role;
grant execute on function public.merchant_setup(uuid,jsonb) to authenticated;
