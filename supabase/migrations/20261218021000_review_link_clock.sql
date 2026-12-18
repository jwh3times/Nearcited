-- A missing local clock prevents email, but cannot establish that midnight passed.
create or replace function public.open_review_link(link_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('form',r.form,'expired',
    coalesce((now() at time zone r.zone)::date > r.transaction_day, false))
  from public.review_links r
    join public.listings s on s.location_id=r.location_id and s.site='google.com' and s.url=r.form
    join public.locations l on l.id=r.location_id
    join public.organizations o on o.id=l.organization_id and o.closing_at is null
  where r.token=link_token;
$$;
