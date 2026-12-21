### Added

- The Actions tab now shows whether a simulated review request reached the recipient’s
  mail server and whether it used a unit. An uncertain request cannot be sent again.

### Changed

- A simulated review request uses one unit in its scheduled month only when delivery
  is confirmed within 24 hours. A failed or unconfirmed request releases its reservation.
  Duplicate reports never count twice, and late confirmations update history only.
  Live delivery remains disabled.
