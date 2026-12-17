import { OPERATOR, PRIVACY_EMAIL } from "../../lib/legal";
import { LegalPage } from "./LegalPage";

const mail = <a href={`mailto:${PRIVACY_EMAIL}`}>{PRIVACY_EMAIL}</a>;

export function Privacy() {
  return (
    <LegalPage
      title="Privacy policy"
      updated="December 17, 2026"
      summary="How Nearcited handles information about businesses, their customers and people visiting their websites."
    >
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
      <h3>Receipts and review requests</h3>
      <p>
        Please do not forward receipts. Cloudflare can receive the entire message in transit,
        including headers, contents and attachments. Nearcited rejects forwarded receipts before
        reading headers or contents and does not send review requests. Sample accounts use generated
        data.
      </p>
      <p>
        Existing records can include a sender address and approval status, customer email, job date,
        location and request status. Only the background service can read the full customer address
        through the app. Members and the operator see a day and a masked address. Its first letter
        and domain can still identify someone.
      </p>
      <p>
        Opt-out links stop review requests from that business. When Resend reports a hard bounce or
        complaint about a review request, we stop further review requests to that address across
        businesses. We use email fingerprints to recognize repeat requests and honor stops. A
        fingerprint can match the same address after we erase the readable copy.
      </p>
      <p>
        A review link can ask how you found the business. You can skip the question. We count
        answers by location and month, mark the request to prevent duplicate counts and count opens
        and onward clicks. The review site sees your visit when you continue.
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
        approve individually or in advance. We also manage access, bill for service, troubleshoot
        failures, prevent abuse and answer support and privacy requests. We do not sell personal
        information or use it for advertising.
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
          <strong> Resend</strong> receives recipients and message contents for mail such as
          invitations, reports and account notices.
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
        We clear held contacts after seven days, sent contacts after 30 days and contacts for
        requests that ended unsent once the week after the job has passed. Turning off review
        requests clears the location’s contacts. Repeat and opt-out fingerprints stay with the
        organization. Hard bounce and complaint fingerprints survive closure with no scheduled
        expiry.
      </p>
      <p>
        An owner can download organization records in Account settings before requesting closure.
        The export excludes customer contacts, receipt senders, dropped receipts, credentials,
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

      <h2>Security</h2>
      <p>
        Connections to the site are encrypted. Database rules limit which records members can read.
        No service can promise that nothing will ever go wrong; if something does and it affects
        your information, we will tell you.
      </p>

      <h2>Children</h2>
      <p>
        Nearcited is a tool for businesses. It is not meant for anyone under 18, and we do not
        knowingly collect information from children.
      </p>

      <h2>Changes</h2>
      <p>
        If this policy changes in a way that matters, we will say so here and, when you have an
        account, by email, before the change takes effect. Read the previous policy from{" "}
        <a href="/privacy/2026-10-31">October 31, 2026</a>.
      </p>
    </LegalPage>
  );
}
