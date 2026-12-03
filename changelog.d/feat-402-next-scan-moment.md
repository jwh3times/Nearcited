### Changed

- Each location the API returns carries `next_scan_at` in place of `next_scan_on`: the moment the
  daily scheduled run that will scan it next starts, rather than its day. From the run's time on
  (09:00 UTC), today's run counts as past, so a location due then reads tomorrow's run instead of
  today's, the first that can take it. A screen can now name the run's day in the viewer's own
  time zone. It is still empty for a location its plan has paused, one with no active prompt, and
  one whose organization is being closed; it still assumes each run takes every location due; and
  the account export still leaves it out. While the day's run is still scanning a location, and
  after a run that failed, the location reads tomorrow's run. Nothing shows it yet.
