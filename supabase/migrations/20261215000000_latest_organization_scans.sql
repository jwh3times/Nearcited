-- One indexed lookup per location keeps the operator's history independent of the
-- attention window without reading every scan. Ties go to the greater scan id.
create function public.latest_organization_scans()
returns table (organization_id uuid, status public.scan_status, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select distinct on (l.organization_id) l.organization_id, latest.status, latest.created_at
  from public.locations l
  cross join lateral (
    select s.id, s.status, s.created_at
    from public.scans s
    where s.location_id = l.id
    order by s.created_at desc, s.id desc
    limit 1
  ) latest
  where (select public.is_operator())
  order by l.organization_id, latest.created_at desc, latest.id desc
$$;

revoke all on function public.latest_organization_scans() from public, anon, authenticated;
grant execute on function public.latest_organization_scans() to authenticated;
