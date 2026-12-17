import { LegalPage } from "./LegalPage";

// Freeze the original identity and contact along with the wording.
const OPERATOR = "Jerry Holland";
const PRIVACY_EMAIL = "privacy@nearcited.com";
const mail = <a href={`mailto:${PRIVACY_EMAIL}`}>{PRIVACY_EMAIL}</a>;

export function PrivacyOctober2026() {
  return (
    <LegalPage
      title="Privacy policy (archived)"
      updated="October 31, 2026"
      summary="What Nearcited collects, why, who else handles it, and how to have it corrected or deleted. Nearcited is about businesses, not people, and collects little about either."
    >
      <p>
        This version has been replaced. Read the <a href="/privacy">current privacy policy</a>.
      </p>
      <h2>Who this is from</h2>
      <p>
        Nearcited is operated by {OPERATOR}, an individual, in the United States. "We" and "us" in
        this policy mean the operator. For anything in this policy, write to {mail}.
      </p>

      <h2>What we collect</h2>
      <h3>When you have an account</h3>
      <ul>
        <li>
          <strong>Your email address.</strong> It is how you sign in: we email you a link, and there
          is no password. We also use it to send the scan reports you have scheduled.
        </li>
        <li>
          <strong>Whether you subscribe.</strong> If you take a paid plan we keep which plan, how
          many locations it pays for, whether the subscription is paid up, and the reference numbers
          Stripe gives us for you and your subscription. Payment itself happens on Stripe's pages.
        </li>
        <li>
          <strong>What you enter about your business.</strong> The organization's name, and for each
          location its name, address, phone number, website, category, Google place ID and what you
          say the business does, and the prompts and keywords you choose to track.
        </li>
        <li>
          <strong>What the scans find.</strong> The answers AI assistants gave to your prompts,
          whether they named your business, which other businesses they named, the websites they
          cited, and the result of reading your website's home page.
        </li>
        <li>
          <strong>If you connect Cloudflare, how often your site was fetched.</strong> With a token
          you make that can only read, we read from Cloudflare how many requests the fetchers of AI
          assistants and search engines, such as GPTBot or Googlebot, made for each page of your
          website on each day. We keep only those counts, by fetcher, page and day. We do not keep
          anything about a single request: not its time, the address it came from, what it asked for
          after a question mark, or anything about whoever made it. The token is kept sealed, and
          nobody can read it back.
        </li>
        <li>
          <strong>If you connect Google Analytics, how many sessions assistants sent.</strong> You
          sign in with Google and give us read-only access to your Analytics. We read which
          properties and websites you can see, and how many sessions arrived from AI assistants on
          each day, by assistant and by the page landed on. We keep only those counts, and nothing
          about any visitor or session, and we read nothing about sessions from anywhere else. The
          sign-in is kept sealed, and nobody can read it back. You can take the access away by
          removing the connection here, or in your Google account.
        </li>
      </ul>

      <h3>When a report is made about a business</h3>
      <p>
        We can prepare a one-off report on a business that has not signed up, to show its owner. It
        holds the business's name, city and website, the questions asked, and what the assistants
        answered. It is reachable only by a private link, is kept for 30 days and can be withdrawn
        sooner. If a report is about your business and you want it removed, write to {mail}.
      </p>

      <h3>When you visit a business's website that counts visits from assistants</h3>
      <p>
        A business that uses Nearcited can add a line of ours to its own website, to count how many
        of its visitors arrived from an AI assistant such as ChatGPT. If you visit such a site:
      </p>
      <ul>
        <li>
          <strong>Nothing is sent to us unless you arrived from an assistant.</strong> The line
          works that out in your browser. For any other visit it sends us nothing.
        </li>
        <li>
          <strong>For a visit that did, we are sent three things.</strong> Which business's site it
          was, the name of the assistant's site you came from (or the tag the assistant put on the
          link), and the path of the page you landed on. We are not sent the address you came from,
          which can hold what you asked, or anything after a question mark in the page's address.
        </li>
        <li>
          <strong>We keep a count, not a record of you.</strong> What we store is how many such
          visits a page had on a day from an assistant. We do not put your IP address, the time or
          anything about you or your device with it, so the count cannot be traced to a visitor.
        </li>
        <li>
          <strong>Nothing is kept in your browser.</strong> The line sets no cookie and stores
          nothing on your device.
        </li>
      </ul>
      <p>
        Your browser fetches the line, and reports such a visit, by making requests to our site.
        Those reach our hosting provider like any other request and appear in its logs, as described
        under "Server logs" below.
      </p>

      <h3>When you use the site</h3>
      <ul>
        <li>
          <strong>Server logs.</strong> Our hosting provider records requests to the site, including
          IP address, browser type and the time, to keep the service running and secure.
        </li>
        <li>
          <strong>Storage in your browser.</strong> We keep your sign-in session, your choice of
          light or dark theme, and which steps of an action plan you have ticked off. This stays in
          your browser. We set no advertising or tracking cookies and use no analytics service.
        </li>
      </ul>

      <h2>What we use it for</h2>
      <ul>
        <li>
          To run the service: ask the assistants your prompts, read your website, show you the
          results, and write the drafts you ask for.
        </li>
        <li>To show a business how many visits to its website arrived from an AI assistant.</li>
        <li>
          To show a business how often assistants' and search engines' fetchers read its website,
          where it has connected Cloudflare.
        </li>
        <li>
          To show a business how many sessions arrived from an AI assistant, where it has connected
          Google Analytics.
        </li>
        <li>To sign you in and send the emails you have asked for.</li>
        <li>To keep the service secure and working, and to fix it when it is not.</li>
      </ul>
      <p>We do not sell personal information, and we do not use it for advertising.</p>

      <h2>Who else handles it</h2>
      <p>These companies process information for us so the service can work:</p>
      <ul>
        <li>
          <strong>Cloudflare</strong> hosts the site and the application, and keeps the request
          logs. If you connect your own Cloudflare account, we also read your site's request counts
          from it, as described above.
        </li>
        <li>
          <strong>Google</strong>, if you connect Google Analytics: we read your Analytics counts
          from it, as described above.
        </li>
        <li>
          <strong>Supabase</strong> stores the database and handles sign-in.
        </li>
        <li>
          <strong>OpenAI and Anthropic</strong> answer the prompts. Each prompt is sent with the
          city and region it is asked about. When you ask for a draft, Anthropic writes it, and is
          sent the business's name, city, region, category and website, what you say the business
          does, and the page the draft is about. Your email address is not sent to them.
        </li>
        <li>
          <strong>Resend</strong> delivers our emails, so it receives your email address and the
          contents of the reports sent to you.
        </li>
        <li>
          <strong>Stripe</strong> takes payment for a paid plan, on its own pages. It receives your
          email address, the card or other payment details you give it, and the billing address it
          asks for to work out tax. We never see or keep your card number.
        </li>
      </ul>
      <p>
        Scans also read public websites, including your own home page, which the sites' operators
        can see as a visit from our crawler. See <a href="/bot">Our crawler</a>.
      </p>
      <p>
        We may also disclose information when the law requires it, or to protect the service or the
        people who use it. If the service is ever transferred to another operator, the information
        it holds would transfer with it, under this policy or one that protects it as well.
      </p>

      <h2>Where it is kept, and for how long</h2>
      <p>
        Information is processed in the United States and in the other countries where the companies
        above operate. Account information and scan results are kept for as long as the account
        exists. Deleting a location deletes its prompts and every scan of it. Reports on businesses
        that have not signed up expire after 30 days. Counts of visits from assistants, and of
        fetches of a business's website, are kept for as long as the location they belong to.
      </p>
      <p>
        When an account is closed, everything under it is deleted within minutes, and then the
        owner's sign-in. Afterwards we keep what we paid our providers for its checks, with nothing
        to say whose they were; our record of changes we made to its plan; and for 30 days a one-way
        fingerprint of the owner's email address, from which the address cannot be read back, so
        that a new account made with it does not get a second free first scan. Stripe keeps its own
        record of payments.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>
          <strong>See, correct or delete.</strong> You can change your business's details and delete
          locations yourself. The owner of an account can download everything it holds, and close
          it, from Account settings. You can also write to {mail} for a copy of what we hold, or to
          have your account and everything under it deleted. We will answer within 30 days.
        </li>
        <li>
          <strong>Emails.</strong> Turn off scheduled scans for a location to stop its reports.
        </li>
        <li>
          <strong>Where the law gives you more.</strong> Some places, including the European
          Economic Area, the United Kingdom and some U.S. states, give people further rights over
          personal information, such as objecting to its use or complaining to a regulator. Write to
          us and we will honor the rights that apply to you.
        </li>
      </ul>

      <h2>Security</h2>
      <p>
        Connections to the site are encrypted. Each organization's information is separated from
        every other's in the database, and access to the systems is limited to the operator. No
        service can promise that nothing will ever go wrong; if something does and it affects your
        information, we will tell you.
      </p>

      <h2>Children</h2>
      <p>
        Nearcited is a tool for businesses. It is not meant for anyone under 18, and we do not
        knowingly collect information from children.
      </p>

      <h2>Changes</h2>
      <p>
        If this policy changes in a way that matters, we will say so here and, when you have an
        account, by email, before the change takes effect. The date at the top of this page is when
        it last changed.
      </p>
    </LegalPage>
  );
}
