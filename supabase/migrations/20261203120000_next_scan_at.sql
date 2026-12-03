-- The moment a location's next scheduled scan runs (issue #402), in place of the date
-- next_scan_on() gives. From daily_scan_time() on, today's run counts as past, so a location
-- that is due then reads tomorrow's run, the first that can take it. A moment also lets a screen
-- name the run's day in the viewer's own time zone.
--
-- next_scan_on() stays: the Worker deployed before this one selects it. It is dropped in a later
-- migration (issue #403), once no deployed Worker reads it.

-- The first daily run after `asked_at` at which the location is due: the run on a day takes a
-- location whose due time is before it, and a run at `asked_at` itself has already passed. So it
-- is the first run after whichever is later, `asked_at` or the due time. It assumes each run takes
-- every location due; when more are due than one run takes, the last slip a day unforeseen. Null
-- when location_due_at() is.
create function public.next_scan_after(l public.locations, asked_at timestamptz)
returns timestamptz
language sql stable set search_path = ''
as $$
  select (
    (((greatest(asked_at, d.due) at time zone 'utc') - public.daily_scan_time())::date + 1)
      + public.daily_scan_time()
  ) at time zone 'utc'
  from (select public.location_due_at(l) as due) d
  where d.due is not null;
$$;

-- The first daily run still to come at which the location is due. Read beside a location as
-- `next_scan_at`.
create function public.next_scan_at(l public.locations)
returns timestamptz
language sql stable set search_path = ''
as $$
  select public.next_scan_after(l, now());
$$;

revoke execute on function
  public.next_scan_after(public.locations, timestamptz),
  public.next_scan_at(public.locations)
from public, anon, authenticated;

grant execute on function
  public.next_scan_after(public.locations, timestamptz),
  public.next_scan_at(public.locations)
to authenticated, service_role;
