### Fixed

- The operator page's Organizations table no longer says an organization was never scanned when it
  simply was not scanned in the last week, as a fortnightly plan between scans is not. With no scan
  that week, its last scan is the last one that succeeded, from its locations, and "Never" is left
  for an organization none of whose scans ever went through. The failures counted and "Needs
  attention" still look at the last week only (#457).
