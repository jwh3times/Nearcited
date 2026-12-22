---
status: accepted
---

# Consent evidence outlives the customer contact

A customer may dispute a [review request](0036-a-review-request-needs-two-decisions.md)
after we no longer need their address. They may also expect an opt-out to hold when the
same business closes its account and returns. Those purposes need different records.

This decision changes the retention rules for review requests in
[0011](0011-the-product-does-the-work-and-the-owner-approves.md) and
[0031](0031-a-customer-contact-is-read-only-by-the-worker.md). Keep the rule that only
the worker reads a full address. The timing below holds for the simulated consent flow and for
the contacts of the older receipt flow.

## What remains and why

| Purpose | Decision |
| --- | --- |
| Verify an address | Delete an unverified address within 15 minutes of the last permitted attempt or at midnight ending the transaction day, whichever comes first. |
| Deliver a request | Delete the verified address on cancellation or expiry, or within 24 hours of provider acceptance even if delivery remains unconfirmed. Keep earlier cleanup when the location stops using requests. Remove masked copies from action history and exports at the same time. |
| Prevent repeat requests | Keep the address fingerprint for this check for twelve months from provider acceptance, across the business's locations. An unconfirmed outcome retains duplicate protection. |
| Resolve a dispute | Keep a restricted consent record with a keyed address fingerprint. The proposed term is three years, subject to counsel confirming it. Automatically delete expired evidence unless a documented legal hold applies. |
| Honor a stop | Subject to counsel confirming the retention basis, preserve the minimum opt-out record against the verified business identity across account closure and recreation. Keep hard bounces and complaints effective across businesses. |
| Report totals | Keep aggregate review statistics while the location exists. |

A consent record identifies the business, location, transaction and invitation. It records
the consent time, the exact version of the wording, verification outcome, age and residency
declarations, any withdrawal or cancellation, and delivery outcome. Keep the wording for
each version available for a dispute. Omit names, purchase details and permanent IP history.
A fingerprint can still match a supplied address. Restrict its use to the purpose for which
it was kept. Document provider retention separately.

Each readable address carries the fixed time it is deleted at the latest, so a missed or repeated
cleanup, or a restored copy, never extends it. A documented hold can keep a consent record or the
record of a resubscription, which are evidence. It never keeps a readable address, a duplicate check
or another purpose's record.

A backup keeps what was deleted until the backup itself expires. After a restore, end every request
not yet sent and delete every readable address before the service runs. Only the customer can give
consent again. Do not record those requests as cancelled, which would put a choice in the
customer's mouth.

Authorized business members may see verification status, consent date, approval status and
delivery outcome while the contact is active. Afterwards retain only the operational history
they need. Detailed evidence belongs in an authorized privacy process, outside ordinary
business views and downloads.

## Customer choices

Provide a public privacy center without requiring an account. Customers can cancel a pending
request, opt out, deliberately resubscribe, or request access, correction or deletion.
Verify control of the email address before disclosing information. Never reveal relationships
with unrelated businesses. Preserve the secure stop and cancellation paths in 0036 without
requiring another email.

Handle cancellation and opt-out immediately. Acknowledge privacy requests within two
business days. Aim to complete routine deletion within seven calendar days, routine access
and correction within fourteen, and complex requests within thirty. Escalate suspected
breaches immediately. These are internal targets. Meet any earlier applicable deadline.

## Consequences

Closing an organization currently removes its opt-outs. Preserving a customer's choice
requires recognizing the returning business independently of its account, without giving
the new account access to old customer records. This does not change the separate rule for
the owner's sign-in fingerprint in [0020](0020-the-worker-closes-an-account.md).
