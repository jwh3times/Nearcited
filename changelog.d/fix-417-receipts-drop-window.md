### Fixed

- An API test of review requests failed for every branch from 2026-12-05. It pinned the test
  store's clock to 2026-11-04, while the receipts page counts dropped receipts over 30 days from
  the real date, so the day's drop fell out of the count. The test now sets the real clock to the
  store's, and checks the count's edge: a dropped receipt is still counted 30 days on, and not 31.
  Nothing the product does changed.
