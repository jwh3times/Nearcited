---
status: accepted
---

# A restore ends what a customer may have withdrawn

[0037](0037-consent-evidence-outlives-the-customer-contact.md) says when a customer's address is
deleted. A database backup keeps what was deleted until the backup itself expires, so restoring one
brings back addresses, and requests their customers have since cancelled or stopped. The restored
rows look like valid consent, and nothing in the database says how old they are.

**After a restore, every review request not yet sent ends and every readable address is deleted
before the service runs.** `end_reviews_after_restore()` does both, and only the database's owner can
call it. The customer alone can ask again. The requests end as out of date, never as cancelled,
which would record a choice the customer did not make.

**Each address also carries the fixed time it is deleted at the latest.** It is set when the address
is stored and never worked out from when a cleanup last ran, so a missed cleanup or a restored copy
does not extend it, and the first cleanup after a restore deletes every one already past its time.

**A hold keeps evidence and nothing else.** A documented case can keep a consent record, or the
record that a customer lifted their own stop. It never keeps a readable address, a duplicate check
or a record kept for another purpose.

## Considered options

- **Detect the restore and do this unasked**, from a gap in a heartbeat or a change of the database's
  timeline. Rejected: an outage looks the same as a restore, and a missed detection is silent.
- **Keep requests whose customers did not withdraw.** Rejected: the withdrawals are what the restore
  lost, so nobody can tell which those are.

## Consequences

What happened after the backup is lost with it: opt-outs, bounces, complaints, and who was already
asked. Bounces and complaints can be read again from the email provider. The rest cannot be rebuilt,
so review requests stay off for the businesses affected until the owner is satisfied that nobody who
opted out, or was asked, would be asked again.
