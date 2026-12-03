### Added

- Each location the API returns carries `next_scan_on`: the day, in UTC, of the daily scheduled
  run that will scan it next, worked out by the same rule the schedule picks locations with. It is
  empty for a location its plan has paused, one with no active prompt, and one whose organization
  is being closed. The date assumes each run takes every location due, so when more are due than
  one run takes, the last of them slip a day. Nothing shows it yet; the account export leaves it
  out, since it is worked out when a location is read.
