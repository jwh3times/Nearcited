### Added

- The sample verification email includes a signed link to cancel one pending request or stop requests from every location of the same business. Opening the link changes nothing. Live delivery remains disabled.
- Operators can rotate link signing keys independently of the address fingerprint key with `REVIEW_LINK_KEYS`.

### Changed

- **Breaking change.** Before upgrading, configure `REVIEW_STOP_KEY` and its matching database setting `app.review_stop_digest`. Opt-outs, hard bounces and complaints now wait for durable storage. If the write fails, the endpoint returns 503 so the caller can retry.

### Fixed

- A recorded stop prevents a delayed or retried simulated request from leaving the outbox. A stop for one verified business leaves other businesses in the same account unaffected.
