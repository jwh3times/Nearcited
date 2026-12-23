### Added

- In a simulation, an address typed for a review request now has a fixed time by which it is
  deleted. If the customer never enters the right code, it goes within 15 minutes of their last
  chance to. If they do, it goes when the request is accepted, cancelled or expires. The consent
  wording says so. Live delivery remains disabled.
- After a database backup is restored, `end_reviews_after_restore()` ends every review request not
  yet sent and deletes every customer address, so a restore cannot bring back consent a customer
  has withdrawn. The database's owner runs it before the service starts again.
- A documented case can keep the record that a customer lifted their own opt-out. It never keeps a
  readable address.

### Changed

- A customer contact from a copied receipt is deleted as soon as its review request is sent,
  declined or lapses. Sent ones used to stay for 30 days. The masked address also leaves the action
  history and the owner's download.
- Simulated review requests end, and their addresses are deleted, as soon as a location stops using
  review requests, its plan no longer includes them, its account starts closing, or its business
  review is denied, replaced or out of date.
- The Worker's sweep runs every 5 minutes to delete addresses on time. Its other work still runs
  every 15 minutes.
- A request whose customer opts out just as it is being sent now lapses as out of date. It used to
  count as failed, which kept the contact.

### Fixed

- A simulated request can no longer be made for a location that has turned review requests off.

### Security

- An error while sending a review request no longer puts the email provider's or the database's
  message, which can quote the customer's address, in the action history, the download or the log.
