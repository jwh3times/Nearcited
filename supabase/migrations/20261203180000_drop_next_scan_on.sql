-- Drops next_scan_on() (issue #403), the date of a location's next scheduled scan, which
-- next_scan_at() replaced (issue #402). This is the second of the two merges: #402 moved the
-- Worker onto next_scan_at and kept this function for the Worker deployed before it. That Worker
-- is gone, and nothing selects it now. daily_scan_time(), location_due_at(), next_scan_after(),
-- next_scan_at() and locations_due_for_scan() stay as they are.
drop function public.next_scan_on(public.locations);
