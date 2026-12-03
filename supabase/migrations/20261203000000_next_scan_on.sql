-- The date a location's next scheduled scan runs (issue #382), worked out by the rule the schedule
-- picks locations with, so the date shown and the scan that runs can't disagree.

-- When the Worker's daily scheduled run starts, in UTC. The Worker's cron (`0 9 * * *` in
-- apps/api/wrangler.jsonc) says the same, and a test fails when the two differ.
create function public.daily_scan_time()
returns time
language sql immutable set search_path = ''
as $$
  select time '09:00';
$$;

-- When a location falls due for a scheduled scan: once its last scan is the organization's scan
-- interval less 4 hours old, or at once (-infinity) when it has never been scanned. Null when no
-- scheduled run would scan it: paused by its plan, no active prompt, or its organization closing.
create function public.location_due_at(l public.locations)
returns timestamptz
language sql stable set search_path = ''
as $$
  select case
    when l.last_scanned_at is null then '-infinity'::timestamptz
    else l.last_scanned_at + make_interval(days => o.scan_every_days) - interval '4 hours'
  end
  from public.organizations o
  where o.id = l.organization_id
    and not l.paused_by_plan
    and o.closing_at is null
    and exists (
      select 1 from public.tracked_queries q where q.location_id = l.id and q.is_active
    );
$$;

-- The date of the first daily run, today or later, at which the location is due: the run on a day
-- takes a location whose due time is before it. Never a day in the past. It assumes each run takes
-- every location due; when more are due than one run takes, the last slip a day unforeseen.
-- Read beside a location as `next_scan_on`.
create function public.next_scan_on(l public.locations)
returns date
language sql stable set search_path = ''
as $$
  select case
    when not isfinite(d.due) then (now() at time zone 'utc')::date
    else greatest(
      (now() at time zone 'utc')::date,
      ((d.due at time zone 'utc') - public.daily_scan_time())::date + 1
    )
  end
  from (select public.location_due_at(l) as due) d
  where d.due is not null;
$$;

-- The same set as before: the due rule is now location_due_at()'s.
create or replace function public.locations_due_for_scan(max_rows integer default 100)
returns setof uuid
language sql stable set search_path = ''
as $$
  select l.id
  from public.locations l
  where public.location_due_at(l) < now()
    and not exists (
      select 1 from public.scans s
      where s.location_id = l.id
        and s.status in ('queued', 'running')
        and s.created_at > now() - interval '6 hours'
    )
  order by l.last_scanned_at asc nulls first
  limit max_rows;
$$;

revoke execute on function
  public.daily_scan_time(),
  public.location_due_at(public.locations),
  public.next_scan_on(public.locations)
from public, anon, authenticated;

grant execute on function
  public.daily_scan_time(),
  public.location_due_at(public.locations),
  public.next_scan_on(public.locations)
to authenticated, service_role;
