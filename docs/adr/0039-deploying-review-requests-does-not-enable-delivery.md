---
status: accepted
---

# Deploying review requests does not enable delivery

A plan allowance can reach existing organizations as soon as a migration runs. It says
nothing about whether a particular business is eligible or whether we can act on a
complaint. Deploy the safeguards with real sending off by default. Authorize the pilot
separately and make general availability a later, explicit release decision.

## Activation

Show progress and let the business resume setup where it left off. In order:

1. Verify [business identity and eligibility](0038-review-request-eligibility-follows-the-business.md).
2. Verify the reply mailbox and the postal address authorized for display.
3. Confirm the business's Google review destination.
4. Have the authorized owner accept the merchant agreement.
5. Preview the consent page and both the verification and review emails.
6. Complete a controlled test.
7. Obtain activation approval.

Use fixed wording. Only verified business information, the approved destination and
required links vary. Material wording changes require renewed merchant approval.

## Customer wording for counsel to review

The following is the agreed draft for the pilot. Legal review remains outstanding.
Give the two choices equal prominence on the [consent page](0036-a-review-request-needs-two-decisions.md).

> **Would you like to leave a review?**
>
> Your feedback is optional. We welcome honest reviews, positive or negative. Your choice
> will not affect your purchase or service.
>
> **Leave a review now**
>
> **Email me a review link tomorrow**

For email, show two separate unchecked boxes, the verification notice and a privacy link.
Local time refers to the business location.

> ☐ I agree to receive one review request from [Business] through Nearcited tomorrow
> morning at 10 a.m. local time. I can cancel before it is sent.
>
> ☐ I am at least 18 years old and live in North Carolina.
>
> We will email you a verification code first.
>
> [Privacy]

Show this short notice beside the privacy link. Before publication, verify the wording
against actual deletion behavior and explain provider retention separately.

> Nearcited processes your email address on behalf of [Business] to verify your address
> and send the review request you choose. We delete your readable address within 24 hours
> after our email provider accepts the review request for sending. We retain limited
> records of your permission and communication
> preferences. You can cancel or manage your privacy choices at any time.

The review email subject is “Would you review [Business] on Google?”

> You requested this email after your recent visit to [Business].
>
> We welcome your honest feedback, positive or negative. Leaving a review is completely optional.
>
> [Leave a review]
>
> Nearcited sent this review solicitation on behalf of [Business]. Replies go directly to [Business].
>
> [Valid postal address]
>
> [Unsubscribe from review requests] · [Stop all marketing emails from this business] · [Privacy]

Offer the broader marketing option only after verifying the merchant's suppression
process. Stop Nearcited review requests immediately, securely relay the broader choice
to the business and require confirmation of completion. Until then, show the external
request as pending. Suspend sending for a merchant that fails to comply.

Keep the [optional attribution question](0033-a-found-answer-is-counted-on-the-way-to-the-review-form.md)
with an equally prominent way to skip it. Every choice goes to the same form.

## When sending must stop

Withhold delivery if consent checks, merchant verification, suppression or unsubscribe
checks, bounce and complaint processing, required sender configuration or applicable
release authorization are unavailable. The current sender can be configured without
the webhook secret. Verify that delivery reports actually reach suppression before
allowing real sends. Cancellations, withdrawals and
[privacy requests](0037-consent-evidence-outlives-the-customer-contact.md) remain available
while sending is paused.

The operator can suspend automated review invitations for a location, an organization
or the whole service. Record the reason and time. Require explicit authorization to
resume. Keep these stops separate from a plan pause that can lift automatically.
On a compliance suspension, permanently cancel affected pending requests and release
their reservations. Reinstatement requires fresh transactions and consent for new sends.
An ordinary infrastructure interruption may recover within the original send window.
Never replay a message already handed off.

## Reserve capacity and avoid duplicate delivery

Check capacity before offering email. If it is unavailable, offer the immediate review
only. Reserve one place when verification succeeds. Release the reservation on cancellation,
decline or expiry. Use the location's time zone to schedule delivery and the
[UTC month](0012-a-plans-allowances-are-one-set.md) of that scheduled time to reserve
capacity. A December 31 transaction scheduled for January 1 uses January's allowance
from the outset. Never roll an unused December approval into January.

Provider acceptance starts duplicate protection and the address deletion clock. Record
the provider's message identifier so delivery can be reconciled without retaining the
address. Keep the reservation until a final outcome or the 24-hour reconciliation limit.
Only confirmation that the recipient's mail server accepted the message consumes the
reservation as usage. Count it once, regardless of opens or reviews. Verification emails
do not consume the allowance.

Release the reservation without usage on definitive failure or an unconfirmed outcome
at 24 hours. Keep duplicate protection for uncertain sends. Never resend an unconfirmed
request. A late confirmation updates delivery history without charging the allowance.
Alert the operator if unresolved deliveries become frequent.

Losing the provider's response does not tell us whether the email went out. Prefer a
missed request to a duplicate. Keep the same delivery identifier across attempts and
reconcile uncertain outcomes before retrying. Permit at most three attempts in total,
including the first. Retry only a confirmed temporary failure before acceptance within
the original delivery window, repeating the safeguards each time.
The merchant cannot force another delivery.

## Publication and monitoring

Correct existing disclosures about current features, account closure, connections,
billing and retention in a first release. Publish the review-request provisions in a
second release before collecting customer data for this feature. Preserve each version
of the terms and privacy policy and record acceptance where required.

Give the operator aggregate counts of active and suspended businesses, invitations,
verifications, deliveries, expiries and cancellations. Show bounce and complaint rates,
failed unsubscribes, prevented duplicates, privacy request deadlines, overdue deletions,
verification and agreement renewals, and emergency suspension controls. Keep customer
email addresses out of the dashboard and restrict operational records.

| Severity | Examples | Response |
| --- | --- | --- |
| Critical | Unauthorized or duplicate delivery, failed suppression, suspected breach | Alert the operator immediately and suspend sending. |
| High | Complaint processing failure, overdue deletion, abnormal delivery failures | Alert immediately and pause the affected workflow. |
| Advisory | Approaching limits, upcoming renewal, unusual activity | Show on the dashboard and in the daily digest. |

## Evidence for expansion

Require documented counsel review of the final customer journey, merchant agreement,
privacy policy, terms, retention and provider restrictions before any real customer
delivery. Engineering and synthetic demonstrations can proceed beforehand. Require one
verified business at one location, controlled delivery tests and verified email
authentication before the first live pilot send. Run the pilot
for at least 30 days. Demonstrate opt-out and complaint handling, contact deletion and
a complete privacy request exercise. Require zero duplicate or unauthorized requests.
A critical safeguard failure pauses the pilot for investigation and retesting.

Only after successful validation and explicit operator approval may a separate release
grant general plan allowances. The business and per-request checks continue to apply.

Record each launch authorization with the release and approved legal document versions,
counsel review date and remaining restrictions, approved business and location, jurisdictions
and channels, compliance and incident test results, pilot limits, monitoring configuration,
emergency suspension test, approving operator and date. Expansion requires a separate
record for the new scope. Keep the evidence and actual authorization records private.
