### Added

- Owners can review monthly charges, tax treatment, renewal, proration, refunds and the
  estimated first cancellation date before checkout. The confirmation email links to the
  accepted terms.
- Account settings shows when a cancelled plan ends, any renewal before that date and what
  happens to locations, prompts, connections, hosted pages and review contacts.

### Changed

- Checkout API clients must now send `confirmation.terms_version` and
  `confirmation.monthly_cents` with the order. Missing confirmation, an outdated price or
  a missing current owner acceptance returns `409 checkout_changed`. Review the order again
  before retrying.

### Fixed

- A scheduled cancellation prevents plan changes from replacing it. Price corrections keep
  the cancellation date, and subscribers no longer receive price notices for renewals that
  will never occur.
