---
status: accepted
---

# A failed safeguard stops review requests by itself

[0038](0038-review-request-eligibility-follows-the-business.md) and
[0039](0039-deploying-review-requests-does-not-enable-delivery.md) say which failures must alert the
operator and stop sending. A person reading a log does that too late, and a check that is broken
cannot be trusted to report itself.

## Decision

**The database finds the fault and stops requests, and the Worker only tells.** The handoff is
checked again after its own checks pass, in different words. If the second check disagrees, the
handoff is undone. A delivery report for an email nobody handed over, or for a second one, is caught
in the transaction that reads it. Everything else is looked for every five minutes, straight after
addresses are deleted. An email that cannot be sent delays the news and never the stop.

**A critical failure suspends every business. A high one pauses where it happened.** An email
nobody agreed to, a second one, a wrong recipient, a stop not honored or a suspected breach is our
fault and not the business's, so nothing shows that the next business is safe. The suspension is
the one from [0042](0042-only-the-operator-lifts-a-suspension.md), which cancels what waits for
good. A pause offers and hands over nothing and cancels nothing. A request goes out only if the
pause ends within its own window.

| Pauses | Found when | Where |
| --- | --- | --- |
| Reports not taken in | the Worker has no webhook secret, or no key the database accepts, and a request waits or went out in the last day | everyone |
| Overdue deletion | an address is ten minutes past its deadline, or a deletion request is past its due date | everyone, or the organization |
| Failing deliveries | three or more in 48 hours, and at least half, leaving out any confirmed later | the organization |
| Ineligible business | it has requests waiting | the location |
| Bounces and spam reports | at least two in 30 days, at three quarters of the email provider's limit | the organization, and everyone when the total is that high |
| Sensitive information | the operator reports it | the location, or everyone |

The provider's limits are 4% for bounces and 0.08% for spam reports
([Resend's acceptable use policy](https://resend.com/legal/acceptable-use)). At the pilot's volume
one spam report is already over that rate, so one alone is shown as concerning and two pause. A
customer's report counts once, however many businesses wrote to them.

**An incident ends only step by step, and the database looks again.** A critical one, or one about
sensitive information, needs the owner and counsel told, a decision on whether anyone must be
notified, and that done. Every one needs a fix and then a passing retest. It cannot be closed while
the fault can still be found. More of the same, found or reported, undoes the fix and the decision
about who must be notified. Its suspension cannot be lifted
while it is open. Each step is dated and recorded with who took it. The incident holds references
to requests, shown only to a recorded look, and what was found is written in a private file.

**Advice stops nothing.** Unusual volume, exclusions, rates at half the limit, unconfirmed
deliveries, used up capacity, renewals, late marketing stops and the quarterly review are worked out
when read, for the operator's page and one email a day. Owners see the ones about volume and rates.

**Volume is limited and a repeated breach is final.** A location makes at most 60 invitations an
hour and 200 a day. A suspension for consent, manipulation or abuse, after an earlier one was
confirmed, ends the business's access. The owner's correction confirms one, and so does turning
their appeal down. Only finding that it was an error lifts the last one. An owner is never told
that the earlier one was made against another account.

## Considered options

- **Suspend only the business where a critical failure appeared.** Rejected: the checks are shared.
- **Suspend for high failures too.** Rejected: that cancels requests customers asked for because our
  own cleanup ran late.
- **Count events in a table of their own.** Rejected: links, consents and actions already say what
  happened, and a second record could disagree.
- **A setting for the operator's address.** Rejected: `EMAIL_REPLY_TO` is already the one they read.

## Consequences

- The operator is told within five minutes, not at the instant. Requests have stopped by then. An
  alert that could not be emailed is logged again at every sweep and never marked as told.
- Counts cover locations that still exist. An incident outlives the account it was about, without
  its name.
- A wrong recipient and sensitive information cannot be detected. Somebody has to report them, with
  the request's reference where it is known.
- A webhook secret that is set but isn't the email provider's cannot be told apart from a quiet day.
  Its deliveries show as ones nobody can confirm. A test report has to be part of the pilot's setup.
- The thresholds are judgements made before any real delivery, to be looked at again in the pilot.
