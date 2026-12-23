---
status: accepted
---

# A privacy request is answered where it was filed

The privacy center records a customer's request by a keyed fingerprint of their mailbox, so we
hold no address to reply to. [0037](0037-consent-evidence-outlives-the-customer-contact.md) sets
targets for acknowledging and finishing each request. We had to choose between keeping an address
until the request closes and answering without one.

## Decision

The customer reads the acknowledgement, the answer, what we kept and why, and how to appeal on the
privacy center, after verifying the mailbox again. We keep no contact address for a request and
send nothing. The page says so when the request is filed.

Every answer is a fixed choice, so no free text can carry a customer's details into a record, a
log or another customer's page. The operator sees counts of what is held and never whose it is.
The database looks again as it closes a request, and refuses an answer its own records contradict.

The operator reads and works requests through functions that answer only the operator and record
each step in `operator_actions`, as in
[0005](0005-the-operator-changes-limits-through-one-function.md). That record gives each further
action a function of its own. Here one function takes every step, because the steps share a lock, an
order and the checks between them, and it still changes only what the step names. An owner is told only when the
operator records needing their help, and is given the business, a reference and, for a disputed
visit, its day.

Two terms are ours and wait on counsel with the targets in 0037: a customer may appeal once, within
60 days of the answer, and an appeal is answered within thirty days.

## Consequences

- A customer who never returns never sees the answer. Pushing one would need an address held for
  up to thirty days, with its own deletion and restore rules.
- A request sent to the privacy contact by email is not tracked here.
- Which records a request was about is kept with it until no appeal can be made, because an
  invitation cannot be traced to a mailbox once its link has expired.
- An answer cannot cover everything. A consent record leads back to a mailbox only while its links
  work, or for twelve months after its review request was sent. A bounce, a spam report and a
  legacy repeat check may come from another business. The page says both to everyone in the same
  words, since saying them only where they applied would reveal what they protect.
- A restore loses requests filed and steps taken after the backup. A request the backup holds
  keeps its first deadlines, so its delay shows.
