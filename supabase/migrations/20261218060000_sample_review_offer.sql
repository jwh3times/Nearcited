-- Preserve the direct-only result for ordinary links. Only a test organization
-- can provide context for a simulation. No write or delivery permission here.
create or replace function public.open_review_link(link_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('form',r.form,'expired',
    coalesce((now() at time zone r.zone)::date > r.transaction_day, false))
  || case when o.is_test and not l.paused_by_plan and l.country_code='US' and l.region='NC'
    and r.zone=l.time_zone and r.transaction_day=(now() at time zone r.zone)::date
    and exists (select 1 from public.business_reviews b
      where b.location_id=l.id and b.id=r.review_id and b.current_review)
    and exists (select 1 from public.memberships m where m.organization_id=o.id and m.role='owner'
      and public.merchant_renewal_at(l.id,m.user_id,now())->>'state'='current')
    then jsonb_build_object('sample_offer',jsonb_build_object(
      'business',l.name,'location_id',l.id,'zone',r.zone,'transaction_day',r.transaction_day))
    else '{}'::jsonb end
  from public.review_links r
    join public.listings s on s.location_id=r.location_id and s.site='google.com' and s.url=r.form
    join public.locations l on l.id=r.location_id
    join public.organizations o on o.id=l.organization_id and o.closing_at is null
  where r.token=link_token;
$$;
