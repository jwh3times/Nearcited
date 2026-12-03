### Removed

- The database function `next_scan_on()`, the date of a location's next scheduled scan, which
  `next_scan_at()` replaced in 1.7.55. It was kept only so the Worker deployed before that
  release kept working, and nothing reads it now. Locations still carry `next_scan_at`.
