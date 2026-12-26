import { OPERATOR, PRIVACY_EMAIL } from "../../lib/legal";

const mail = <a href={`mailto:${PRIVACY_EMAIL}`}>{PRIVACY_EMAIL}</a>;

/**
 * The next privacy policy, waiting for counsel. Nobody but the operator can open it
 * (`privacy-versions.ts`). Check each statement against `docs/architecture.md`, "Checking the
 * privacy policy against the service", before it is approved.
 */
export function PrivacyDraft() {
  return (
    <>
      <h2>Who this is from</h2>
      <p>
        Nearcited is operated by {OPERATOR}, an individual, in the United States. "We" and "us" in
        this policy mean the operator. For anything in this policy, write to {mail}. You can ask for
        a copy, correction or deletion without an account. Name the business involved and leave out
        receipts, passwords and payment details. We may need to verify your identity. We will answer
        within 30 days.
      </p>

      <h2>What we collect</h2>
      <h3>Accounts and business records</h3>
      <p>
        We use email addresses for sign-in links, invitations, reports and notices. We keep roles,
        plan and payment status, location and contact details, map coordinates, websites, listings,
        descriptions, prompts and keywords. Scans record answers, businesses mentioned, citations,
        rankings and website checks. We keep tasks, drafts, permissions and a history of changes,
        including approvals and earlier content.
      </p>
      <h3>Checking a business</h3>
      <p>
        Before a business can offer review emails, we check who runs it. We keep its legal name,
        business and reply email addresses and the postal address it agreed to display, how it
        showed control of its website or listing, and our decision. A code made from its business
        reference recognizes the same business in another account. We also keep when each owner
        accepted the merchant agreement and approved the wording.
      </p>
      <p>
        If we suspend a business’s review requests, we keep the reason, the dates and any appeal an
        owner writes. An owner can read these in the app until 30 days after the suspension ends.
        The download holds every suspension made against the organization.
      </p>
      <h3>Receipts</h3>
      <p>
        Please do not forward receipts. Cloudflare can receive the entire message in transit,
        including headers, contents and attachments. Nearcited rejects forwarded receipts before
        reading headers or contents. Sample accounts use generated data.
      </p>
      <p>
        Existing records from earlier receipts can include a sender address and approval status,
        customer email, job date, location and request status. Only the background service can read
        the full customer address through the app. Members and the operator see a day and a masked
        address. Its first letter and domain can still identify someone.
      </p>
      <h3>What a review email involves</h3>
      <p>
        Nearcited does not send review requests to real customers yet. This is what happens once a
        business we have checked offers them.
      </p>
      <p>
        <strong>You choose.</strong> After a visit, the business can give you a link. You can go
        straight to its Google review form and tell us nothing. To get an email the next morning
        instead, you enter your own address, tell us that you are at least 18 and live in North
        Carolina, and agree to one email. We never show the business the address you enter. If you
        reply to the review email, your reply goes to the business and shows it.
      </p>
      <p>
        <strong>We check the mailbox.</strong> We email you a code first. Entering it shows that you
        can read mail at that address. It does not show who you are or that you were a customer.
      </p>
      <p>
        <strong>The business approves.</strong> An approved request goes out at about 10 a.m. the
        next morning, unless we sent you one for the same business in the last twelve months. One
        that is declined, or not approved in time, is never sent.
      </p>
      <p>
        <strong>We delete your address.</strong> If you do not verify it, it goes within 15 minutes
        of your last chance to enter the code, which is never later than midnight. If you do, it
        goes when the request is accepted for sending, fails for good, or is declined, cancelled or
        expires. It also goes when the business stops using review requests, when we suspend them,
        or when our check of the business no longer stands.
      </p>
      <p>
        <strong>We keep a record without your address.</strong> It holds the business, location and
        visit, the times, the exact wording you agreed to, what you told us about your age and
        state, any cancellation and whether the email arrived. In place of your address it holds a
        code made from it. We keep the record for three years from the day you verified your
        address, even if the business closes its account. We keep it longer only for a documented
        dispute.
      </p>
      <p>
        <strong>You can stop.</strong> Until the email is sent, you can cancel the request on the
        confirmation page or from the link in the code email. The links in both emails can also stop
        all review requests from that business, at every location. That does not stop other
        businesses, or other emails the business sends you itself. When Resend reports that an
        address refuses mail for good or that you marked a review request as spam, we stop review
        requests to that address from every business.
      </p>
      <p>
        <strong>We recognize an address we no longer hold.</strong> Codes made from your address let
        us honor a stop and keep a business from asking you twice within twelve months. A code can
        match the same address after we erase the readable copy. We also keep one with each request
        for 32 days, even if you never verify your address, so that the links in our emails work.
      </p>
      <p>
        <strong>You can ask what we hold.</strong> We keep a record of your request and what we did
        about it for three years, even if the business closes its account, and longer only for a
        documented dispute. The record in our database holds a code in place of your address.
      </p>
      <p>
        <strong>One optional question.</strong> The review link asks how you found the business. You
        can skip it, and every answer leads to the same review form. We count answers by location
        and month, mark the request to prevent duplicate counts and count opens and onward clicks.
        The review site sees your visit when you continue.
      </p>
      <h3>Visits, hosted pages and logs</h3>
      <p>
        A business can load our counting script on its site. For visits from a recognized assistant,
        it sends a site key, referring host or campaign tag and landing path without the query
        string. An installation check sends the key and a check flag. The script sets no cookie. We
        count visits by location, day, assistant and path. Paths can include personal information.
      </p>
      <p>
        Pages we host on a business’s answer subdomain are public. We use the host and path to serve
        them and the user agent to count recognized crawlers by page and day. Counts omit IP
        addresses. Cloudflare handles requests even when no visit is counted, including script
        loads. Separate service logs can include IP addresses, times, browser details, referring
        sites and requested URLs, including link tokens.
      </p>
      <p>
        Our app uses browser storage for your session, theme, completed steps, plan choice and
        connection setup. Clearing site data can sign you out.
      </p>

      <h2>What we use it for</h2>
      <p>
        We measure where businesses appear, prepare reports and drafts, and carry out changes you
        approve individually or in advance. Once a business approves it, we send a customer the
        review email they asked for. We show the business how its customers say they found it, as a
        count. We also manage access, bill for service, troubleshoot failures, prevent abuse and
        answer support and privacy requests. We do not sell personal information or use it for
        advertising.
      </p>
      <p>
        We can prepare a report about a business without an account using its name, city, website,
        questions and results. Anyone with the link can read it until withdrawal or expiry after 30
        days. Expiry alone does not erase the underlying report. Contact us for removal.
      </p>

      <h2>Who else handles it</h2>
      <p>
        Members share their organization’s work. Owners manage membership, billing and exports. The
        operator can read records across organizations for support and oversight, subject to
        restrictions on secrets and customer addresses. Providers may process data in the United
        States and other countries where they operate.
      </p>
      <ul>
        <li>
          <strong>Cloudflare</strong> hosts our sites, runs background jobs and routes mail.
          <strong> Supabase</strong> stores records and handles sign-in.
          <strong> Resend</strong> receives recipients and message contents for the mail we send,
          such as invitations, reports, account notices, codes and review emails. It tells us
          whether a review email was delivered, bounced or was reported as spam, and keeps its own
          copy for a time.
        </li>
        <li>
          <strong>Stripe</strong> receives the organization reference, plan, quantity and customer
          reference or email. You give payment and billing details directly to Stripe. We keep
          customer and subscription references and plan details. We do not store card numbers.
        </li>
        <li>
          <strong>OpenAI and Anthropic</strong> receive prompts and the city, region and country for
          web searches. For drafts, Anthropic receives the business name, city, region, category,
          website, description and the question or target site and page URL.
          <strong> DataForSEO</strong> receives keywords and coordinates for Google checks. Leave
          personal details out of prompts and descriptions. Sites see visits from
          <a href="/bot"> our crawler</a>.
        </li>
        <li>
          <strong>Mapbox</strong> receives your business address or city and country to find map
          coordinates. When we publish or take down a hosted page, we send its hostname and URL to{" "}
          <strong>IndexNow</strong> so search engines can update their listings. Cached pages may
          remain visible after removal.
        </li>
      </ul>
      <h3>Connections you choose</h3>
      <p>
        We encrypt credentials for use by our service. Disconnecting removes our stored credential
        after processing. Check access at the provider too, since revocation can fail.
      </p>
      <ul>
        <li>
          <strong>Google Analytics.</strong> We request the analytics.readonly scope. This permits
          reading Analytics data across properties you can access. We use a refresh token to find
          properties and web streams, keep property choices and matches, and request assistant
          session totals by source, day and landing page. We ask Google to revoke the token on
          removal. You can also revoke access in your Google account.
        </li>
        <li>
          <strong>Cloudflare.</strong> A zone token lets us read crawler traffic for your site. We
          keep daily totals by fetcher and path. Delete the token at Cloudflare yourself.
        </li>
        <li>
          <strong>WordPress.</strong> Your site returns its address, username and an application
          password in the browser redirect. We clear these from the address bar and use them to
          check access and publish approved content. We try to delete the password on removal. You
          can revoke it in your WordPress profile. Published content stays on your site.
        </li>
      </ul>
      <p>
        We may disclose information when required by law or to protect people or the service. If the
        service changes hands, its records would transfer under this policy or one that protects
        them as well.
      </p>

      <h2>Where it is kept, and for how long</h2>
      <p>
        Deleting a location removes its scans, drafts, hosted pages, contacts and traffic counts
        from the active database. Disconnecting alone can leave counts and action history in place.
        Remove DNS records for retired subdomains and scripts from your site separately.
      </p>
      <p>
        Verification records, agreements, suspensions and appeals stay when a location is deleted
        and go when the organization is. A documented restriction on a business can outlast its
        account until the day it expires.
      </p>
      <p>
        Contacts from earlier receipts go after seven days if nobody confirmed the sender. The rest
        go when their request is sent, declined or lapses, or, if it failed or was never made, once
        the week after the job has passed. Turning off review requests clears the location’s
        contacts, and so does a suspension. Codes that recognize those customers go with the
        organization.
      </p>
      <p>
        A stop you make from a review email lasts after the business closes its account, until you
        lift it yourself. A stop after a failed delivery or a spam report has no scheduled expiry.
      </p>
      <p>
        An owner can download organization records in Account settings before requesting closure.
        The export excludes our checks of the business, merchant agreement acceptances, customer
        contacts, customers’ consent records, receipt senders, dropped receipts, credentials,
        internal operator records and provider costs. Confirming closure cuts off access. Background
        work cancels the subscription, removes connections, deletes the organization and then
        deletes the requesting owner’s sign-in. Other members keep their sign-ins. Failed steps can
        delay completion. We send a closing notice and clear notification addresses from the closing
        record.
      </p>
      <p>
        We keep the owner’s email fingerprint for 30 days after completion to prevent a second free
        first scan. Provider usage and operator changes remain after organization links are removed.
        Stripe keeps its payment records. Backups can outlast deletion from active systems. We have
        not confirmed all backup, log and provider retention periods. We cannot promise when the
        last copy will expire.
      </p>

      <h2>Your choices</h2>
      <p>
        Edit your business details or delete a location in the app. Turn off scheduled scans to stop
        their reports. For help, including objections to processing, use the privacy address above.
        We honor applicable rights, including the right to complain to a regulator.
      </p>
      <p>
        If a business asked you for a review, use the links in the email to cancel or stop. For a
        copy, a correction or deletion, write to the privacy address and name the business. We may
        send a code to check that the mailbox is yours. After a deletion we can still keep the
        record of your consent, in case the email is disputed, and the codes we need to honor a stop
        or avoid asking you again. If you think we got an answer wrong, ask us to look again.
      </p>

      <h2>Security</h2>
      <p>
        Connections to the site are encrypted. Database rules limit which records members can read.
        No service can promise that nothing will ever go wrong; if something does and it affects
        your information, we will tell you.
      </p>

      <h2>Children</h2>
      <p>
        Nearcited is a tool for businesses. It is not meant for anyone under 18, and we do not
        knowingly collect information from children. Review emails are only for people who tell us
        they are 18 or older.
      </p>

      <h2>Changes</h2>
      <p>
        If this policy changes in a way that matters, we will say so here and, when you have an
        account, by email, before the change takes effect. Read the earlier policies from{" "}
        <a href="/privacy/2026-12-17">December 17, 2026</a> and{" "}
        <a href="/privacy/2026-10-31">October 31, 2026</a>.
      </p>
    </>
  );
}
