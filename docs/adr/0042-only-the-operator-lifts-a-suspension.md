---
status: accepted
---

# Only the operator lifts a suspension

The operator must be able to stop review requests at once, at one location, one organization or
everywhere, for a breach of the terms or an incident. A business can change its plan, verify again,
open another account or be restored from a backup, and none of that may start its requests again.

## Decision

**A suspension is a record of its own, and everything that could send asks about it.** It does not
change the business's verification, plan or connections, so changing those cannot lift it.
`merchant_renewal_at()` answers `restricted` while one is in force, which setup, offers, approval
and the handoff already read. New invitations and the older path from copied receipts ask directly.

**It follows the verified business.** A suspended location or organization also stops the same
verified business under another account, and a location added again. Once a suspended location is
removed, one added since counts as it until the operator verifies it as another business. Where the
suspended location was never verified, nothing can tell the two apart, so one added since counts as
it until the suspension is lifted. A business that somebody only claimed to be is not reached, so a
false claim cannot stop someone else, and nor is a shop the organization gave up that another
account already runs. What was there is recorded with the suspension and never worked out from a
location's own dates, which its members can write. The other account learns that its business is
restricted and nothing more, and writes to support.

**What was waiting ends for good.** Suspending cancels every request not yet handed over, gives its
place back and deletes the address, in one transaction. A request already handed over is settled by
the provider's reports as before and never sent again. Customers' stops, consent evidence, privacy
requests and links straight to the review form are not touched.

**Lifting it is the operator's dated decision, and starts nothing.** An invitation made before that
moment never offers the email again. Only a new transaction, with a new choice by the customer, does.

**An owner is told why and can appeal in the app**, with an answer due in five business days. The
operator's reasons are fixed choices, so no record carries words about a customer. The appeal is the
owner's own words, refused with an email address in it, and is kept out of logs and out of
`operator_actions`. An appeal turned down can be made again with new evidence.

**A restore suspends the whole service.** The backup may be older than a suspension and cannot say
so. `end_reviews_after_restore()` therefore leaves a suspension that the operator lifts once
satisfied, which puts [0040](0040-a-restore-ends-what-a-customer-may-have-withdrawn.md)'s "review
requests stay off" in the database.

As in [0041](0041-a-privacy-request-is-answered-where-it-was-filed.md), one function takes the
operator's steps, because they share a lock and an order.

## Considered options

- **Deny the business's verification instead.** Rejected: a new review replaces it, it cannot cover
  an organization or the service, and it would end the match the privacy center relies on.
- **Keep waiting requests and send them after reinstatement.** Rejected: the customer agreed to one
  email on one morning.
- **Email the owner.** Rejected for now: the notice, the appeal and the answer stay in one place.

## Consequences

- A suspension goes with its organization when the account closes. Keeping it longer needs the
  separate authority `business_holds` records. Without that, a business that returns still starts
  unverified, and the operator decides again.
- An owner who does not open the app does not see the notice.
- A restore can lose a suspension's record and its appeals. The operator suspends again before
  lifting the service's.
