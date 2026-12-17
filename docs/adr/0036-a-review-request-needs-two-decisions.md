---
status: accepted
---

# A review request needs two decisions

The business can tell us a job finished and approve a request. Only the customer can say
whether they want that email. A receipt from a confirmed sender tells us who sent the receipt.
It supplies no evidence of the customer's choice.

**Customer consent covers one review request for one purchase or completed job.** The business must
also authorize the action through group approval or applicable
[standing permission](0025-standing-permission-is-checked-where-an-action-is-approved-and-carried-out.md).
Apply [the same rule to every customer](0011-the-product-does-the-work-and-the-owner-approves.md)
by offering the choice without regard to the rating expected. Only consenting customers are
eligible. Keep the existing limit of one request from the business in twelve months, across
locations, with no reminder.

**A checkout choice cannot undo an opt-out.** A returning customer may agree to a request
without realizing they previously stopped all requests from the business. Keep the stop until
they deliberately resubscribe in a separate step. Resubscribing alone grants no permission for
a particular purchase. The [product-wide stops](0031-a-customer-contact-is-read-only-by-the-worker.md)
for hard bounces and complaints still apply.

## How customers choose

Start with a consent page hosted by Nearcited so a business can offer the choice without
building a checkout integration. Later, a checkout integration may offer the same choice.
The page gives equal prominence to two paths:

- **Leave a review now** goes straight to the review form without collecting an email
  address, recording consent or scheduling a message.
- **Email me a review link tomorrow** lets the customer enter their own address and
  explicitly choose delivery at 10 a.m. the morning after the job, in the location's
  time zone. Send one request and no reminders.

The existing permanent printed code still goes directly to the review site. A business
can generate a unique review invitation in one tap for each completed purchase or job,
without entering any customer information. It can show the QR code or share the link.
This ties the invitation to the transaction the business declares. A copy can still be
shared, so possession alone cannot establish who made the purchase.

## Verification and timing

For the email option in the pilot, the customer declares that they are at least 18 and
live in North Carolina. The declaration is subject to counsel's review. The customer
enters their address, explicitly requests an email verification code and enters the code
on the consent page.

The usual flow sends one requested code and, if eligible and approved, one review request.
The code establishes access to the inbox only. Keep it free of any request for a review.
Only the customer can ask for another code. The one-request limit and the ban on reminders
still hold.

For each invitation, allow at most three verification emails including the first, at least
60 seconds apart, and one successful verification. Codes last ten minutes. Limit incorrect
attempts to five. Delete an unverified address within 15 minutes of the last permitted
attempt or by midnight on the transaction day, whichever comes first. Limit attempts
across addresses, locations and network sources too, with bot protection for suspicious
activity.

The email option expires at midnight ending the transaction day in the location's time
zone. The immediate review path stays available. Approval must be in place by 10 a.m.
the following morning. Allow 15 minutes from 10 a.m. for technical delays in handing
already approved requests to the provider. Lapse anything still unsent when the window
closes. The existing workflow can defer a late approval to another morning, which would
break the promise made on the consent page.
Consent expires with the request. The business cannot reactivate it. A later transaction
requires a new invitation and fresh consent.

## Fair approval

An individual approval lets a business pick customers whose reviews it expects to like.
Instead, a member approves all eligible requests waiting at one location together.
An individual exclusion requires a documented, objective reason such as a cancelled
transaction, a duplicate purchase or an incorrect recipient.

Each request remains an action. Keep the existing threshold of three qualifying actions
approved as proposed and carried out before an owner or admin may grant standing
permission on a plan that includes it. That permission applies across the organization.
It covers every eligible new request and never waives consent or eligibility checks.

## The customer can stop a request

A secure link in the verification email offers two choices without an account or another
email. Cancelling stops just this pending request. Opting out stops this request and all
future review requests from the business across locations.

Record the choice immediately. The current queued opt-out alone can leave a send in flight
before the stop is recorded. Recheck consent, approval and eligibility immediately before
each handoff. If any check cannot be completed, do not send. Once the provider accepts a
message, recall cannot be guaranteed.

To resubscribe, the customer opens the privacy center, verifies control of their address,
identifies the business and explicitly confirms their choice. Lift only that business's
opt-out. Keep the twelve-month interval and any product-wide stop. Never revive a pending
request or send one as a result of resubscribing.

Keep [receipt routing](0032-receipts-arrive-as-subaddresses-of-one-mailbox.md) available
for future work. Exclude receipt-only intake for real businesses from the initial rollout.
Forwarding a receipt would disclose an address before the customer made a choice.

## First rollout

Keep automated email as a product feature. Start with one North Carolina business in a
non-sensitive industry, eligible adult customers in North Carolina and Google reviews only,
subject to platform clearance. Where the business cannot capture consent, keep the direct
review link and printed code available where solicitation is allowed.

This decision precedes implementation. The current receipt workflow has no customer consent
check. Keep automated requests off for real customers until the checks are in place and the
pilot is cleared.
