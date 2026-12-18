-- Finishing a second setup must not move the start of an existing approval.
create or replace function public.merchant_renewal(loc uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  org uuid;
  renewal jsonb;
begin
  select organization_id into org from public.locations where id=loc;
  if not found then return null; end if;
  if current_setting('role')='service_role' then
    -- Use the earliest still-current approval. All owners share the same review,
    -- but each owner accepts the agreement and completes the test independently.
    select decision into renewal from (
      select public.merchant_renewal_at(loc,user_id,now()) as decision
      from public.memberships where organization_id=org and role='owner'
    ) choices
    order by (decision->>'state'='current') desc, (decision->>'tested_at')::timestamptz asc nulls last
    limit 1;
    return renewal;
  end if;
  if auth.uid() is null or public.is_operator() or not public.has_org_role(org,array['owner']::public.member_role[])
    then return null; end if;
  renewal := public.merchant_renewal_at(loc,auth.uid(),now());
  -- Keep the owner's reminder visible across the transition from renewal to setup.
  if renewal->>'state'='setup' then
    return renewal || '{"notice":true}'::jsonb;
  end if;
  return renewal;
end;
$$;
