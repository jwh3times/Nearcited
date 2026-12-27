/**
 * The merchant agreement owners accept, version 2026-12-17 (`MERCHANT_VERSION`). Never edit it:
 * an acceptance is of these words.
 */
export function MerchantAgreement({ business }: { business: string }) {
  return (
    <>
      <p>
        I have authority to represent {business}. I will offer the same choice to every eligible
        customer after service, obtain permission for one email and honor withdrawals immediately. I
        will never offer incentives, screen for positive sentiment or manipulate reviews.
      </p>
      <p>
        I will protect confidential information, exclude sensitive transactions, share only
        permitted data and help customers exercise their privacy rights.
      </p>
      <p>
        Nearcited processes data only on documented instructions, limits access to authorized staff
        and processors, safeguards records and prohibits reuse. Both parties will support audits,
        cooperate on incidents and privacy requests, and delete data when no longer needed.
      </p>
      <p>
        Either party can suspend or terminate service. Requests stop on suspension or termination.
        On termination, processors must delete remaining data except records required for compliance
        or withdrawals. Renew annually and after material changes.
      </p>
    </>
  );
}

/**
 * The next agreement, waiting for counsel. Only the operator can open it (`LegalDrafts`), and
 * nobody can accept it. Putting it in force is `docs/architecture.md`, "Publishing a policy
 * version".
 */
export function MerchantAgreementDraft({ business }: { business: string }) {
  return (
    <>
      <p>
        I have authority to represent {business}. After a completed purchase or job, I will offer
        the same link to every eligible customer, whatever I expect them to say. I will never offer
        incentives, screen for positive sentiment or manipulate reviews. I will leave out sensitive
        transactions, protect confidential information and share only permitted data.
      </p>
      <p>
        Only the customer enters their email address and agrees to the email. I will not enter an
        address or agree for anyone. I will approve or decline each request on objective grounds,
        such as a cancelled job, a duplicate or the wrong person.
      </p>
      <p>
        A customer can cancel a request, or stop all review requests from my business at every
        location. Nearcited applies either at once, and only the customer can lift a stop. If a
        customer asks me directly to stop, or writes to me about their privacy, I will act on it and
        tell Nearcited. I will help with a privacy request when Nearcited asks, without contacting
        the customer about it.
      </p>
      <p>
        Nearcited processes a customer’s address for my business only on its documented
        instructions, which are to check the mailbox, send the one email and honor the customer’s
        choices. It limits access to authorized staff and processors, safeguards records and
        prohibits other use. It does not show me the address. Its providers, including Cloudflare,
        Supabase and Resend, process data for it and keep their own copies for a time.
      </p>
      <p>
        Nearcited deletes the address when the request is sent, fails for good, or is declined,
        cancelled or expires. Without the address, it keeps a record of the customer’s consent for
        three years, or longer for a documented dispute, and codes made from the address to honor
        stops and to limit requests to one in twelve months. It keeps these after I close my
        account, with any stop. A stop after a failed delivery or a spam report applies to every
        business.
      </p>
      <p>
        Both parties will support audits and cooperate on incidents. Nearcited can suspend review
        requests at a location, for my organization or for everyone. A suspension cancels waiting
        requests for good. I can appeal one made against my organization or its locations in the
        app, but not one made for everyone.
      </p>
      <p>
        Either party can end the service. Requests then stop. Nearcited and its processors delete
        the remaining data, except the records described above and copies in backups until those
        expire. Renew annually and after material changes.
      </p>
    </>
  );
}
