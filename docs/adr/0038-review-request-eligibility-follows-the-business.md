---
status: accepted
---

# Review request eligibility follows the business

The receipt workflow checks a category when a location turns on review requests. An
empty category can pass, a later change can go unnoticed, and a new account can lose the
old account's restrictions. For [automated review requests](0036-a-review-request-needs-two-decisions.md),
verify the business and its eligibility before activation and keep checking both.

## Which businesses qualify

For the pilot, review each business manually. Start with plumbing, electrical and HVAC
services, landscaping, cleaning, auto repair and detailing, restaurants and cafés, general
home maintenance and ordinary retail. A missing, ambiguous or unfamiliar category requires
manual review before activation. The pilot still covers one North Carolina business.

Exclude medical, dental, mental health, substance-use treatment, legal, financial advice,
accounting, tax preparation, insurance, veterinary, funeral and bereavement services,
childcare, services primarily for minors, shelters and other sensitive customer
relationships until separately cleared. This restriction applies to automated requests.
Other features, including direct review links where permitted, remain available.

## Identity and authority

Verify the legal name, a valid postal address authorized for display, the business and
reply email addresses, control of the website or listing, and the owner's authority.
Keep a restricted identity record so a new account for the same business inherits
existing suspensions and [customer opt-outs](0037-consent-evidence-outlives-the-customer-contact.md).
Refer uncertain matches and ownership changes for manual review. A match never grants
access to an earlier account's customer records. Counsel must confirm the basis and
duration of retention before this record survives account closure.

An authorized owner must explicitly accept a separate, versioned merchant agreement.
Record who accepted which version and when. Require renewed acceptance for material
changes. Cover permission and lawful sharing, confidential industries, neutral solicitation
and incentives, privacy requests and withdrawals, processing responsibilities, suspension
and termination. Agreement acceptance cannot replace the customer's choice.

## Ongoing checks and enforcement

Recheck eligibility when relevant business details change, when an invitation is issued
and immediately before sending. Pause invitations and automated delivery if eligibility
becomes uncertain. Keep cancellation, opt-out and privacy services available.

| Evidence | Response |
| --- | --- |
| Missing or expired verification | Pause until verification succeeds. |
| Suspicious invitation volume | Limit the rate and investigate. |
| Unusual exclusion patterns | Flag for review. |
| Complaint or bounce rates approaching provider limits | Pause sending. |
| Fabricated consent or deliberate manipulation of reviews | Suspend immediately. |
| Repeated confirmed abuse | End the business's access to automated review requests. |

Preserve the evidence supporting each decision under the applicable retention rules and
provide a documented appeal process. A plan allowance or standing permission cannot
override a suspension. This decision describes the target behavior before rollout.

## Appeals and renewal

Tell the business why it was suspended, what it needs to correct and how to submit
evidence. The operator reviews the appeal, aims to respond within five business days and
records the decision to reinstate or reject. Neither a plan change nor opening a new
account restores access automatically.

Reverify business identity annually. Renew the merchant agreement annually and after
material changes. Recheck the reply address, postal address and category annually and
whenever they change. Monitor delivery safeguards continuously and review compliance
internally each quarter. These are operating targets subject to counsel's review.

Notify owners when verification or agreement renewal is due, access is suspended or
restored, complaint or bounce rates become concerning, suspicious activity requires
attention, delivery capacity runs out or a privacy obligation needs their help. Include
only the customer information necessary for the owner to act.
