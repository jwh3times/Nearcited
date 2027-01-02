# Changelog

Every merge to `main` is a release: it is tagged `v<major>.<minor>.<build>`, and its section below
names the version it minted. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html), with the patch number
counting builds on a release line.

No branch edits this file. Each writes its entries to its own fragment in `changelog.d/`, and after
the merge `.github/workflows/version.yml` stamps them into the merge's dated section and tags the
merge ([ADR 0034](docs/adr/0034-a-merges-changelog-section-is-written-when-it-is-tagged.md)). A
merge that added no fragment gets one entry from its pull request's title.

## [Unreleased]

No unreleased changes.

## [4.11.14] - 2027-01-02

### Changed

- The README describes `/deliver`, the installed skill that takes a list of ready tickets through to
  merged pull requests, and says that it is not turned on in this repository and what turning it on
  takes.

## [4.11.13] - 2027-01-01

### Changed

- `docs/agents/merging.md` says how to find tests that a later date will break, and lists one more
  test that can time out when the computer is busy. The command for claiming an issue in
  `docs/agents/issue-tracker.md` now works in PowerShell too.

## [4.11.12] - 2027-01-01

### Fixed

- The customer wording and privacy case tests give the same result on any date. They would have
  started failing on December 18, 2027 and December 18, 2029, as the records they use expired, and
  blocked every merge. The product itself works correctly (#569).

## [4.11.11] - 2027-01-01

### Changed

- The README's list of shared agent skills includes `/memory-audit`, which compares agents' memories
  of the project with its documents.

## [4.11.10] - 2027-01-01

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#563)

## [4.11.9] - 2027-01-01

### Changed

- `docs/agents/merging.md` says how to recognise database tests that fail on every open pull request
  because the date has moved, and records a third pull request on which Dependabot answered no
  rebase command.

## [4.11.8] - 2027-01-01

### Changed

- Bump the `minor-and-patch` group across 1 directory with 3 updates (#567)

## [4.11.7] - 2027-01-01

### Fixed

- The review incident tests give the same result on any date. Eight of them had failed since January 1, 2027, when the first quarter due a review ended, and that blocked every merge. The product itself was working correctly (#568).

## [4.11.6] - 2026-12-29

### Changed

- Bump `@fontsource-variable/inter` from `5.3.2` to `6.0.0` (#558)

## [4.11.5] - 2026-12-29

### Changed

- Bump `@fontsource-variable/manrope` from `5.3.2` to `6.0.0` (#557)

## [4.11.4] - 2026-12-29

### Changed

- Bump the `minor-and-patch` group across 1 directory with 2 updates (#556)

## [4.11.3] - 2026-12-29

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#555)

## [4.11.2] - 2026-12-29

### Changed

- The API Worker now uses Cloudflare’s `cf` CLI and Vite for local development, builds and deployment. Use `/cdn-cgi/local/scheduled` to test a schedule locally.
- Both Workers and the setup scripts read public deployment settings from `apps/api/deployment.json`. The build checks the packaged assets, bindings, schedules and queue settings before deployment.

## [4.11.1] - 2026-12-29

### Changed

- The hosted Pages Worker now builds and runs with Cloudflare’s `cf` CLI and Vite. Its routes stay in the dashboard. CI checks the built configuration and performs a dry run before deployment.
- The repository guard now blocks production Worker deployments and secret changes through `cf`.

## [4.11.0] - 2026-12-29

### Added

- Point at a scan, tap it or use the arrow keys to read its date, visibility score and any change of model. The chart keeps the table available and puts the score labels beside their grid lines.

### Changed

- Settings now groups inactive prompts and Google keywords under one heading. It marks keywords and explains when a larger plan can bring an item back. The Overview restore button names both kinds.

## [4.10.6] - 2026-12-29

### Changed

- Clarified which records an organization export excludes, when customer addresses are deleted, and which records stay on hold during a suspected breach. The guides now explain what owners see when review requests are suspended.
- Updated local setup, agent checks, rollback and dependency review instructions.

## [4.10.5] - 2026-12-29

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#554)

## [4.10.4] - 2026-12-28

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#553)

## [4.10.3] - 2026-12-28

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#551)

## [4.10.2] - 2026-12-28

### Changed

- Bump the `minor-and-patch` group with 9 updates (#550)

## [4.10.1] - 2026-12-27

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#545)

## [4.10.0] - 2026-12-27

### Added

- In a simulation, review requests stop by themselves when a safeguard fails. An email nobody agreed
  to, a duplicate, an email after a customer said stop, or a stop that wasn't carried out suspends
  every business and cancels what was waiting. So does a wrong recipient or a suspected breach, once
  the operator reports it.
- Smaller problems pause requests where they happened, or everywhere when the problem is shared:
  addresses kept too long, failing deliveries, too many bounces or spam reports, a business that no
  longer qualifies, delivery reports that can't be recorded, or sensitive information the operator
  reports. A pause cancels nothing, though a waiting request still expires if its time passes.
- The operator is emailed about each failure within about five minutes, after requests have stopped,
  and once a day about what is still open or worth a look. No email names a business or a customer.
- The operator page shows how review requests are doing: thirty days of counts, bounce and spam
  report rates, overdue deletions, privacy deadlines, open incidents and a quarterly review. Each
  incident lists the steps still to take, and closes only once the problem can no longer be found.
- An owner is told when review requests are paused, when access has ended, and when invitations or
  complaints are unusually high.

### Changed

- A location can make at most 60 review invitations an hour and 200 a day.
- A business suspended again for breaking the review request rules, after an earlier suspension was
  confirmed, loses access for good. Only finding that the last suspension was a mistake lifts it.
- A suspension made by a failed safeguard can't be lifted until its incident is closed.

### Fixed

- Notices at the top of a location's page keep to the width of the rest of the page.

## [4.9.0] - 2026-12-27

### Added

- The operator can read the next privacy policy and merchant agreement on a drafts page, linked from
  the operator page. Neither is approved or in effect, and the published policy and the agreement
  owners accept keep their words.
- A new version of the privacy policy is shown to readers only once the day a lawyer's approval was
  recorded and a later day it takes effect are both set. Between the two, the current policy links
  to the new one and says when it takes effect.
- Each published version of the privacy policy can be read at an address with its date.

### Changed

- In a simulation, the page where a customer asks for a review email says more: that the business
  decides whether the email is sent, how far each way to stop reaches, and what is kept and for how
  long. The email with the code links to the privacy policy.
- An owner's preview of the consent page and the emails now uses the same words customers see. Owners
  who approved the earlier preview are asked to approve this one, and don't have to accept the
  merchant agreement again. Live delivery remains disabled.

### Fixed

- The preview owners approve no longer says a customer's address is deleted within 24 hours. It gives
  the times the address is really deleted, as the consent page does.

## [4.8.1] - 2026-12-25

### Changed

- Bump the `minor-and-patch` group across 1 directory with 7 updates (#542)

## [4.8.0] - 2026-12-24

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

## [4.7.0] - 2026-12-23

### Added

- In a simulation, a customer who asks to see, correct or delete what is held about them now gets an
  answer. They verify their address again and read it on the same page: when it will be acknowledged
  and finished, what was done, what is kept and why, and how to appeal once within 60 days. Nothing is
  emailed, and no address is kept to reply to. Live delivery remains disabled.
- The operator works each privacy request from the operator page, with the deadline shown and late
  ones marked: two business days to acknowledge, then seven days for a deletion, fourteen for access
  or a correction and thirty for a complex request or an appeal, or an earlier legal deadline. The
  page shows how much is held and never whose it is. A request closes only when a second lookup
  agrees with the answer, and each step is recorded.
- An owner sees a notice on their locations' pages when a privacy request can't be answered without
  them. It names no customer.
- A suspected breach goes to the top of the operator's list and is logged at once. The scheduled run
  warns in the log about suspected breaches and late requests until each is dealt with.

### Changed

- A customer can say which review request a correction is about. The record keeps what it first said,
  with the correction beside it.
- Asking for the same thing twice in a day still files it once, but not when the first is already
  answered or the customer has asked for another review email since.

## [4.6.2] - 2026-12-23

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#536)

## [4.6.1] - 2026-12-23

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#535)

## [4.6.0] - 2026-12-22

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

## [4.5.1] - 2026-12-22

### Changed

- The local testing notes list everything the store integration setup loads, warn that its fixed
  clock gives rows the same time, and give the command that tests one package at a time.

## [4.5.0] - 2026-12-22

### Added

- In a simulation, customers can manage their privacy choices for one business without an
  account. A code sent to their mailbox comes before anything is shown. They can cancel a
  request, stop review requests, or ask to see, correct or delete what is held about them.
- Customers who opted out can resubscribe to one business on a separate, confirmed form.
  Resubscribing sends nothing and brings back no earlier request. The twelve-month limit and
  any stop after a failed delivery or a spam report stay in place.
- The opt-out page links to these choices. The links in emails still work without a code.
  Live delivery remains disabled. Outside a simulation the page collects nothing and names
  the privacy contact.

### Changed

- An opt-out now holds when a customer resubscribes at the same moment, unless the
  resubscription is recorded after it.

## [4.4.1] - 2026-12-22

### Changed

- Bump the `minor-and-patch` group across 1 directory with 3 updates (#528)

## [4.4.0] - 2026-12-22

### Added

- In a simulation, customers can ask a business with a verified process to stop all
  marketing emails. Review requests stop immediately across its locations. The page
  shows the wider request as pending until the business confirms completion.
- If the business reports a failure or misses its deadline, pending review invitations
  are cancelled. Sending again requires fresh verification and new customer consent.

### Changed

- Customers can still stop just review emails while a wider request is in progress.

## [4.3.0] - 2026-12-21

### Added

- The Actions tab now shows whether a simulated review request reached the recipient’s
  mail server and whether it used a unit. An uncertain request cannot be sent again.

### Changed

- A simulated review request uses one unit in its scheduled month only when delivery
  is confirmed within 24 hours. A failed or unconfirmed request releases its reservation.
  Duplicate reports never count twice, and late confirmations update history only.
  Live delivery remains disabled.

## [4.2.0] - 2026-12-21

### Added

- The Website tab compares how often recent results named the business before and since
  review requests started. It shows those counts separately from customers’ answers to
  “How did you find us?” A change in mentions does not establish what caused it.

### Changed

- Owners now preview the same Google review invitation used in the simulated inbox.
  Owners who approved the earlier wording must review the new message and repeat the
  sample test. Their original agreement date stays the same. Live delivery remains disabled.

## [4.1.2] - 2026-12-21

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#525)

## [4.1.1] - 2026-12-21

### Changed

- Bump the `minor-and-patch` group across 1 directory with 11 updates (#524)

## [4.1.0] - 2026-12-21

### Added

- The review request simulation now checks approval, consent and delivery safeguards again between 10:00 and 10:15 a.m. local time the morning after a transaction. Unsent requests expire instead of rolling over to another day. Live email delivery remains disabled.

## [4.0.1] - 2026-12-21

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#520)

## [4.0.0] - 2026-12-20

### Added

- The sample verification email includes a signed link to cancel one pending request or stop requests from every location of the same business. Opening the link changes nothing. Live delivery remains disabled.
- Operators can rotate link signing keys independently of the address fingerprint key with `REVIEW_LINK_KEYS`.

### Changed

- **Breaking change.** Before upgrading, configure `REVIEW_STOP_KEY` and its matching digest in `review_stop_config`. Opt-outs, hard bounces and complaints now wait for durable storage. If the write fails, the endpoint returns 503 so the caller can retry.

### Fixed

- A recorded stop prevents a delayed or retried simulated request from leaving the outbox. A stop for one verified business leaves other businesses in the same account unaffected.

## [3.2.0] - 2026-12-18

### Added

- In simulations, members can approve all eligible review requests at a location
  together before 10 a.m. local time the next morning. The Actions tab shows
  remaining places and records why a request was excluded. Cancellations and
  exclusions free a place. Customer consent is still required, and no email is sent.

## [3.1.2] - 2026-12-18

### Changed

- Bump the `minor-and-patch` group across 1 directory with 6 updates (#515)

## [3.1.1] - 2026-12-18

### Added

- In simulations, the Worker can check what a customer agreed to and whether they
  cancelled a review request without storing a readable email address. The record
  stays out of account views and exports. It expires after three years unless a
  documented hold applies. Live email delivery remains disabled.

## [3.1.0] - 2026-12-18

### Added

- Members of test organizations can see how many simulated review emails still fit
  tomorrow’s schedule. Owners see a notice when no places remain. Verification reserves
  a place in the delivery month without charging usage. Customers can still review
  directly on Google when the pool is full. Live email delivery remains disabled.

## [3.0.1] - 2026-12-18

### Added

- Tests can now simulate a customer requesting a Google review link for 10 a.m. the
  next day, verifying a sample address and cancelling after midnight. Public invitations
  still offer a direct link to Google without collecting an address or sending email.

## [3.0.0] - 2026-12-18

### Added

- Staff can create a link or QR code for a completed transaction without entering
  customer details. Customers can leave an optional review directly on Google,
  even after local midnight. Email remains unavailable.

### Changed

- To copy a Google review request or print a new QR code, replace a saved Maps or
  redirect URL with a direct review form from your Google Business Profile. Codes
  already printed still open their original addresses.

## [2.3.0] - 2026-12-17

### Added

- Location tabs remind owners to finish automated review setup and give 30 days’ notice
  before annual verification or agreement renewal. Settings shows what remains to do.

### Changed

- Simulated review requests check eligibility before proposal and again before dispatch.
  Expired or changed approvals pause work. Renewal preserves opt-outs and separate
  restrictions. Automated delivery stays disabled.

## [2.2.0] - 2026-12-17

### Added

- Verified owners can resume automated review setup in Settings. They can check the reply
  mailbox and postal address, confirm the Google review link, accept a versioned agreement
  and preview the consent page and both emails. The synthetic test sends nothing and leaves
  activation pending.
- Setup requires verified authority for every current owner. A fresh business decision or
  a change to the location’s time zone requires renewed approval.

## [2.1.0] - 2026-12-17

### Added

- Members can see the business verification status in each location's Settings. Only the
  operator can review identity evidence and record a decision. Verification leaves automated
  review requests disabled. Permitted direct review links remain available.
- Changes to ownership, business details, listings or the reply mailbox require a fresh review.
  A conflicting claim to the same business pauses approval. Opening another account cannot
  bypass a recorded restriction or reveal the previous account's evidence.

## [2.0.0] - 2026-12-17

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

## [1.8.0] - 2026-12-17

### Added

- Owners can see which terms they accepted and when in Account settings, and open each dated
  version. Accepting again keeps the original receipt.

### Changed

- Owners now review and accept the terms before their first scan and after material changes.
  They can still cancel, export records or close the account without accepting.
- The terms explain who can approve work, what standing permission covers, when owners are
  notified and what happens if publishing fails, a connection ends or an account closes.

## [1.7.123] - 2026-12-17

### Fixed

- The privacy policy now explains who handles customer information, what happens to forwarded
  receipts and which records can remain after closure. The previous policy is linked by date.
- Account settings, the export and closing notices now explain what the download excludes and
  distinguish deletion from the active database from expiry of backups.

## [1.7.122] - 2026-12-17

### Changed

- Bump the `minor-and-patch` group with 3 updates (#502)

## [1.7.121] - 2026-12-17

### Security

- Nearcited rejects forwarded receipts and keeps automated review requests disabled for real
  customers, including previously approved requests and retries. Businesses can still share
  direct review links and printed codes. Existing unsubscribe links and complaint handling
  continue to work.

## [1.7.120] - 2026-12-16

### Changed

- Bump the `minor-and-patch` group with 3 updates (#501)

## [1.7.119] - 2026-12-16

### Changed

- CI browser tests and deployment smoke tests now cache headless Chromium and install system
  packages only if Chromium fails to render a blank page. This avoids waiting on the Ubuntu
  package mirror when the runner already has the libraries Chromium needs.

## [1.7.118] - 2026-12-16

### Fixed

- The Windows integration guide now explains that `packages/db/test/supabase-shim.sql` creates
  the roles PostgREST needs before the migrations run.

## [1.7.117] - 2026-12-16

### Fixed

- The README now explains how to run `scripts/integration-db.sh` before starting PostgREST so
  the database roles it needs exist on the first run.

## [1.7.116] - 2026-12-16

### Fixed

- The integration database setup instructions in `scripts/integration-db.sh` now correctly
  describe the three test users the script creates.

## [1.7.115] - 2026-12-15

### Fixed

- When review requests need a listing, a member can add a Google review link, BBB profile or
  Trustpilot page in Settings even if the location has no review task for that site.
- The operator's Organizations table shows the latest scan even when it failed more than a week
  ago. An older success no longer hides the failure.
- On wide screens the sample data notice lines up with the logo in the app bar.

## [1.7.114] - 2026-12-15

### Changed

- Bump the `minor-and-patch` group with 2 updates (#491)

## [1.7.113] - 2026-12-15

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#492)

## [1.7.112] - 2026-12-15

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#490)

## [1.7.111] - 2026-12-14

### Changed

- Bump the `minor-and-patch` group with 11 updates (#489)

## [1.7.110] - 2026-12-13

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#487)

## [1.7.109] - 2026-12-13

### Security

- The release GitHub App's private key, `RELEASE_APP_PRIVATE_KEY`, moves from a repository secret,
  which a workflow on any branch could read, to an environment secret of `release`, whose
  deployment-branch policy admits only `main`. The Version workflow's job declares
  `environment: release` to read it; the workflow's header and README "Repository automation" say
  where the key lives and why.

## [1.7.108] - 2026-12-13

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#486)

## [1.7.107] - 2026-12-11

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#485)

## [1.7.106] - 2026-12-11

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#475)

## [1.7.105] - 2026-12-11

### Changed

- Bump `hono` from `4.13.23` to `5.0.0` (#484)

## [1.7.104] - 2026-12-11

### Changed

- Bump the `minor-and-patch` group with 5 updates (#483)

## [1.7.103] - 2026-12-11

### Changed

- Bump the `minor-and-patch` group across 1 directory with 5 updates (#481)

## [1.7.102] - 2026-12-10

### Changed

- `docs/agents/merging.md` no longer tells every Dependabot pull request to catch up with
  `@dependabot rebase`. That still holds for one carrying only Dependabot's commits. One carrying
  someone else's commit, a fix pushed to its branch or a merge of `main`, catches up with
  `gh pr update-branch <n>`: Dependabot no longer rebases it, and `@dependabot recreate` would
  overwrite the fix. If such a pull request conflicts or goes red, the maintainer posts
  `@dependabot recreate` and the fix is pushed again, as the `land` and `dependabot` skills already
  say (#348).

## [1.7.101] - 2026-12-09

### Fixed

- A form field with a hint under it keeps the same space below it as one without, so the next
  field's label no longer sits right under the hint and reads as part of it: in a location's
  Settings, "Time zone" and "What we do" under the country code's and the time zone's hints, and
  the same in every other form with a hint. The Business details form now has two columns at most,
  where it had room for three at some widths (#458).

## [1.7.100] - 2026-12-09

### Fixed

- The operator page's Organizations table no longer says an organization was never scanned when it
  simply was not scanned in the last week, as a fortnightly plan between scans is not. With no scan
  that week, its last scan is the last one that succeeded, from its locations, and "Never" is left
  for an organization none of whose scans ever went through. The failures counted and "Needs
  attention" still look at the last week only (#457).

## [1.7.99] - 2026-12-09

### Fixed

- A shareable audit that asks each prompt once now says it asked "once each", not "1 times each",
  and introduces its quoted answers as "What each assistant answered to each question." instead of
  "One answer of the 1". An audit asks only the assistants, so its "See who is recommended instead"
  step no longer says Google's results are among them; a location's says so only when Google was
  checked in the scans it counts (#460).

## [1.7.98] - 2026-12-08

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#468)

## [1.7.97] - 2026-12-08

### Fixed

- A location with no prompt or keyword active, which is never scanned, no longer says it is
  scanned daily. Its header says "Not being scanned: no prompt or keyword is active" in place of
  how often, and its Overview opens by saying scanning has stopped, the date its figures are from,
  and how to start again: add a prompt, or restore a retired one from Settings. The Locations list
  says "nothing to scan" beside its last scan's date, as it says "paused by your plan" (#456).

## [1.7.96] - 2026-12-08

### Fixed

- A retired prompt no longer asks for a page. Its page task left "Pages that answer your prompts"
  on the Website tab only once a scan cleared it, and a location with nothing to scan kept it, with
  "Write a draft" taking from the month's drafts and, once the copy was written, a proposal to
  publish it on WordPress or the answer subdomain. The task now goes as the prompt is retired and
  comes back when it is restored. A page already marked published stays, with its address and its
  counts, and says the scans no longer ask its prompt. A prompt the plan set aside is treated the
  same, and its published page says it is set aside rather than retired (#455).

## [1.7.95] - 2026-12-08

### Fixed

- A quoted answer that holds a long address with no break in it, as ChatGPT's answers do, now
  breaks the address to fit its card on the Answers tab and on the shareable audit. At phone width
  the address ran past the card, and the page scrolled sideways.

## [1.7.94] - 2026-12-08

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#461)

## [1.7.93] - 2026-12-08

### Changed

- `docs/agents/merging.md` records three more lessons from merging. Dependabot answered neither
  `@dependabot rebase` on #451, as on #412, and the maintainer's merge of `main` into its branch
  landed it again. A regular expression that can match one text in many ways fails the `CodeQL`
  check (`js/polynomial-redos`, as on #463), and the fix is a pattern whose class leaves out its
  own delimiters, tested on a long run of them. The slow apt mirror that timed out Deploy's smoke
  test came back for v1.7.91, and CI's "End-to-end in a browser" spends its slow runs in the same
  browser install, which #464 tracks making both stop waiting on.

## [1.7.92] - 2026-12-08

### Changed

- Bump the `minor-and-patch` group with 8 updates (#451)

## [1.7.91] - 2026-12-08

### Fixed

- A quoted answer on the Answers tab and in an audit reads as words. ChatGPT writes the pages it
  cited into its answer as Markdown links, and a quote showed them whole, address and tracking
  parameter included, which also used up the quote's 280 characters before it reached the
  business's name. An answer is now read with each link turned into its words before it is
  matched, quoted and searched for phone numbers, so digits in a link's address are no longer taken
  for the business's phone. Google's AI Mode answers no longer carry the `[Highlight start]` and
  `[Highlight end]` markers DataForSEO returns around a highlighted phrase. Quotes stored before
  this are shown the same way, with what is left of a link they were cut inside dropped.
- The sources line under a quote names each site once. A site the answer cited more than once is
  followed by a numbered link to each of its pages, as in `yelp.com (1, 2, 3)`, so every cited page
  is still shown and can be opened; a screen reader reads each number as "yelp.com, page 2".

## [1.7.90] - 2026-12-08

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#450)

## [1.7.89] - 2026-12-08

### Fixed

- The browser test "moves between the tabs by click, by arrow key and by address" no longer fails
  about one run in 120. Its check of the highlighted name on the Answers tab needed a sample answer
  that named the business, and the sample data names it by a draw seeded with the location's id, so
  a new location's six answers could all leave it out. A new helper, `withNamedAnswer` in
  `apps/e2e/support/account.ts`, makes one of the latest scan's answers name the business, and the
  test checks the highlight in that answer. The product and its sample data are unchanged.

## [1.7.88] - 2026-12-07

### Changed

- README, `docs/agents/merging.md` and the Deploy and Version workflows' comments say what runs on
  and against a stamp commit as GitHub shows it: a release's Deploy run deploys the merge but is
  listed under the stamp commit's SHA, where `gh run list --workflow deploy.yml --commit <stamp
  sha>` finds it; a Deploy run by hand on `main` deploys its tip, usually a stamp commit whose code
  is its merge's; and CodeQL's default setup, which ignores `[skip ci]`, analyses each stamp commit,
  as well as pull requests (Dependabot's skipped) and a weekly run.
- README names the Deploy workflow's two repository variables, `VITE_SUPABASE_URL` and
  `VITE_SUPABASE_PUBLISHABLE_KEY`, and the Doc map in `docs/agents/docs.md` sends a repository
  variable or secret a workflow reads to README, with a drift probe for each name.
- ADR 0034 keeps its text and gains a dated correction note under "Nothing deploys a stamp
  commit", for the hand-run Deploy and the CodeQL run.
- `docs/agents/local-runs.md` says to run `pnpm install --frozen-lockfile` after a pull by hand
  that changed the lockfile: until then a stale Supabase CLI fails `scripts/local-env.test.mjs`.

## [1.7.87] - 2026-12-07

### Changed

- The Routes drift probe in `docs/agents/docs.md` now finds every route: the `app.post(` routes in
  `apps/api/src/app.ts`, the `/r/:token` routes in `apps/api/src/found.ts`, and a route whose path
  is on the line after the call, one match for each of the README API table's 94 rows.
- The Doc map sends a change to which paths reach the Worker (the Vite proxy, `run_worker_first`,
  what `app.ts` mounts beside the API) and to the queue's message types to their paragraphs in
  `docs/architecture.md`, and a change to a location tab or to `apps/web/src/lib/` to README's
  "How it works" and its test lists.

## [1.7.86] - 2026-12-07

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#443)

## [1.7.85] - 2026-12-07

### Changed

- `docs/agents/local-runs.md` says how to screenshot the operator's pages locally. The local stack
  keeps every account the browser tests made, so a screenshot spec trims the operator's lists with
  `page.route`, says in the PR that it did, and takes a tall page in chunks.
- The Doc map in `docs/agents/docs.md` sends a change to what the operator reading through an
  account sees or is offered to `docs/architecture.md`, and a host port reserved in
  `.github/workflows/ci.yml` to `local-runs.md` "Ports".

## [1.7.84] - 2026-12-07

### Fixed

- CI's end-to-end job no longer fails now and then at "Start the local Supabase stack" with
  `address already in use`. The stack's ports, 54330-54339, sat inside the runner's range for
  outgoing connections, so an image pull could be handed one, even one that had closed in the
  minute before. The job now reserves the block before the stack starts, and when the start fails
  it lists every socket on the block, in any state, so the log shows what held it.

## [1.7.83] - 2026-12-07

### Changed

- The operator's pages are redrawn from the redesign's board. On the overview, each item that needs
  attention is a card of its own, the totals are tiles, Spend sits beside Plans and Accounts beside
  Audits, and "This deployment" now comes before the test organizations. A report's link reads
  "Open ↗".
- Plan and limits puts the limits in one card, with an "Allowances" heading over what the plan
  includes, and what is not changed there in a card beside it. Saving says "✓ Saved."

### Fixed

- While the operator reads a customer's account, Connections no longer shows a greyed-out button to
  connect an account, or the line saying only an owner or an admin can: nothing there can be
  changed.

## [1.7.82] - 2026-12-06

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#441)

## [1.7.81] - 2026-12-06

### Changed

- `docs/agents/local-runs.md` records that most of the web app's dates are written in the browser's
  own locale and time zone, so a browser test that asserts one passes or fails by the machine it
  runs on. Such a
  spec pins both with `test.use({ locale: "en-US", timezoneId: "UTC" })`, as
  `apps/e2e/tests/audit.spec.ts` does.

## [1.7.80] - 2026-12-06

### Changed

- The shareable audit is redrawn from the redesign's board. Its closing card now reads "Watch this
  change over time." and says Nearcited asks these questions on a schedule, rather than promising
  a check every day. The next steps are numbered cards, who else was named sits beside the website
  check, and a screen reader can move between the report's sections by their headings. Every cited
  link and the three-column sources table stay.
- Pricing is redrawn: each plan's facts carry a tick, the current plan is marked, and the
  locations stepper moves under its label when a card is narrow, so its buttons never run off the
  card. What a change costs, and its tax wording, read as before.
- Privacy, Terms and Our crawler are set in a wider reading column, with every section kept.

## [1.7.79] - 2026-12-06

### Changed

- Sign in, onboarding and the "You are invited" page are redrawn from the redesign's board. Sign
  in now says Nearcited asks the assistants "on a schedule" rather than "every day", and once the
  link is sent it says "Check your inbox", with a way to use another email.
- Onboarding's step bar tells a screen reader which steps are done, and the second step reads "A
  storefront or service area. Scans ask about it by this name, in this city."
- The invitation page shows one card for each invitation waiting, marked with the organization's
  initials.
- The opt-out page, the page shown after an account is closed, the pages you come back to from
  WordPress and Google, and "This could not be loaded" now share one centred card. Before the
  click, the opt-out page reads "One click and the business that sent you this link stops emailing
  you review requests, from all of its locations."

## [1.7.78] - 2026-12-06

### Added

- Each connected account on the Connections page shows how it stands in a chip beside its kind:
  "Working" once it has been read, what it is waiting for before then ("Reading what this account
  reaches", or "Looking for its record" for hosted pages), "Not working", "Paused" or "Being
  removed".
- Each member on Account settings is shown with their initials.

### Changed

- Connections and Account settings are redrawn from the redesign's board. Each connected account
  is a card headed by its kind, with what it is, who connected it and when it was last read
  beneath. Account settings keeps the organization and its members on the left, and the plan,
  your data and who is signed in on the right.
- Coming back from checkout, the thanks or "Checkout was cancelled. Nothing changed." shows at
  the top of Account settings, and the link to the plans sits beside "Your plan".
- Closing the account asks in the page's own dialog, with the same words as before: what closing
  does, the organization's name typed out to confirm, and "Keep it", or Escape, to back out
  without closing anything.
- The review card sits beside its print and download buttons, with a rounded cut line. It stays
  black on white on a dark screen.

## [1.7.77] - 2026-12-06

### Added

- The Locations page opens with three tiles that count across every location:
  - "Waiting for your yes": how many actions wait for your yes, the same counts the location
    switcher shows, and at how many locations;
  - "Alerts": how many alerts are current, and at how many locations;
  - "Next scan": the day the next scan runs, as "Today", "Tomorrow", a weekday or a date in your
    own time zone, and whether it takes every location or, say, "1 of 2 locations", with how often
    they are scanned. "Nothing scheduled" when no location has a scan coming.

  With one location the tiles leave out "at 1 location", and they show "—" until their counts
  have loaded.
- A location paused by your plan is marked "Paused" in the list, with "Not scanned while paused",
  and keeps its next step.

### Changed

- The Locations page is redrawn from the redesign's board: the table sits in a card with its
  footnote, the Change column marks a rise or a fall with an arrow, and the step count stands
  out.

## [1.7.76] - 2026-12-06

### Added

- The Review requests card on a location's Settings tab is marked "On" while review requests are
  working.

### Changed

- Deleting a location asks first in the page's own dialog, instead of the browser's: "Delete
  {name}?", with everything that goes (its prompts and keywords, every scan, its alerts, tasks and
  drafts, its actions and their history, the pages Nearcited hosts for it, the visits and fetches
  counted for it, and its customer contacts), that its answer subdomain and receipt address stop
  working, that a page already on the business's own site stays there, and that it can't be
  undone. Cancel, or Escape, deletes nothing. The Settings card says what goes in the same words.
- Turning off review requests asks first in the page's own dialog too: "Turn off review requests
  for this location?", with "Its receipt address stops working."
- A location's Settings tab is redrawn from the redesign's board. Connected accounts are listed by
  their kind, such as "WordPress site", with the account under it, retired prompts are quoted, and
  once review requests are on the email each customer is sent folds under "What each customer is
  sent".

## [1.7.75] - 2026-12-06

### Added

- A location's Answers tab can show one assistant's answers at a time: chips above the answers
  pick a surface, such as ChatGPT or AI Overview, and Named or Not named, alone or together. All
  shows every answer again.
- Each answer on the Answers tab says whether it named the business, as "Named" or "Not named".

### Changed

- The Answers tab is redrawn from the redesign's board: the answers sit in a grid, the intro says
  they are the latest answer to each prompt and keyword on each surface, from the scan of its
  date, and the searches Google showed nothing for are listed apart under "Nothing shown".

### Fixed

- The "Sources:" line under a quoted answer, on the Answers tab and on the shareable audit, lists
  its links on one line again, instead of one under another. The Sources tab's text is its full
  size again, where it had shrunk and gone grey.

## [1.7.74] - 2026-12-06

### Added

- A location's Sources tab says what kind of site each cited source is: "Review site · may ask",
  "Review site · forbids asking", "Directory" or "Article". The business's own site reads "Your
  website", and a site Nearcited doesn't know reads "Kind not known", in muted text. The kind is
  for reading only: asking customers for reviews still offers only a site that allows it.
- Below the table, a card for each kind the table shows says what that kind means for the
  business, such as "You may ask customers for reviews here. The task gives you the link and the
  words."

### Changed

- Your tasks tell the two kinds of review site apart, as the Sources tab does, where both read
  "Review site" before. A task about a site of no known kind shows "Kind not known" in muted text
  instead of as a tag.
- The Sources tab is redrawn from the redesign's board, with the table in a card and the legend
  beneath it. The shareable audit's sources table keeps its three columns.

## [1.7.73] - 2026-12-05

### Added

- A location's Prompts tab opens with a tile for each surface a scan checks:
  - how often it named the business over the last seven scans, as a percentage and "x of y", and
    on Google how many searches showed nothing;
  - how far that moved, as "+N points in 7 scans", against the seven scans before (fewer for a new
    location). It is left off where there is nothing earlier to compare, where nothing was counted
    then, and where the surface's model changed in between;
  - on the map pack and the organic results, where the business typically placed, such as
    "typically 2nd–3rd", once three checks gave a place. Assistants' tiles give none, since where an
    answer listed the business is not a ranking.
- Above the tiles, one "In short" line names the assistant and the Google surface that name the
  business most often and roughly how often, such as "ChatGPT names you most often, at least half
  the time; on Google, the map pack does, almost every time", counted over the same scans as the
  score. With nothing counted, the line says why there is no score yet.

### Changed

- The Prompts tab is redrawn from the redesign's board: a card for the prompts asked of assistants
  and one for the keywords searched on Google, each with "Prompt" or "Keyword" over its first
  column and a line on how to read a cell over the scans so far, and adding a prompt or keyword in
  a card of its own.

## [1.7.72] - 2026-12-05

### Added

- On a location's Website tab:
  - a page marked published carries a "Published" tag, and its counts since show as three tiles,
    Before, Since and Cited the page, under the line saying who marked it done and when;
  - a connected WordPress site is marked "Connected" beside its name;
  - where Nearcited asks to publish a page, "Actions tab" is a link that opens that tab.

### Changed

- A location's Website tab is redrawn from the redesign's board:
  - **Each part is a card of its own,** and publishing to WordPress and pages on your own domain
    sit side by side (one under the other on a phone).
  - **Visits from assistants** show the line's count and Google Analytics' sessions in two columns,
    each with its own heading and what it leaves out, never added together. The line's count leads
    its column as a figure, "63 visits in the last 30 days", with the visits by day and by page
    folded under "By day · By page landed on".
  - **Replacing the line's key** asks first in the page's own dialog, in place of the browser's: the
    question, what replacing does, the step's own button, and Cancel, which is where the dialog
    starts and which Escape also does.
  - The note under how customers say they found you now reads "Kept apart from the visits from
    assistants and never added: a customer counted here may also be one of them."

## [1.7.71] - 2026-12-05

### Added

- On a location's Actions tab:
  - each action waiting for a yes carries a tag naming its kind (Publish a page, Review request,
    Business details or Sample listing);
  - where two or more review requests wait, a line says how many are ready above the button that
    approves them all;
  - a standing permission that is on is marked "On";
  - while something may still be taken back, a line under the record says what taking back does.

### Changed

- A location's Actions tab is redrawn from the redesign's board:
  - **What waits for a yes comes first,** with standing permission beside it (below it on a phone),
    and the record of what happened in one card under both, each action with a mark for what
    became of it.
  - **What an action replaced** is in the record behind "What it replaced" (or "What was there"),
    and where nothing was there it now says "Nothing was there."
  - **Taking an action back, giving standing permission and switching it off** each ask first in
    the page's own dialog, in place of the browser's: the question, what the step does, the step's
    own button, and Cancel, which is where the dialog starts and which Escape also does.

## [1.7.70] - 2026-12-04

### Changed

- `docs/agents/dependabot.md` records what to do with a security alert that has no pull request,
  on a package another one pins exactly, as `miniflare` pinned `ws` (#424):
  - **Spotting it:** Dependabot's security update for it fails, listed in
    `gh run list --event dynamic` as "npm_and_yarn in /. for <package>", and its log ends by naming
    the latest version that can be installed and the earliest fixed one.
  - **The fix:** a release of the parent that pins a patched version, bumped by hand, without
    waiting for the version run's cooldown, and with no override forcing the child past the pin.
- `docs/agents/local-runs.md` "Adding a dependency" says how to bump a package already in the
  lockfile on Windows: run the install, put back each `libc:` line from `main`'s lockfile, and
  confirm with `pnpm install --frozen-lockfile`.
- The Doc map in `docs/agents/docs.md` sends a fixed Dependabot alert, as well as a fixed pull
  request, to `docs/agents/dependabot.md`.

## [1.7.69] - 2026-12-04

### Security

- `wrangler` 4.169.1 → 4.171.0, in `apps/api` and `apps/pages`. It brings `miniflare`
  5.20261201.0-beta, which takes `ws` from 8.21.0 to 8.23.1, past GHSA-37g9-w4hg-h9qr (memory
  exhaustion through unbounded pong responses). `ws` ran only in the local dev server, CI and the
  bundle check, never in a deployed Worker. The earlier `miniflare` pinned `ws` exactly, so
  Dependabot's security update could not move it.
- `@cloudflare/workers-types` 5.20261129.1 → 5.20261203.1, the range `wrangler` 4.171.0 asks for.

## [1.7.68] - 2026-12-04

### Changed

- `docs/agents/local-runs.md` records how to stop the local Worker and rebuild what it serves:
  - **Stopping:** `pnpm dev` and `pnpm --filter @nearcited/api dev` run `wrangler dev`, which
    starts a new runtime on 8787 when the one there stops. Stop this checkout's `wrangler`
    processes first, found by a command line naming the checkout, then the PID still on the port,
    and confirm the port is free.
  - **Rebuilding:** building the web app while the Worker served it crashed the runtime, and the
    restarted one stopped answering. Stop the Worker, build, then start it again.
  - README's browser-test paragraph and the guard's reason for refusing to stop `workerd` by image
    name say the same.

## [1.7.67] - 2026-12-04

### Fixed

- The smoke test that runs after each deploy failed from v1.7.66 although the deploy succeeded. It
  looked for the Overview's score by a style the redrawn Overview no longer has. It now finds the
  score by its "Visibility" heading, as a reader does.

## [1.7.66] - 2026-12-04

### Added

- Two cards in that column:
  - **Waiting for your yes** lists the actions waiting for a member's approval and leads to the
    Actions tab. It says when nothing is waiting, and is left out where nothing was ever proposed,
    as the Actions tab is.
  - **From your website** shows at least how many visits the line on the site counted, about how
    many times the assistants fetched the site by Cloudflare's estimate, and how many website
    checks passed. Each figure appears only where the Website tab shows it, under the same plan
    rules, and Google Analytics' sessions are never added to the visits.
- The Overview and the Website tab read a location's visits and fetches once between them: opening
  one after the other asks for nothing more for five minutes.

### Changed

- A location's Overview tab is redrawn from the redesign's board:
  - **The score comes first,** across the page: a ring with the score out of 100, how many of the
    answers named the business, the change over the last scans, the scans and surfaces the score
    is counted over, and the chart with its axis. "Show as a table" and the notes on stronger
    models stay.
  - **Alerts** each say what kind of change they are (Dropped, First sighting or Phone number),
    above the same title and details as before.
  - **Named instead** moves to a column beside the plan.
  - **What to do next** and **Your tasks** keep their steps, links and notes. The plan's footnote
    now says that ticks are kept in this browser.
  - **The empty state** for a location with no scans keeps its words and its way to the prompts.

## [1.7.65] - 2026-12-04

### Fixed

- An API test of review requests failed for every branch from 2026-12-05. It pinned the test
  store's clock to 2026-11-04, while the receipts page counts dropped receipts over 30 days from
  the real date, so the day's drop fell out of the count. The test now sets the real clock to the
  store's, and checks the count's edge: a dropped receipt is still counted 30 days on, and not 31.
  Nothing the product does changed.

## [1.7.64] - 2026-12-04

### Changed

- `docs/agents/merging.md` records what to do when Dependabot answers no command on a pull request
  that is behind `main`:
  - **Whether a command started anything:** a Dependabot job is listed in
    `gh run list --event dynamic` as "npm_and_yarn in /. - Update #<n>". No such run after the
    command means Dependabot has not picked it up.
  - **The fallback:** when Dependabot ignores every command, as it did with two rebases and a
    recreate on #412, `gh pr update-branch` is a fallback only the maintainer chooses for that pull
    request. The agent asks first, and merges as soon as the required checks pass on the new head.
    Catching up with `@dependabot rebase` stays the default.
  - **A misleading message:** `gh pr update-branch` can print "PR branch already up-to-date" after
    it has pushed a merge commit, so the pull request's head is read afterwards, not the message.

## [1.7.63] - 2026-12-04

### Changed

- Bump the `minor-and-patch` group with 2 updates (#412)

## [1.7.62] - 2026-12-04

### Changed

- `docs/agents/local-runs.md` records three more traps of running the app on the maintainer's
  machine:
  - **Screenshots:** a signed-in page or a phone width is screenshotted with a throwaway Playwright
    spec against the local stack, in light and dark. Edge with canned responses stays for a page
    whose responses are easier to write by hand, and can't lay out a phone width.
  - **A missing key:** an `apps/api/.dev.vars` written before the example had a `CONNECTIONS_KEY`
    line has no key. Every browser test that connects something then fails in its setup with 503
    `connections_unavailable`. `pnpm local:env` leaves an existing file alone, so the file is given
    a key by hand, and only when it has none.
  - **The clipboard on Windows:** text of more than one line read back from the clipboard gains
    four spaces at the end of each line. Four copy tests fail locally that way, and pass in CI.
- `docs/agents/test-proof.md` says that Vitest's `-t` takes the test's own name, without the
  `describe` names around it, which matched no tests.

## [1.7.61] - 2026-12-04

### Changed

- A location's page opens on one header that every tab shares, in the redesign's look. It holds a
  breadcrumb back to Locations, the location's name, its place and website, when it was last
  scanned, how often it is scanned and on which assistants (with their tiers), and Run scan. The
  same header says when a scan is running, when the last one failed and why, and when the plan has
  paused the location, with the choice to scan it in place of another.
- The line shown while a scan runs counts prompts and keywords apart: "Asking ChatGPT and Claude
  your 3 prompts, and searching Google for your 2 keywords." It leaves out the keywords where
  Google is not checked, and says only "Searching Google for your 2 keywords." where there are no
  prompts. It used to name Google among the assistants and count keywords as prompts.
- The tab bar stays at the top of the page as it scrolls, and scrolls sideways at phone width.
  Beside each tab's name is what it holds that needs a look:
  - Actions: the actions waiting for a yes, now drawn in the highlighter colour.
  - Prompts: the prompts still asked, which no longer counts the keywords.
  - Website: the checks of the website that failed, which is new.

## [1.7.60] - 2026-12-03

### Changed

- The local stack runs on ports of its own, so it can run beside other projects on one machine:
  Vite on 5573 (preview 4573), the Supabase stack on 54330–54339 (API 54331, database 54332,
  Studio 54333, mail catcher 54334), and the Worker's and Pages Worker's devtools inspectors on
  41400 and 41401. The Worker stays on 8787 and the Pages Worker on 8788. Vite now stops with an
  error when its port is taken instead of moving to the next one. The store integration test's
  Postgres and PostgREST, run by hand, go on 5833 and 41402. `docs/agents/local-runs.md` "Ports"
  lists every port, and the env file examples, the browser tests and the README use the new ones.
  An existing local Supabase stack takes the new ports on its next `supabase stop` and
  `supabase start`, which keep its data, and env files written before need their URLs moved to
  54331 and 5573 (`pnpm local:env` writes them for a new checkout).

## [1.7.59] - 2026-12-03

### Changed

- `docs/agents/local-runs.md` records a trap in running the browser tests locally. A stopped
  Supabase stack restarts from its backup without the migrations added since it last ran, and the
  tests then fail on a missing column. List the migrations before the tests, and apply what is
  pending with `supabase migration up`, which keeps the data.

## [1.7.58] - 2026-12-03

### Changed

- The web app's sidebar gives way to an app bar across the top, so every signed-in page has the
  full width. The bar holds:
  - a location switcher, which names the open location, where it is and its place in the list
    ("2 of 4"), or All locations and the organization on other pages. It opens the list of every
    location with its score, whether it is paused and how many actions wait there, with All
    locations and Add location.
  - links to All locations (with how many locations the plan allows), Connections (with how many
    are not working) and, for the operator, Operator.
  - an account menu with the email, the role in the organization, Account settings, Plans and
    pricing, the theme, the policy links with Contact, and Sign out.
- The theme is chosen as Device, Light or Dark in place of the two-way toggle. Device follows the
  device's own setting, from the first paint and whenever the device changes, and is kept as no
  choice at all. A Light or Dark already chosen in a browser stays chosen.
- At phone width the app bar folds into a menu, and the switcher and account menu open stacked
  inside it. The operator's read-only bar and the sample-data banner show as before.

## [1.7.57] - 2026-12-03

### Changed

- `docs/agents/merging.md` records another red that isn't the code. A slow package mirror can stop
  the deploy's smoke test at its 10-minute limit while it installs the browser, after the deploy
  itself has succeeded. Re-running the failed job clears it, and the maintainer runs that, not an
  agent.

## [1.7.56] - 2026-12-03

### Removed

- The database function `next_scan_on()`, the date of a location's next scheduled scan, which
  `next_scan_at()` replaced in 1.7.55. It was kept only so the Worker deployed before that
  release kept working, and nothing reads it now. Locations still carry `next_scan_at`.

## [1.7.55] - 2026-12-03

### Changed

- Each location the API returns carries `next_scan_at` in place of `next_scan_on`: the moment the
  daily scheduled run that will scan it next starts, rather than its day. From the run's time on
  (09:00 UTC), today's run counts as past, so a location due then reads tomorrow's run instead of
  today's, the first that can take it. A screen can now name the run's day in the viewer's own
  time zone. It is still empty for a location its plan has paused, one with no active prompt, and
  one whose organization is being closed; it still assumes each run takes every location due; and
  the account export still leaves it out. While the day's run is still scanning a location, and
  after a run that failed, the location reads tomorrow's run. Nothing shows it yet.

## [1.7.54] - 2026-12-03

### Changed

- `docs/agents/local-runs.md` records three more of the development machine's traps: running the
  store integration test through Docker with a longer timeout, the shell's `E2E_SUPABASE_URL`
  sending a local `pnpm e2e` to the deployment, and `pnpm install` dropping the lockfile's `libc:`
  lines when a dependency is added. `AGENTS.md` names those as times to read it.
- The focus-ring rule in `docs/agents/ui.md` names its two exceptions, which change only the
  ring's colour or offset: the audit's dark footer and the count stepper.

## [1.7.53] - 2026-12-03

### Added

- Each location the API returns carries `next_scan_on`: the day, in UTC, of the daily scheduled
  run that will scan it next, worked out by the same rule the schedule picks locations with. It is
  empty for a location its plan has paused, one with no active prompt, and one whose organization
  is being closed. The date assumes each run takes every location due, so when more are due than
  one run takes, the last of them slip a day. Nothing shows it yet; the account export leaves it
  out, since it is worked out when a location is read.

## [1.7.52] - 2026-12-02

### Changed

- The web app takes the redesign's look, with every screen still laid out as before: a warmer
  palette in light and dark, Manrope for headings and big numbers (Inter stays for text), softer
  corners, and restyled buttons, fields, chips, cards and the segmented control. Buttons and
  fields are now 44px tall, and the keyboard focus ring also shows on the audit's dark footer and
  inside the count stepper, where it was hidden before. The theme toggle works as it did.
- The UI rules are written down in `docs/agents/ui.md`: colours only as tokens, the six corner
  radii, the focus ring, 44px targets, tables that stack, the QR code black on white, and every
  confirmation through one dialog. Fonts under OFL-1.1 join the licences that need no check.

## [1.7.51] - 2026-12-02

### Changed

- The glossary defines a position: where a check listed the business, as its rank in Google's map
  pack or organic results, or its place among the businesses a written answer named.

## [1.7.50] - 2026-12-02

### Changed

- Bump the `minor-and-patch` group with 2 updates (#376)

## [1.7.49] - 2026-12-01

### Changed

- Bump the `minor-and-patch` group with 4 updates (#369)

## [1.7.48] - 2026-11-30

### Changed

- Bump the `minor-and-patch` group with 12 updates (#368)

## [1.7.47] - 2026-11-30

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#367)

## [1.7.46] - 2026-11-29

### Added

- The glossary defines a **tracked number** and a **tracked call**, and ADR 0035 records the
  decisions for call tracking (#151), which isn't built yet. A tracked number keeps forwarding
  calls past the plan's monthly minutes and for 90 days after the plan stops including it, and it
  replaces the business's own number only on the page an assistant sent the visitor to, so the
  line still stores nothing in the browser.

## [1.7.45] - 2026-11-28

### Added

- A `favicon.ico` for browsers and crawlers that ask for `/favicon.ico`, which used to get the
  app's page instead, and an `apple-touch-icon.png` for a phone's home screen.

### Changed

- The app's favicon is now a footnote bracket around a highlighted block, in the app's own ink,
  paper and highlighter yellow, replacing the navy "N" left from the first scaffold.

## [1.7.44] - 2026-11-28

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#363)

## [1.7.43] - 2026-11-28

### Changed

- Bump the `minor-and-patch` group across 1 directory with 7 updates (#364)

## [1.7.42] - 2026-11-25

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#361)

## [1.7.41] - 2026-11-25

### Changed

- Bump `hono` from `4.13.19` to `4.13.20` in the minor-and-patch group (#360)

## [1.7.40] - 2026-11-25

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#359)

## [1.7.39] - 2026-11-24

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#358)

## [1.7.38] - 2026-11-24

### Changed

- `docs/agents/merging.md` now carries the shared `land` skill's `Dependabot catch-up` and
  `Deploys` settings, so `land` catches a Dependabot pull request up with `@dependabot rebase` and
  watches the Deploy workflow after each merge, as the merging guide already said. No product
  behavior changes.

## [1.7.37] - 2026-11-24

### Changed

- Bump the `minor-and-patch` group across 1 directory with 11 updates (#343)

## [1.7.36] - 2026-11-24

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#354)

## [1.7.35] - 2026-11-23

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#353)

## [1.7.34] - 2026-11-23

### Changed

- `docs/agents/test-proof.md` records how the shared `test-prover` skill runs one test on its own
  in each package, and which suites it cannot run here; the board's new `Due` date field is
  described in `docs/agents/issue-tracker.md`. No product behavior changes.

## [1.7.33] - 2026-11-23

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#351)

## [1.7.32] - 2026-11-23

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#350)

## [1.7.31] - 2026-11-23

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#349)

## [1.7.30] - 2026-11-23

### Added

- `docs/agents/guard.md` holds this repository's own rules for the shared guard hook
  (`scripts/guard.mjs`), on top of the rules it applies everywhere. It denies the commands that
  delete the local database (`supabase stop --no-backup`, `supabase db reset`, removing or pruning
  the `supabase_*_nearcited` volumes), act on the hosted project or production (`supabase link`,
  `supabase db push` without `--dry-run`, `pnpm cf:deploy`, `wrangler deploy` without `--dry-run`,
  `wrangler secret`, a manual Deploy run), `pnpm local:env --force`, `npx skills update`, and
  stopping `workerd` by image name. It asks before `supabase stop`, and protects `private/`, the
  local key files, the Supabase CLI state and `node_modules/`. The docs map lists the new file. No
  product behavior changes.

## [1.7.29] - 2026-11-23

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#346)

## [1.7.28] - 2026-11-23

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#345)

## [1.7.27] - 2026-11-23

### Changed

- `AGENTS.md` fits Codex's 32 KiB instruction budget again (46,920 bytes down to 20,757), so a
  Codex session reads the whole file instead of silently losing its end, the MCP servers and Agent
  skills among it. Twenty-one area rules moved, word for word, into seven files under
  `docs/agents/`: `billing.md`, `accounts.md`, `connections.md`, `actions-and-drafts.md`,
  `scan-results.md`, `sites-and-pages.md` and `review-requests.md`. They bind like the rules left
  in `AGENTS.md`, whose new "Area rules" list says before which work to read each. The Doc map in
  `docs/agents/docs.md` records the 30,000-byte limit and the new files, and the `/ship` rule
  triggers, `docs/architecture.md`, the README and `CONTRIBUTING.md` point at them. No application
  behavior changes.

## [1.7.26] - 2026-11-22

### Changed

- Take the latest shared skills and scripts from `jwh3times/skills` (#342)

## [1.7.25] - 2026-11-22

### Changed

- The README's "Working with coding agents", `AGENTS.md` "Agent skills" and
  `THIRD_PARTY_NOTICES.md` now cover all the skills installed from `jwh3times/skills`. They said
  there were six and missed `land` and `dependabot`. The README describes `/land` and
  `/dependabot`, lists `dependabot.md` and `merging.md` among the settings the shared skills read,
  and its install command carries `-s land -s dependabot`. The notices file points at the
  `shared-skills` block in `AGENTS.md` instead of a list of its own.

## [1.7.24] - 2026-11-22

### Changed

- `AGENTS.md` "Agent skills" and the Doc map in `docs/agents/docs.md` no longer list the
  `jwh3times/skills` skills by hand, a list that had gone stale and missed `land` and
  `dependabot`. Both now point at the `shared-skills` block in `AGENTS.md`, which the install
  command keeps current.

## [1.7.23] - 2026-11-22

### Added

- `docs/agents/dependabot.md` holds what the shared `/dependabot` skill needs to review a
  Dependabot pull request here: the pnpm install to reproduce, where each dependency is used, the
  facts about this stack a review must not get wrong (the Version and Deploy workflows run only
  after a merge, so a green PR says nothing about the actions and Supabase CLI commands only they
  run), and the gates and known fixes for each kind of bump, including the `@anthropic-ai/sdk`
  request-URL assertion that a minor once broke. The Doc map lists it.

## [1.7.22] - 2026-11-22

### Changed

- Take the latest shared skills and scripts from jwh3times/skills (#338)

## [1.7.21] - 2026-11-21

### Changed

- Take the latest shared skills and scripts from jwh3times/skills (#337)

## [1.7.20] - 2026-11-21

### Changed

- Take the latest shared skills and scripts from jwh3times/skills (#336)

## [1.7.19] - 2026-11-21

### Changed

- Take the latest shared skills and scripts from jwh3times/skills (#335)

## [1.7.18] - 2026-11-21

### Changed

- Take the latest shared skills and scripts from jwh3times/skills (#334)

## [1.7.17] - 2026-11-21

### Changed

- Take the latest shared skills and scripts from jwh3times/skills (#333)

## [1.7.16] - 2026-11-21

### Changed

- Each merge's changelog section is now written when the merge is tagged, not on its branch
  (#329). A branch writes its entries to its own `changelog.d/<branch-slug>.md` fragment and never
  edits `CHANGELOG.md`. After each merge, `.github/workflows/version.yml` turns the merge's
  fragments, or its pull request's title when it has none, into its dated section, tags the merge
  commit, pushes both with the release GitHub App's token in a `[skip ci]` commit, and creates the
  GitHub release with the section as its notes.
- Pull requests no longer renumber their sections after each other's merges, a Dependabot pull
  request no longer turns the next one's changelog check red, and a Dependabot merge gets a section
  of its own. The changelog check now checks the branch's fragment instead.
- The Deploy workflow still deploys the merge commit, never the stamp commit.
- ADR 0034 records the move, and `docs/agents/releases.md`, `merging.md`, `dev-flow.md`, `docs.md`,
  the README and `AGENTS.md` describe it. The section for v1.7.15, a Dependabot merge, is
  backfilled.

## [1.7.15] - 2026-11-20

### Changed

- Dependency updates from Dependabot: `@anthropic-ai/sdk` 1.8.0 to 1.9.0, `hono` 4.13.18 to
  4.13.19, `@cloudflare/workers-types` 5.20261115.1 to 5.20261117.1, `wrangler` 4.162.0 to
  4.163.0, and the Supabase CLI (`supabase`) 3.1.0 to 3.2.0 (#330).

## [1.7.14] - 2026-11-18

### Changed

- `docs/agents/merging.md` records two lessons from merging a Dependabot PR. An `@dependabot rebase`
  can go unanswered, so it is posted once more when Dependabot has not reacted within a few
  minutes. Dependabot may also answer by closing the PR and opening a replacement, which is then
  the one to merge, after its diff is read again for new packages. And CodeQL's analysis does not
  run on a Dependabot PR, which still merges.

## [1.7.13] - 2026-11-18

### Changed

- The repository's own `.gitignore` now ignores `.claude/settings.local.json`, each machine's Claude
  Code settings. Until now only a global git ignore hid it, which Biome does not read, so `pnpm lint`
  failed whenever a session wrote the file in a layout Biome would reformat.

## [1.7.12] - 2026-11-18

### Changed

- Dependency updates from Dependabot: `@biomejs/biome` 2.6.7 to 2.6.8, `resend` 6.38.0 to 6.38.1,
  `@cloudflare/workers-types` 5.20261113.1 to 5.20261115.1, `wrangler` 4.161.0 to 4.162.0, and
  `@playwright/test` 1.65.0 to 1.65.1 (#325).

## [1.7.11] - 2026-11-18

### Changed

- Claude Code no longer asks permission for the read-only calls agents make most often here. The
  project allowlist in `.claude/settings.json` now covers reading the project board's items,
  fields and ID, checking the private companion's status, stash and unpushed commits, DNS lookups
  with `nslookup`, and the documentation lookups from Context7 and Cloudflare's API server. None of
  them writes anything.

## [1.7.10] - 2026-11-18

### Changed

- What agents learned about merging, deploying and running the project locally now lives in the
  repository, where every agent and machine reads it, instead of one machine's memory.
  `docs/agents/merging.md` covers the merge order changelog versions need, catching a Dependabot PR
  up with `@dependabot rebase`, reading a check stuck at pending, and how to hand production steps
  to the maintainer. `docs/agents/local-runs.md` covers the traps of a machine shared with other
  projects and taking a headless screenshot of the web app. `docs/agents/issue-tracker.md` adds how
  the board and issue dependencies can lag behind a change. `AGENTS.md` says when to read each
  guide.

## [1.7.9] - 2026-11-16

### Changed

- Dependency updates from Dependabot: `@biomejs/biome` 2.6.6 to 2.6.7, `@anthropic-ai/sdk` 1.7.0
  to 1.8.0, `hono` 4.13.17 to 4.13.18, `resend` 6.37.0 to 6.38.0, `@cloudflare/workers-types`
  5.20261110.1 to 5.20261113.1, `wrangler` 4.159.0 to 4.161.0, and `vite` 8.3.7 to 8.3.8 (#320).

## [1.7.8] - 2026-11-13

### Changed

- Dependency updates from Dependabot: `supabase` 3.0.0 to 3.1.0, `@anthropic-ai/sdk` 1.6.0 to
  1.7.0, `@cloudflare/workers-types` 5.20261109.1 to 5.20261110.1, `wrangler` 4.158.0 to 4.159.0,
  `vite` 8.3.6 to 8.3.7, `@electric-sql/pglite` 0.5.15 to 0.5.16, and `libphonenumber-js` 1.13.15
  to 1.13.16 (#319).

## [1.7.7] - 2026-11-12

### Changed

- `/what-next` puts an active handoff first: when `handoff_map.json` names one for this repository,
  the report leads with it and recommends `/lets-go`, and one whose document has not reached this
  machine is shown as pending. It still changes nothing, and a machine without the handoffs config
  skips the check.

## [1.7.6] - 2026-11-12

### Added

- `/what-next`, a shared skill from `jwh3times/skills`, reports what to work on next. It reads the
  open issues, open PRs and the board, and ranks the work by `Priority` and then the board's manual
  order, per the new `Priority order` setting in `docs/agents/issue-tracker.md`. It names one item
  and the command that takes it, and changes nothing on GitHub. The development flow's routing
  points at it when nothing is chosen yet.

## [1.7.5] - 2026-11-12

### Changed

- Dependency updates from Dependabot: `@vitejs/plugin-react` 6.2.1 to 6.3.0 (#316).

## [1.7.4] - 2026-11-12

### Changed

- Dependency updates from Dependabot: `@cloudflare/workers-types` 5.20261107.1 to 5.20261109.1, in
  the API and the Pages Worker (#314).

## [1.7.3] - 2026-11-11

### Added

- Claude Code and Codex share the same MCP servers here: Context7, for a library's current
  documentation, and Cloudflare's documentation server, in `.mcp.json` and `.codex/config.toml`.
  `AGENTS.md` "MCP servers" says what else may join them: a shared server reads public
  documentation only, so none reaches production or reads a secret. Codex reads its file once the
  checkout is a trusted project.

## [1.7.2] - 2026-11-10

### Changed

- The installed-skills check (`scripts/check-skills.mjs`) reads the version 2 `skills-lock.json`
  that `skills` CLI 1.8.0 writes, whose hashes no longer depend on line endings, so the shared
  skills install with the current CLI instead of a pinned 1.7.4 (#312). The lock is now version 2;
  no skill's content changed.

## [1.7.1] - 2026-11-10

### Changed

- Dependency updates from Dependabot: `hono` 4.13.16 to 4.13.17, `@cloudflare/workers-types`
  5.20261106.1 to 5.20261107.1, and `@tanstack/react-query` 5.106.1 to 5.107.1.

## [1.7.0] - 2026-11-10

### Added

- A review request asks "How did you find us?" on the way to the review form (#148).
  - **For the customer:** the link in the email opens a short page in the business's name, with
    five answers (an AI assistant, and which one if they like; a search; someone they know; been
    before; something else) and "Skip to the review" with the same weight. Every tap goes straight
    on to the review form. The page has no script, cookie or image and nothing of Nearcited's, and
    the link carries no address. A link that was not made by the deployment gets a "This link is
    not working" page.
  - **For the business:** the location page shows "How customers say they found you": each answer
    over the last six months, which assistants were named, and how many answered and skipped each
    month. It is kept apart from the visits from assistants and never added to them, and nothing
    else is worked out from it, since anyone holding a link can tap anything. It stays on the page
    while it has answers to show, after review requests are turned off.
  - **Counting:** only the first answer for a request counts, by location, month and answer, with
    nothing about who gave it. A request for a test organization or on sample data gets a made-up
    answer, marked as sample data.
  - **Export:** the account export has a `found-answers.csv` sheet.
  - **What still goes straight to the form:** the request to send by hand and the code to print
    keep the review form's own link.
  - The deployment keeps, for the operator alone, how many opened the question and how many went
    on each month, to judge whether it holds customers back.

## [1.6.2] - 2026-11-09

### Changed

- Dependency updates from Dependabot: `@biomejs/biome` 2.6.4 to 2.6.6, `@anthropic-ai/sdk` 1.4.0
  to 1.6.0, `@supabase/supabase-js` 2.118.0 to 2.119.0, `@cloudflare/workers-types` 5.20261103.1
  to 5.20261106.1, `wrangler` 4.156.2 to 4.158.0, `@playwright/test` 1.64.1 to 1.65.0,
  `@tanstack/react-query` 5.105.3 to 5.106.1, `vite` 8.3.5 to 8.3.6, and `@electric-sql/pglite`
  0.5.14 to 0.5.15.

## [1.6.1] - 2026-11-09

### Fixed

- `docs/architecture.md` no longer says "Two kinds exist" of the kinds counted in
  `allowance_use`, or that nothing claims `review_requests` and no kind of action is counted (#298).
  It now says what is counted there: `drafts`, and `review_requests` as each review request is
  carried out. `visits` is only checked. Nothing the product does changes.

## [1.6.0] - 2026-11-09

### Added

- Customer contacts are deleted once they are no longer needed (#294, part of #146). No plan
  includes review requests yet, so no real customer's contact is kept.
  - **After a request:** the daily run deletes a contact 30 days after its review request was
    sent. A contact whose request was declined, lapsed or failed is deleted once the week after the
    job is over, when it can no longer be asked for again. The request itself stays on the list,
    with nothing of the customer's.
  - **Turning them off:** turning a location's review requests off, or the plan no longer
    including them, deletes every contact of the location at once, sent or not, and the receipt
    address stops receiving. A request still waiting is not sent, and the list shows it as "Not
    sent: review requests stopped for this location".
  - **Kept:** whom a business asked, who opted out and which addresses bounced or complained stay
    as fingerprints, so turning review requests on again asks nobody twice.

## [1.5.0] - 2026-11-07

### Added

- A customer can stop a business's review requests in one click, and an address that bounces
  or complains is never asked again (#293, part of #146). No plan includes review requests yet,
  so nothing is sent to a real customer.
  - **The opt-out page:** the link in every review request opens a page that needs no sign-in.
    Nothing changes until the customer clicks "Stop these emails", so a mail scanner opening the
    link does nothing. The click stops review requests to that address from every location of
    the business, and from no other business.
  - **One-click unsubscribe:** every request also carries the `List-Unsubscribe` and
    `List-Unsubscribe-Post` headers, so a mail client's own unsubscribe button does the same. A
    mail client that opens the link in a browser instead lands on the page.
  - **Bounces and complaints:** Resend reports them to a webhook at `/api/resend/webhook`,
    checked against `RESEND_WEBHOOK_SECRET`. A hard bounce or a spam complaint about a review
    request stops every business asking that address. Soft bounces are not retried, and reports
    about Nearcited's own emails (scan reports, invitations) change nothing. A request already
    waiting for a yes to such an address is not sent.
  - **Trusting nothing:** neither route is signed in or reads anything. Each checks the link's
    or the provider's signature, then leaves the recording to the worker. The opt-out answers
    the same for every address, on file or not. An address is kept only as a keyed fingerprint,
    which cannot be read back to it.

## [1.4.0] - 2026-11-07

### Added

- Review requests: a customer contact becomes a request for a review, which a member approves
  and the product emails to the customer the morning after the job (#292, part of #146). No plan
  includes review requests yet, so nothing is sent to a real customer.
  - **Proposing:** every 15 minutes the worker makes one request for each ready contact, in the
    wording the owner approved on the Settings tab. A location with no wording keeps its contacts
    waiting until a week after the job.
  - **Who is not asked:** a customer the organization asked in the last 12 months, from any of
    its locations, or who opted out of it, gets no request, and the contact is deleted. Both are
    checked against a keyed fingerprint of the address, which cannot be read back to it. Once the
    requests sent this month and those still waiting reach the plan's allowance, a customer is
    not asked either: the
    contact is deleted and the Settings tab counts them ("3 customers not asked: this month's
    allowance was used.").
  - **When it goes:** an approved request is sent at 10:00 in the location's time zone the day
    after the job, or at the next 10:00 if it was approved later. The Actions tab says when. One
    nobody approves lapses unsent at 10:00 a week after the job.
  - **What the customer gets:** an email under the business's name, from the product's sending
    address (`REVIEW_REQUESTS_FROM`), with replies going to the location's reply address. It has
    the approved wording, the link to the review form and a one-click opt-out link. The page the
    opt-out link opens comes in #293. Sending records the address as asked. Before sending, the
    worker checks again that the contact is still there, that nobody asked them or they opted
    out meanwhile, and that the wording is the one approved. If not, nothing is sent.
  - **Approving:** "Approve all N review requests listed" records one yes for each. After three,
    standing permission is offered, as for other actions, and under it requests go without a
    member's yes. A request that was sent cannot be taken back, so none offers a take-back.
  - **The daily notice** gives one line per location, for example "Riverside: 12 review requests
    sent, 3 waiting for a yes", and links to its Actions tab.
  - A test organization, sample contacts and a deployment on sample data send nothing. Without
    `REVIEW_REQUESTS_FROM` or `RESEND_API_KEY`, an approved request fails and says outgoing email
    for review requests is not set up.

## [1.3.3] - 2026-11-07

### Fixed

- A location's receipt address is now `receipts+<name>@nearcited.com`, a subaddress of one
  mailbox, so mail to it can reach the Worker (#300). The address 1.3.0 gave each location, at
  `receipts.nearcited.com`, could not: Cloudflare Email Routing has no catch-all rule for a
  subdomain, only one rule for each address. One rule now sends `receipts@nearcited.com` to the
  Worker, and Email Routing's subaddressing matches every location's address to it
  (`docs/adr/0032-receipts-arrive-as-subaddresses-of-one-mailbox.md`). The README's Deploy section
  says how to set that up.
  - The name a location keeps is unchanged. Its Settings tab and the owner's export write it in
    the new form, and a message to an address in any other form, the old one included, is
    refused.
  - Nothing was ever received at the old form, since nothing routed it, and no plan includes
    review requests, so nobody is told of the change. An owner who copied the old address onto
    their receipts copies the new one from the Settings tab.

## [1.3.2] - 2026-11-06

### Changed

- Dependency updates: `@anthropic-ai/sdk` 1.3.0 to 1.4.0, `hono` 4.13.14 to 4.13.16,
  `@cloudflare/workers-types` 5.20261031.1 to 5.20261103.1, `wrangler` 4.156.0 to 4.156.2,
  `@tanstack/react-query` 5.105.0 to 5.105.3, `@vitejs/plugin-react` 6.1.2 to 6.2.1,
  `@electric-sql/pglite` 0.5.13 to 0.5.14 and `vitest` 5.0.5 to 5.1.0.

## [1.3.1] - 2026-11-06

### Changed

- The project board gains a `Priority` field, from P0 (now) to P3 (later), set whether or not an
  issue is blocked, and its items are kept in that order. What to build next is now the open items
  with no open blocker and no gate, highest priority first, then the lowest stage.
- Issues carry a `blocked` label beside their triage label while they have an open blocker or wait
  on an outside party, so an issue list shows what can be picked up. The native issue dependency
  stays the record of what blocks what. `AGENTS.md`, `docs/agents/issue-tracker.md`,
  `docs/agents/triage-labels.md` and `docs/agents/human-follow-up.md` describe both. Nothing the product does changes.

## [1.3.0] - 2026-11-04

### Added

- Receipts copied to a location's receipt address are received, and each becomes a customer
  contact: the customer's email address and the day of the job, and nothing else (#291, part of
  #146). Nothing is proposed or sent to a customer yet, and no plan includes review requests.
  - **Receiving:** mail to `receipts.nearcited.com` reaches the Worker through Cloudflare Email
    Routing, a fourth way in beside the app, the schedule and the queue. Mail to an address that
    belongs to no location is refused.
  - **What counts:** a receipt counts only when Cloudflare found it passed DKIM or SPF for its
    sender's own domain, or DMARC. The customer is the one address in "To" that is neither the
    business's own nor Nearcited's, and the day of the job is the receipt's date in the
    location's time zone.
  - **Never guessed at:** a receipt that fails those checks, names no customer or more than one,
    comes from a declined sender, or arrives while review requests are off is dropped. Each is
    counted for the location by reason, and the Settings tab shows the counts for the last 30
    days.
  - **Senders:** receipts from a sender nobody has confirmed are held. An owner or admin confirms
    the sender as their own tool, which makes what it sent ready, or declines it, which deletes
    what it sent and drops what it sends later. What is held for seven days with nobody confirming
    is deleted. The daily email to the owners names a sender waiting.
  - **Who sees what:** nobody but the worker reads a customer's address in full
    (`docs/adr/0031-a-customer-contact-is-read-only-by-the-worker.md`). Members, owners, admins
    and the operator see it masked, as `j•••@gmail.com`, with the day, on the location's Settings
    tab. The download of an organization's data leaves contacts out.
  - A test organization, and a deployment on sample data, receive nothing: their receipts are made
    up once a day and marked as sample data.

## [1.2.0] - 2026-11-04

### Added

- An owner or admin can turn on review requests for a location, the first step of asking a
  business's customers for reviews by email (#146). Nothing is received or sent yet, and no plan
  includes them: they are tried on an organization whose limits are set by hand. Turning them on,
  from a card on the location's Settings tab, sets four things:
  - **Receipt address:** an unguessable address of the location's own, at
    `receipts.nearcited.com`, for the owner to copy receipts to. An owner or admin can replace it,
    and the old one then belongs to nobody.
  - **Site:** the site a customer is asked to review the business on. It starts on the one the
    answers cited most, among Google, BBB and Trustpilot where the location has a listing with a
    review form, and another can be chosen.
  - **Reply address:** where a customer's reply goes, starting as the owner's own address.
  - **Wording:** the email a customer would be sent, composed by rule with an opt-out line. It is
    read and approved as it stands, never edited.

  Turning them on is refused for a location with no time zone, for a category whose list of
  customers is confidential (medical, dental, mental health, legal, financial advice and the
  like), and without the owner's word that their list is not confidential and their customers
  expect to hear from them. Any member sees the settings, and a plain member or the operator cannot
  change them. They are turned off by removing the connection, and with their location. The export
  includes them.

## [1.1.0] - 2026-11-04

### Added

- A location keeps its time zone, so a morning can later be worked out where the business is. The
  location's details form has a Time zone field, an IANA name such as `America/Chicago` chosen from
  a list. For a location with none, it starts on the member's own browser time zone until they
  save. A name that is not a time zone, or a bare offset such as `+05:00`, is refused. Existing
  locations have none until someone sets one, and they load and save as before. The export
  includes it. Nothing reads it yet: asking customers for reviews by email (#146) will need it.

## [1.0.5] - 2026-11-03

### Changed

- The decisions for asking a business's customers for reviews by email (#146) are recorded ahead of
  the work. A new decision record says that only the worker, which sends the request, reads a
  customer's address in full, and that no member, owner or the operator does. It also says that an
  opt-out and the twelve months without a second request hold for the whole organization, and that
  a bounce or a complaint stops requests to that address from every business. The glossary now
  defines a customer contact as an email address and the day of the job, and adds the receipt
  address and the confirmed sender. Nothing the product does changes yet.

## [1.0.4] - 2026-11-03

### Fixed

- Every Supabase CLI command now runs one pinned version, a dev dependency of the root package:
  the documented commands, `pnpm local:env`, CI and the Deploy workflow, which applies the
  migrations to the hosted project. Before, each fetched the newest CLI, so a release that changed
  a default, as 3.0.0 did when it made the local stack the default target, reached developers'
  machines and production without a pull request. A newer CLI now arrives only through one.
- `pnpm db:types` runs from a fresh install, in the form the CLI accepts, and formats the types it
  writes so they pass the lint check. It needs the local stack running.

## [1.0.3] - 2026-11-03

### Changed

- Dependency updates from Dependabot: `resend` 6.35.0 to 6.37.0, and `@cloudflare/workers-types`
  5.20261030.1 to 5.20261031.1.

## [1.0.2] - 2026-11-03

### Changed

- The changelog check and the merged-migration check are now required to merge a pull request,
  and the README's Repository automation section says so.

## [1.0.1] - 2026-11-03

### Fixed

- The Deploy workflow reaches the hosted database over IPv4, through the project's shared pooler.
  GitHub's runners have no IPv6, so every Deploy since 1.0.0 stopped before applying a migration
  or deploying anything.

## [1.0.0] - 2026-11-03

The first versioned release. Nearcited had deployed to production since October 2026 without
version numbers; from this release on, every merge to `main` is tagged, recorded here, migrated and
deployed.

### Added

- Every merge to `main` is tagged with the next version and released on GitHub.
- The Deploy workflow runs after each merge is tagged: it lists the migrations the hosted project
  has not applied, applies them, and only then deploys both Workers. A failed migration stops the
  deploy. It can still be run by hand.
- CI fails a pull request that edits, renames or deletes a migration already on `main`, since the
  hosted project never applies it again (`scripts/check-migrations.mjs`).
- CI checks that `CHANGELOG.md` has a section for the version a pull request's merge will mint
  (`scripts/check-changelog.mjs`); a Dependabot merge gets its section on the next human pull
  request.

[Unreleased]: https://github.com/jwh3times/Nearcited/compare/v4.11.14...HEAD
[4.11.14]: https://github.com/jwh3times/Nearcited/compare/v4.11.13...v4.11.14
[4.11.13]: https://github.com/jwh3times/Nearcited/compare/v4.11.12...v4.11.13
[4.11.12]: https://github.com/jwh3times/Nearcited/compare/v4.11.11...v4.11.12
[4.11.11]: https://github.com/jwh3times/Nearcited/compare/v4.11.10...v4.11.11
[4.11.10]: https://github.com/jwh3times/Nearcited/compare/v4.11.9...v4.11.10
[4.11.9]: https://github.com/jwh3times/Nearcited/compare/v4.11.8...v4.11.9
[4.11.8]: https://github.com/jwh3times/Nearcited/compare/v4.11.7...v4.11.8
[4.11.7]: https://github.com/jwh3times/Nearcited/compare/v4.11.6...v4.11.7
[4.11.6]: https://github.com/jwh3times/Nearcited/compare/v4.11.5...v4.11.6
[4.11.5]: https://github.com/jwh3times/Nearcited/compare/v4.11.4...v4.11.5
[4.11.4]: https://github.com/jwh3times/Nearcited/compare/v4.11.3...v4.11.4
[4.11.3]: https://github.com/jwh3times/Nearcited/compare/v4.11.2...v4.11.3
[4.11.2]: https://github.com/jwh3times/Nearcited/compare/v4.11.1...v4.11.2
[4.11.1]: https://github.com/jwh3times/Nearcited/compare/v4.11.0...v4.11.1
[4.11.0]: https://github.com/jwh3times/Nearcited/compare/v4.10.6...v4.11.0
[4.10.6]: https://github.com/jwh3times/Nearcited/compare/v4.10.5...v4.10.6
[4.10.5]: https://github.com/jwh3times/Nearcited/compare/v4.10.4...v4.10.5
[4.10.4]: https://github.com/jwh3times/Nearcited/compare/v4.10.3...v4.10.4
[4.10.3]: https://github.com/jwh3times/Nearcited/compare/v4.10.2...v4.10.3
[4.10.2]: https://github.com/jwh3times/Nearcited/compare/v4.10.1...v4.10.2
[4.10.1]: https://github.com/jwh3times/Nearcited/compare/v4.10.0...v4.10.1
[4.10.0]: https://github.com/jwh3times/Nearcited/compare/v4.9.0...v4.10.0
[4.9.0]: https://github.com/jwh3times/Nearcited/compare/v4.8.1...v4.9.0
[4.8.1]: https://github.com/jwh3times/Nearcited/compare/v4.8.0...v4.8.1
[4.8.0]: https://github.com/jwh3times/Nearcited/compare/v4.7.0...v4.8.0
[4.7.0]: https://github.com/jwh3times/Nearcited/compare/v4.6.2...v4.7.0
[4.6.2]: https://github.com/jwh3times/Nearcited/compare/v4.6.1...v4.6.2
[4.6.1]: https://github.com/jwh3times/Nearcited/compare/v4.6.0...v4.6.1
[4.6.0]: https://github.com/jwh3times/Nearcited/compare/v4.5.1...v4.6.0
[4.5.1]: https://github.com/jwh3times/Nearcited/compare/v4.5.0...v4.5.1
[4.5.0]: https://github.com/jwh3times/Nearcited/compare/v4.4.1...v4.5.0
[4.4.1]: https://github.com/jwh3times/Nearcited/compare/v4.4.0...v4.4.1
[4.4.0]: https://github.com/jwh3times/Nearcited/compare/v4.3.0...v4.4.0
[4.3.0]: https://github.com/jwh3times/Nearcited/compare/v4.2.0...v4.3.0
[4.2.0]: https://github.com/jwh3times/Nearcited/compare/v4.1.2...v4.2.0
[4.1.2]: https://github.com/jwh3times/Nearcited/compare/v4.1.1...v4.1.2
[4.1.1]: https://github.com/jwh3times/Nearcited/compare/v4.1.0...v4.1.1
[4.1.0]: https://github.com/jwh3times/Nearcited/compare/v4.0.1...v4.1.0
[4.0.1]: https://github.com/jwh3times/Nearcited/compare/v4.0.0...v4.0.1
[4.0.0]: https://github.com/jwh3times/Nearcited/compare/v3.2.0...v4.0.0
[3.2.0]: https://github.com/jwh3times/Nearcited/compare/v3.1.2...v3.2.0
[3.1.2]: https://github.com/jwh3times/Nearcited/compare/v3.1.1...v3.1.2
[3.1.1]: https://github.com/jwh3times/Nearcited/compare/v3.1.0...v3.1.1
[3.1.0]: https://github.com/jwh3times/Nearcited/compare/v3.0.1...v3.1.0
[3.0.1]: https://github.com/jwh3times/Nearcited/compare/v3.0.0...v3.0.1
[3.0.0]: https://github.com/jwh3times/Nearcited/compare/v2.3.0...v3.0.0
[2.3.0]: https://github.com/jwh3times/Nearcited/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/jwh3times/Nearcited/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/jwh3times/Nearcited/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/jwh3times/Nearcited/compare/v1.8.0...v2.0.0
[1.8.0]: https://github.com/jwh3times/Nearcited/compare/v1.7.123...v1.8.0
[1.7.123]: https://github.com/jwh3times/Nearcited/compare/v1.7.122...v1.7.123
[1.7.122]: https://github.com/jwh3times/Nearcited/compare/v1.7.121...v1.7.122
[1.7.121]: https://github.com/jwh3times/Nearcited/compare/v1.7.120...v1.7.121
[1.7.120]: https://github.com/jwh3times/Nearcited/compare/v1.7.119...v1.7.120
[1.7.119]: https://github.com/jwh3times/Nearcited/compare/v1.7.118...v1.7.119
[1.7.118]: https://github.com/jwh3times/Nearcited/compare/v1.7.117...v1.7.118
[1.7.117]: https://github.com/jwh3times/Nearcited/compare/v1.7.116...v1.7.117
[1.7.116]: https://github.com/jwh3times/Nearcited/compare/v1.7.115...v1.7.116
[1.7.115]: https://github.com/jwh3times/Nearcited/compare/v1.7.114...v1.7.115
[1.7.114]: https://github.com/jwh3times/Nearcited/compare/v1.7.113...v1.7.114
[1.7.113]: https://github.com/jwh3times/Nearcited/compare/v1.7.112...v1.7.113
[1.7.112]: https://github.com/jwh3times/Nearcited/compare/v1.7.111...v1.7.112
[1.7.111]: https://github.com/jwh3times/Nearcited/compare/v1.7.110...v1.7.111
[1.7.110]: https://github.com/jwh3times/Nearcited/compare/v1.7.109...v1.7.110
[1.7.109]: https://github.com/jwh3times/Nearcited/compare/v1.7.108...v1.7.109
[1.7.108]: https://github.com/jwh3times/Nearcited/compare/v1.7.107...v1.7.108
[1.7.107]: https://github.com/jwh3times/Nearcited/compare/v1.7.106...v1.7.107
[1.7.106]: https://github.com/jwh3times/Nearcited/compare/v1.7.105...v1.7.106
[1.7.105]: https://github.com/jwh3times/Nearcited/compare/v1.7.104...v1.7.105
[1.7.104]: https://github.com/jwh3times/Nearcited/compare/v1.7.103...v1.7.104
[1.7.103]: https://github.com/jwh3times/Nearcited/compare/v1.7.102...v1.7.103
[1.7.102]: https://github.com/jwh3times/Nearcited/compare/v1.7.101...v1.7.102
[1.7.101]: https://github.com/jwh3times/Nearcited/compare/v1.7.100...v1.7.101
[1.7.100]: https://github.com/jwh3times/Nearcited/compare/v1.7.99...v1.7.100
[1.7.99]: https://github.com/jwh3times/Nearcited/compare/v1.7.98...v1.7.99
[1.7.98]: https://github.com/jwh3times/Nearcited/compare/v1.7.97...v1.7.98
[1.7.97]: https://github.com/jwh3times/Nearcited/compare/v1.7.96...v1.7.97
[1.7.96]: https://github.com/jwh3times/Nearcited/compare/v1.7.95...v1.7.96
[1.7.95]: https://github.com/jwh3times/Nearcited/compare/v1.7.94...v1.7.95
[1.7.94]: https://github.com/jwh3times/Nearcited/compare/v1.7.93...v1.7.94
[1.7.93]: https://github.com/jwh3times/Nearcited/compare/v1.7.92...v1.7.93
[1.7.92]: https://github.com/jwh3times/Nearcited/compare/v1.7.91...v1.7.92
[1.7.91]: https://github.com/jwh3times/Nearcited/compare/v1.7.90...v1.7.91
[1.7.90]: https://github.com/jwh3times/Nearcited/compare/v1.7.89...v1.7.90
[1.7.89]: https://github.com/jwh3times/Nearcited/compare/v1.7.88...v1.7.89
[1.7.88]: https://github.com/jwh3times/Nearcited/compare/v1.7.87...v1.7.88
[1.7.87]: https://github.com/jwh3times/Nearcited/compare/v1.7.86...v1.7.87
[1.7.86]: https://github.com/jwh3times/Nearcited/compare/v1.7.85...v1.7.86
[1.7.85]: https://github.com/jwh3times/Nearcited/compare/v1.7.84...v1.7.85
[1.7.84]: https://github.com/jwh3times/Nearcited/compare/v1.7.83...v1.7.84
[1.7.83]: https://github.com/jwh3times/Nearcited/compare/v1.7.82...v1.7.83
[1.7.82]: https://github.com/jwh3times/Nearcited/compare/v1.7.81...v1.7.82
[1.7.81]: https://github.com/jwh3times/Nearcited/compare/v1.7.80...v1.7.81
[1.7.80]: https://github.com/jwh3times/Nearcited/compare/v1.7.79...v1.7.80
[1.7.79]: https://github.com/jwh3times/Nearcited/compare/v1.7.78...v1.7.79
[1.7.78]: https://github.com/jwh3times/Nearcited/compare/v1.7.77...v1.7.78
[1.7.77]: https://github.com/jwh3times/Nearcited/compare/v1.7.76...v1.7.77
[1.7.76]: https://github.com/jwh3times/Nearcited/compare/v1.7.75...v1.7.76
[1.7.75]: https://github.com/jwh3times/Nearcited/compare/v1.7.74...v1.7.75
[1.7.74]: https://github.com/jwh3times/Nearcited/compare/v1.7.73...v1.7.74
[1.7.73]: https://github.com/jwh3times/Nearcited/compare/v1.7.72...v1.7.73
[1.7.72]: https://github.com/jwh3times/Nearcited/compare/v1.7.71...v1.7.72
[1.7.71]: https://github.com/jwh3times/Nearcited/compare/v1.7.70...v1.7.71
[1.7.70]: https://github.com/jwh3times/Nearcited/compare/v1.7.69...v1.7.70
[1.7.69]: https://github.com/jwh3times/Nearcited/compare/v1.7.68...v1.7.69
[1.7.68]: https://github.com/jwh3times/Nearcited/compare/v1.7.67...v1.7.68
[1.7.67]: https://github.com/jwh3times/Nearcited/compare/v1.7.66...v1.7.67
[1.7.66]: https://github.com/jwh3times/Nearcited/compare/v1.7.65...v1.7.66
[1.7.65]: https://github.com/jwh3times/Nearcited/compare/v1.7.64...v1.7.65
[1.7.64]: https://github.com/jwh3times/Nearcited/compare/v1.7.63...v1.7.64
[1.7.63]: https://github.com/jwh3times/Nearcited/compare/v1.7.62...v1.7.63
[1.7.62]: https://github.com/jwh3times/Nearcited/compare/v1.7.61...v1.7.62
[1.7.61]: https://github.com/jwh3times/Nearcited/compare/v1.7.60...v1.7.61
[1.7.60]: https://github.com/jwh3times/Nearcited/compare/v1.7.59...v1.7.60
[1.7.59]: https://github.com/jwh3times/Nearcited/compare/v1.7.58...v1.7.59
[1.7.58]: https://github.com/jwh3times/Nearcited/compare/v1.7.57...v1.7.58
[1.7.57]: https://github.com/jwh3times/Nearcited/compare/v1.7.56...v1.7.57
[1.7.56]: https://github.com/jwh3times/Nearcited/compare/v1.7.55...v1.7.56
[1.7.55]: https://github.com/jwh3times/Nearcited/compare/v1.7.54...v1.7.55
[1.7.54]: https://github.com/jwh3times/Nearcited/compare/v1.7.53...v1.7.54
[1.7.53]: https://github.com/jwh3times/Nearcited/compare/v1.7.52...v1.7.53
[1.7.52]: https://github.com/jwh3times/Nearcited/compare/v1.7.51...v1.7.52
[1.7.51]: https://github.com/jwh3times/Nearcited/compare/v1.7.50...v1.7.51
[1.7.50]: https://github.com/jwh3times/Nearcited/compare/v1.7.49...v1.7.50
[1.7.49]: https://github.com/jwh3times/Nearcited/compare/v1.7.48...v1.7.49
[1.7.48]: https://github.com/jwh3times/Nearcited/compare/v1.7.47...v1.7.48
[1.7.47]: https://github.com/jwh3times/Nearcited/compare/v1.7.46...v1.7.47
[1.7.46]: https://github.com/jwh3times/Nearcited/compare/v1.7.45...v1.7.46
[1.7.45]: https://github.com/jwh3times/Nearcited/compare/v1.7.44...v1.7.45
[1.7.44]: https://github.com/jwh3times/Nearcited/compare/v1.7.43...v1.7.44
[1.7.43]: https://github.com/jwh3times/Nearcited/compare/v1.7.42...v1.7.43
[1.7.42]: https://github.com/jwh3times/Nearcited/compare/v1.7.41...v1.7.42
[1.7.41]: https://github.com/jwh3times/Nearcited/compare/v1.7.40...v1.7.41
[1.7.40]: https://github.com/jwh3times/Nearcited/compare/v1.7.39...v1.7.40
[1.7.39]: https://github.com/jwh3times/Nearcited/compare/v1.7.38...v1.7.39
[1.7.38]: https://github.com/jwh3times/Nearcited/compare/v1.7.37...v1.7.38
[1.7.37]: https://github.com/jwh3times/Nearcited/compare/v1.7.36...v1.7.37
[1.7.36]: https://github.com/jwh3times/Nearcited/compare/v1.7.35...v1.7.36
[1.7.35]: https://github.com/jwh3times/Nearcited/compare/v1.7.34...v1.7.35
[1.7.34]: https://github.com/jwh3times/Nearcited/compare/v1.7.33...v1.7.34
[1.7.33]: https://github.com/jwh3times/Nearcited/compare/v1.7.32...v1.7.33
[1.7.32]: https://github.com/jwh3times/Nearcited/compare/v1.7.31...v1.7.32
[1.7.31]: https://github.com/jwh3times/Nearcited/compare/v1.7.30...v1.7.31
[1.7.30]: https://github.com/jwh3times/Nearcited/compare/v1.7.29...v1.7.30
[1.7.29]: https://github.com/jwh3times/Nearcited/compare/v1.7.28...v1.7.29
[1.7.28]: https://github.com/jwh3times/Nearcited/compare/v1.7.27...v1.7.28
[1.7.27]: https://github.com/jwh3times/Nearcited/compare/v1.7.26...v1.7.27
[1.7.26]: https://github.com/jwh3times/Nearcited/compare/v1.7.25...v1.7.26
[1.7.25]: https://github.com/jwh3times/Nearcited/compare/v1.7.24...v1.7.25
[1.7.24]: https://github.com/jwh3times/Nearcited/compare/v1.7.23...v1.7.24
[1.7.23]: https://github.com/jwh3times/Nearcited/compare/v1.7.22...v1.7.23
[1.7.22]: https://github.com/jwh3times/Nearcited/compare/v1.7.21...v1.7.22
[1.7.21]: https://github.com/jwh3times/Nearcited/compare/v1.7.20...v1.7.21
[1.7.20]: https://github.com/jwh3times/Nearcited/compare/v1.7.19...v1.7.20
[1.7.19]: https://github.com/jwh3times/Nearcited/compare/v1.7.18...v1.7.19
[1.7.18]: https://github.com/jwh3times/Nearcited/compare/v1.7.17...v1.7.18
[1.7.17]: https://github.com/jwh3times/Nearcited/compare/v1.7.16...v1.7.17
[1.7.16]: https://github.com/jwh3times/Nearcited/compare/v1.7.15...v1.7.16
[1.7.15]: https://github.com/jwh3times/Nearcited/compare/v1.7.14...v1.7.15
[1.7.14]: https://github.com/jwh3times/Nearcited/compare/v1.7.13...v1.7.14
[1.7.13]: https://github.com/jwh3times/Nearcited/compare/v1.7.12...v1.7.13
[1.7.12]: https://github.com/jwh3times/Nearcited/compare/v1.7.11...v1.7.12
[1.7.11]: https://github.com/jwh3times/Nearcited/compare/v1.7.10...v1.7.11
[1.7.10]: https://github.com/jwh3times/Nearcited/compare/v1.7.9...v1.7.10
[1.7.9]: https://github.com/jwh3times/Nearcited/compare/v1.7.8...v1.7.9
[1.7.8]: https://github.com/jwh3times/Nearcited/compare/v1.7.7...v1.7.8
[1.7.7]: https://github.com/jwh3times/Nearcited/compare/v1.7.6...v1.7.7
[1.7.6]: https://github.com/jwh3times/Nearcited/compare/v1.7.5...v1.7.6
[1.7.5]: https://github.com/jwh3times/Nearcited/compare/v1.7.4...v1.7.5
[1.7.4]: https://github.com/jwh3times/Nearcited/compare/v1.7.3...v1.7.4
[1.7.3]: https://github.com/jwh3times/Nearcited/compare/v1.7.2...v1.7.3
[1.7.2]: https://github.com/jwh3times/Nearcited/compare/v1.7.1...v1.7.2
[1.7.1]: https://github.com/jwh3times/Nearcited/compare/v1.7.0...v1.7.1
[1.7.0]: https://github.com/jwh3times/Nearcited/compare/v1.6.2...v1.7.0
[1.6.2]: https://github.com/jwh3times/Nearcited/compare/v1.6.1...v1.6.2
[1.6.1]: https://github.com/jwh3times/Nearcited/compare/v1.6.0...v1.6.1
[1.6.0]: https://github.com/jwh3times/Nearcited/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/jwh3times/Nearcited/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/jwh3times/Nearcited/compare/v1.3.3...v1.4.0
[1.3.3]: https://github.com/jwh3times/Nearcited/compare/v1.3.2...v1.3.3
[1.3.2]: https://github.com/jwh3times/Nearcited/compare/v1.3.1...v1.3.2
[1.3.1]: https://github.com/jwh3times/Nearcited/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/jwh3times/Nearcited/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/jwh3times/Nearcited/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/jwh3times/Nearcited/compare/v1.0.5...v1.1.0
[1.0.5]: https://github.com/jwh3times/Nearcited/compare/v1.0.4...v1.0.5
[1.0.4]: https://github.com/jwh3times/Nearcited/compare/v1.0.3...v1.0.4
[1.0.3]: https://github.com/jwh3times/Nearcited/compare/v1.0.2...v1.0.3
[1.0.2]: https://github.com/jwh3times/Nearcited/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/jwh3times/Nearcited/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/jwh3times/Nearcited/releases/tag/v1.0.0
