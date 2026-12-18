-- Read dated decisions in place. Renewal never overwrites an acceptance or clears a hold.
-- Only the database may supply the actor and clock. A null actor checks the location for
-- the worker, using a completed setup by a current owner.
create function public.merchant_renewal_at(loc uuid, actor uuid, instant timestamptz)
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
  ) then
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
revoke execute on function public.merchant_renewal_at(uuid,uuid,timestamptz)
  from public, anon, authenticated, service_role;

create function public.merchant_renewal(loc uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if current_setting('role')='service_role' then
    return public.merchant_renewal_at(loc,null,now());
  end if;
  if auth.uid() is null or public.is_operator() or not exists (
    select 1 from public.locations where id=loc
      and public.has_org_role(organization_id,array['owner']::public.member_role[])
  ) then return null; end if;
  return public.merchant_renewal_at(loc,auth.uid(),now());
end;
$$;
revoke execute on function public.merchant_renewal(uuid) from public, anon;
grant execute on function public.merchant_renewal(uuid) to authenticated, service_role;

-- Keep the existing setup contract. The annual review renews all verified facts and
-- starts a fresh agreement. A version change starts setup under the new edition.
create or replace function public.merchant_setup(loc uuid, change jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  state text;
  progress jsonb;
begin
  if auth.uid() is null or public.is_operator() or not exists (
    select 1 from public.locations where id=loc
      and public.has_org_role(organization_id,array['owner']::public.member_role[])
  ) then return null; end if;
  if change is not null then
    perform 1 from public.locations where id=loc for update;
  end if;
  perform 1 from public.business_reviews where location_id=loc and current_review for share;
  if not found then return null; end if;
  state := public.merchant_renewal_at(loc,auth.uid(),now())->>'state';
  if state is null or state in ('review','restricted','unstarted') then return null; end if;
  if state='expired' and change is not null then return null; end if;
  progress := public.merchant_setup_steps(loc,change);
  if state='expired' and progress is not null then
    return progress || '{"step":"renew"}'::jsonb;
  end if;
  return progress;
end;
$$;
