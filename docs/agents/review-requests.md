# Receipts, review requests and found answers

The project rules for receipts and customer contacts, review requests and opt-outs, and the
found answers counted on the way to the review form. `AGENTS.md` "Rules" points here, and
these bind as its own do: read this file before changing anything in this area.

- **Reject forwarded receipts before reading headers.** The Worker's `email` handler refuses
  every inbound message. Keep live receipt setup and delivery disabled even with sender credentials
  and a plan allowance. The historical parser runs in synthetic tests only. Generated contacts
  use `receive_receipt()`, which only the worker calls. A receipt from a sender no owner or admin
  confirmed is held, and deleted after seven days; `confirm_receipt_sender()` and
  `decline_receipt_sender()` answer an owner or admin and no one else, the operator included.
  Nothing readable about a customer outlives its use. `forget_asked_contact` deletes a contact as
  its request is done, declined or lapses. `drop_spent_contacts()`, which only the worker calls,
  deletes a failed or never-asked one once the week after the job is over. When a location's review
  requests are turned off, paused or removed, `stop_review_requests` deletes every contact of the
  location at once and lapses its requests still waiting (`turned_off`). A request that already took
  from the month is left to `finish_action()`. `forget_masked_contact` takes the masked address out
  of the action's summary however the contact went. Keep all of it, and keep the fingerprints when a
  contact goes.
  `customer_contacts.address` is granted to no API role: every member and the operator read
  `masked` and the day, no route or wire type carries the address, and `export_organization()`
  leaves contacts out (`docs/adr/0031-a-customer-contact-is-read-only-by-the-worker.md`). Keep the
  column ungranted, select contacts by named columns, and log nothing of a message but what became
  of it. A test organization and a deployment on sample data receive nothing: their receipts are
  made up when the review requests sync (`sampleReceipts`), kept as `sample_data`. Only the worker
  proposes a review request from a contact (`propose_review_request()`) in simulations.
  No deployment sends a review request. Whom an
  organization asked, who opted out of it, and which addresses bounced hard or complained, which no
  organization asks again, are kept only as a keyed fingerprint of the address (`asked_addresses`,
  `opted_out_addresses`, `stopped_addresses`, which no API role reads), never the address. An
  opt-out (`/api/opt-out/:token`) and the provider's report of a bounce or a complaint
  (`/api/resend/webhook`) arrive with no sign-in: the route checks the link's signature or the
  provider's first, then waits for the anonymous client's write-only `record_review_stop()`
  with a separate capability. Keep only its digest in the owner-managed `review_stop_config`
  table. No API role may read or write the table directly. Return 503 if storage fails.
  Keep the worker's legacy queue
  consumer for earlier messages. The synthetic verification link also supports explicit
  cancellation at `POST /api/opt-out/:token/cancel`. Bind a verification link's business stop
  to the verified identity. Only legacy links use the whole organization. A GET never changes
  a choice. The webhook
  reads a recipient's address only to fingerprint it, and keeps and logs none.
  Reconcile signed delivery events through that same write-only capability using the
  action and provider message IDs. A delivery report needs no address. Only test
  organizations with a recorded synthetic handoff qualify. A report never queues a retry.
- **Give every readable address a fixed deadline.** A verification address lives only in
  `review_addresses`, with the moment it goes (`delete_at`), and only `@example.test` ones are
  accepted. Delete it in the transaction that ends its use, and let the sweep catch the rest: keep
  `dropReviewAddresses()` first in every scheduled run, every five minutes, in a transaction of its
  own. Return it from nothing but the
  winning handoff. Put no address or mask in an action's `failure`, a log line, a download or an
  error the database raises. A new way for a request to end, for a location to stop or for a
  business review to stop standing deletes the address too, with a test. Dispute evidence, duplicate checks, stops and business restrictions are
  separate records with their own terms: a hold on one never keeps another, or a readable address.
  Never revive an ended request, including after a restore
  (`docs/adr/0040-a-restore-ends-what-a-customer-may-have-withdrawn.md`).
- **Never edit a consent wording a customer has seen.** Add a version in
  `apps/api/src/review-verification.ts`, and keep the earlier ones for disputes. The consent page,
  both emails and the owner's previews are made from `packages/shared/src/customer-wording.ts` and
  `reviewInvitation`. Write none of their words anywhere else. A material change to any of them
  takes a new `CUSTOMER_WORDING_VERSION` and a migration that retires owners' earlier approvals
  (`docs/architecture.md`, "Automated review setup").
- **Publish no legal wording without counsel's documented approval.** A draft stays out of
  `PRIVACY_VERSIONS` until it has both its days, and only `/operator/legal-drafts` shows it
  (`docs/architecture.md`, "Publishing a policy version"). Never fill in an approval day the owner
  has not given you.
- **Keep marketing stops synthetic and independent.** Offer the broader stop only in mock
  mode with a verified merchant route and matching sample customer. Commit the business
  review stop first and keep it usable on its own. Require the stop capability for both
  marketing functions and the merchant's own secret for pickup and updates. Relay only
  opaque IDs. Keep the customer status pending until that merchant confirms completion.
  Suspend sample delivery for the business on failure or timeout. Never revive lapsed
  requests or restore verification on completion.
- **Install the privacy center on no deployment.** `/api/privacy-center` takes a form only where a
  synthetic exercise passes a `PrivacyCenter` (`AppDeps.privacy`) on mock data. Anywhere else GET
  names the privacy contact and collects nothing, and POST is 404. It calls `privacy_record()`
  (`privacy_center()` with each request's answer), which answers only the worker, and `AGENTS.md` keeps the worker's access off request paths, so
  serving it live needs that decided first. Show nothing before a code proves control of the
  mailbox, answer alike whether or not a mailbox or business is on file, and limit what follows to
  that mailbox at the one business named. Match a website, and name a business, only from details
  whose review is current. Keep, echo and log no address or fingerprint: `privacy_requests` holds
  no words of the customer's and no API role reads it. Resubscribing takes its own confirmed form
  and lifts one business's stop, with an `opted_out_addresses` row only where that covers this
  business alone; where it covers more, lift nothing. It never touches `stopped_addresses`,
  `asked_addresses`, consent evidence or a marketing stop, and never revives or makes a request. A
  new wording takes a new version, and every earlier one is kept. Take the mailbox's lock before
  recording or lifting an opt-out. The links in emails keep working without a code.
- **A privacy request is answered on the page it was filed on, from fixed choices**
  (`docs/adr/0041-a-privacy-request-is-answered-where-it-was-filed.md`). Keep no contact address for
  one and send nothing. Only the operator works a request, one step at a time through
  `operator_privacy_step()`, which records each in `operator_actions` without a mailbox, a
  fingerprint or free text. Show the operator counts of what is held, never whose it is. The
  database looks again as a request closes, and refuses an answer its records contradict: do not
  let a caller report the result instead. Only what the mailbox had when it asked is touched, never
  a later choice, and nothing about another business is counted or shown. What the lookup cannot
  cover is said to every customer in the same words, never only where it applies. An owner is told only of
  a request the operator marked as needing them. A deadline once passed never moves later, and an
  open suspected breach holds the request open. A new exception, reason or party is a new value in
  the schema, the table's check and the page's wording together.
- **Only the operator lifts a suspension** (`docs/adr/0042-only-the-operator-lifts-a-suspension.md`).
  `review_suspended()` is the one check. Anything new that offers, approves, queues, sends or tries
  a review request again asks it, directly or through `merchant_renewal_at()`, and what rests on an
  invitation passes the time it was issued, so one made before a reinstatement stays without email.
  Nothing else lifts one: not a plan, a verification, a new account, a deployment or a restore, which
  suspends the whole service. Never gate a stop, a delivery report, a privacy request or the way to
  the review form on it. Suspend, reinstate and turn an appeal down only through
  `operator_review_suspension()`, from fixed reasons. The one exception is a critical incident, which
  suspends every business through `open_review_incident()`. Lift none while the incident that made it
  is open, and one that ended access (`final`) only as `in_error`. An owner's appeal is their own words: refuse an
  email address in it, and put it in no log, error or `operator_actions` row. Tell an owner nothing
  about a suspension made against another account but that the business is restricted. A new reason is
  a new value in the schema, the table's check and the page's wording together.
- **A failed safeguard stops requests by itself**
  (`docs/adr/0043-a-failed-safeguard-stops-review-requests-by-itself.md`). The database finds the
  fault and stops requests; the Worker only tells, in `apps/api/src/review-monitor.ts`. Never make a
  stop wait for an email. Anything new that offers or hands over a request asks `review_paused()`
  as well as `review_suspended()`, and a new check at the handoff goes in `review_handoff_fault()`
  too, worded apart from the first one so the same mistake can't pass both. A critical kind always
  covers every business. A pause cancels nothing. An incident keeps references to requests, shown
  only to the recorded `look`, and never a name, an address or what was found. Its alert, digest,
  log line and `operator_actions` row name no business. Locks are taken in one order: organizations
  by their ID, then the incidents' lock, then the suspension of the whole service. What will end
  requests everywhere calls `lock_review_organizations()` first. It closes only through
  `operator_review_incident()`, which looks for the fault again. Advice stops nothing. A new kind is
  a new value in the schema, the table's check, the page's wording and the alert's together, and a
  critical one is in both `CRITICAL_INCIDENTS` and `critical_incident()`.
- **A found answer is counted by the worker, once a request, and nothing rests on it.** A review
  request's link to the review form is the product's, `/r/<token>`, signed under a key of its own,
  carrying the request's action, the form and the business's name, and never the address
  (`docs/adr/0033-a-found-answer-is-counted-on-the-way-to-the-review-form.md`). Its route has no
  sign-in and reads nothing: it checks the signature, makes the page from the link alone, queues
  the worker and sends every tap on to the form the link carries, and a link it did not sign gets
  the same page whatever is wrong with it. The page has no script, cookie or image, nothing of
  Nearcited's, no box to type in, and the way past the question with the answers' weight. Only the
  worker counts, through `record_found_answer()` and `record_found_opened()`, which only it calls:
  the first answer for a request and no later one (`found_answered`, which no API role reads), for
  the location by month and answer in `found_answers`, and nothing about who answered. The
  deployment's opens and go-ons are in `found_question_counts`, which only the operator reads. Never
  add the answers to `visits` or show their sum, and work no score, alert, task, report or bill out
  of them: anyone holding a link can tap anything. A request that went to nobody, for a test
  organization or on sample data, gets a made-up answer (`sampleFoundAnswer`), kept as
  `sample_data`. The token's format keeps working for as long as an email holding it may be opened:
  a new one takes a new version, and every earlier one is still read. Only requests the product
  sends carry the question; the request to send and the code to print keep the form's own link.
