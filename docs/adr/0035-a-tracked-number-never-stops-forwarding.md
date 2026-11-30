---
status: accepted
---

# A tracked number never stops forwarding, and the line still keeps nothing

[0011](0011-the-product-does-the-work-and-the-owner-approves.md) lists call tracking among the
work that costs money for each use, with a number a month on the plan. Issue #151 settled how a
location's tracked number is shown and what happens when it is no longer paid for. Two of those
answers go against what a reader would expect.

**Forwarding never stops while the product holds the number.** The allowance is minutes a month,
shared across the organization as
[0012](0012-a-plans-allowances-are-one-set.md) shares every number. But "at the number the work
stops" stops the **swap**, not the call. For the rest of the month the line shows the business's
own number to new visitors, and every call to the tracked number is still put through and counted.
When the plan stops including call tracking, or the location is removed or the account closes,
the swap stops at once. The number keeps forwarding for 90 days, with the date shown to the owner,
and is then released. If the plan includes it again within those 90 days, the same number is kept
and the swap resumes. A tracked number is something a caller may have saved, and one that goes
dead loses the business a customer it never knew it had, which is worse than anything the product
could save. The minutes past the allowance and through the 90 days are a cost the product absorbs,
never a charge to the owner.

**The swap holds only on the page an assistant sent the visitor to.** The line still keeps
nothing in the browser and sets no cookie. A visitor who goes on to another page of the site sees
the business's own number there, and a call they make from it is not counted. The location page
says the count runs low for that reason. The line asks for the tracked number only on a visit from
an assistant, through a read anyone holding the site key may make that answers with the number or
with nothing. So releasing a number, or reaching the allowance, needs no change to the business's
site.

## Considered options

- **Stop forwarding at the allowance, or when the plan ends.** Rejected for the reason above.
- **Remember the tracked number for the browser tab** (`sessionStorage`), so the swap holds on
  every page of the visit. Rejected. It counts more calls, but it breaks the line's promise to keep
  nothing in the browser, changes what `/privacy` says, and in some countries needs the visitor's
  consent.
- **Put the number in the pasted tag.** Rejected. The owner would have to paste the tag again
  whenever a number is assigned, changed or released, and a stale tag would keep showing a number
  that no longer forwards anywhere the product controls.
- **Included or not, with minutes unbounded.** Rejected. The cost of a location's calls would
  have no bound on the plan, where 0011 wants a number a month.

## Consequences

- Anyone who has seen the number can call it, so the minutes can be run up by a caller who means
  harm. The swap stops at the allowance, and the product pays for the rest. No cap is put on a
  call's length, since cutting off a business's real call is the harm the first decision avoids.
- Tracked calls are counted by day, not by month as found answers are
  ([0033](0033-a-found-answer-is-counted-on-the-way-to-the-review-form.md)). A count of calls
  tells the owner nothing they don't already know, because the business answered them.
- Hosted pages and structured details always carry the business's own number. Neither runs the
  line, and an assistant reading them must never pick up a second number.
