### Added

- The operator can suspend review requests at one location, at every location of an organization or
  for every business, with a fixed reason. Requests still waiting are cancelled for good, their
  places are given back and the customers' addresses are deleted. No new invitation can be made there
  while it lasts. Customers can still cancel, opt out, use the privacy center and open the review
  form. Live delivery remains disabled.
- An owner sees on their location's page why review requests are suspended and what to correct, and
  can appeal there. Appeals are due an answer in five business days. One that is turned down can be
  made again with new evidence.
- Only the operator lifts a suspension. Changing the plan, removing the location and adding it again,
  or opening a second account for the same verified business does not. After a suspension is lifted,
  only a new invitation can lead to a request.
- The account download includes the organization's suspensions and appeals, in
  `review-suspensions.csv`.

### Changed

- After a database backup is restored, `end_reviews_after_restore()` also suspends review requests
  for every business until the operator lifts it, because the backup may be older than a suspension.
- A review request that failed before a suspension can't be asked for again after it is lifted.
