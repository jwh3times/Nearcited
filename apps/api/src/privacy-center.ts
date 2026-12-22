import {
  CORRECTION_SUBJECTS,
  hostOf,
  type PrivacyChange,
  PrivacyFormSchema,
  type PrivacyPlace,
  type PrivacyRecord,
  RESUBSCRIBE_VERSION,
} from "@nearcited/shared";
import type { AskingKeys } from "./actions/review-requests";
import { CodeLimits, drawCode, ephemeralKey, MINUTE, readFields, signText } from "./mailbox-code";
import { escaped, PAGE_HEADERS, page } from "./review-page";
import type { Store } from "./store/types";

/**
 * The customer privacy center (ADR 0037): cancel, opt out, resubscribe, or ask for access,
 * correction or deletion, with no account. A code proves control of the mailbox before anything
 * is shown, and everything after it is limited to the one business the customer named.
 *
 * Only a synthetic exercise installs `PrivacyCenter`. A deployment has no mailbox for its codes,
 * so it shows `privacyContactPage()`.
 */

const PRIVACY_EMAIL = "privacy@nearcited.com";
const TITLE = "Your privacy choices";

const reply = (body: string, status = 200) =>
  new Response(page(TITLE, body), { status, headers: PAGE_HEADERS });

const contact = `<a href="mailto:${PRIVACY_EMAIL}">${PRIVACY_EMAIL}</a>`;
const LINKS = `<p>To cancel a review request or stop them all, use the link in a recent review email. It works right away and needs no code.</p>`;

/** For a deployment with no way to verify a mailbox. It collects nothing. */
export const privacyContactPage = () =>
  reply(`<h1>${TITLE}</h1>
${LINKS}
<p>To see, correct or delete what we hold about you, write to ${contact} and name the business.</p>`);

const STATUS: Record<PrivacyRecord["requests"][number]["status"], string> = {
  sample_unsent: "Waiting to be sent",
  sample_accepted: "Passed to the mail service",
  sample_unknown: "Delivery not confirmed",
  sample_delivered: "Delivered",
  sample_failed: "Not delivered",
  sample_expired: "Delivery not confirmed",
  sample_late: "Delivered late",
  cancel: "Cancelled",
  decline: "Declined by the business",
  expire: "Expired unsent",
  fail: "Not sent",
  unverified: "Address not verified",
  ended: "No longer active",
};
const KIND: Record<PrivacyRecord["filed"][number]["kind"], string> = {
  access: "See what we hold",
  correction: "Correct something",
  deletion: "Delete what we hold",
  resubscribe: "Resubscribed",
};
const SUBJECT: Record<(typeof CORRECTION_SUBJECTS)[number], string> = {
  visit: "I wasn’t the customer for that visit",
  declarations: "My age or state is wrong",
  choice: "I didn’t make that choice",
};

const day = (at: string) =>
  new Date(at).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });

const field = (name: string, value: string) =>
  `<input type="hidden" name="${name}" value="${escaped(value)}">`;

/** Where to send the code, and which business. A link from an email already names it. */
function entry(place: { link?: string; website?: string } = {}, challenge = "") {
  return `<form method="post" autocomplete="off">
${field("step", "request")}
<label>Sample email address (use @example.test)<input name="address" type="email" maxlength="254" required></label>
${
  place.link
    ? `${field("link", place.link)}<p>This covers the business that sent your link.</p>`
    : `<label>The business’s website<input name="website" maxlength="2048" required value="${escaped(place.website ?? "")}"></label>`
}
${challenge}
<button>Email me a code</button></form>`;
}
const start = (body: string) => `<p>Sample only · No email will be sent</p>
<h1>${TITLE}</h1>
${body}`;

const ENDED = start(`<p role="alert">This check has ended. Ask for a new code.</p>
${entry()}`);

/**
 * What a customer confirms to lift an opt-out, by version. Keep each one for disputes: the record
 * holds the version alone.
 */
const RESUBSCRIBE = {
  "2026-12-22": (business: string) => ({
    explained: `This lifts your opt-out for ${business} only, at every location. It sends nothing and brings back no earlier request. You’d still choose each email on a future visit, and ${business} can email you at most once in twelve months. A stop after a failed delivery or a spam report stays in place, and so does any request you made to stop the business’s other marketing emails.`,
    confirmed: `I want ${business} to be able to ask me for a review through Nearcited again.`,
  }),
};

function recordPage(record: PrivacyRecord, session: string, notice = "") {
  const business = record.business ? escaped(record.business) : "this business";
  const wording = RESUBSCRIBE[RESUBSCRIBE_VERSION](business);
  const form = (step: string, label: string, inside = "") =>
    `<form method="post">${field("step", step)}${field("session", session)}${inside}<button>${label}</button></form>`;
  const requests = record.requests.map(
    (
      request,
    ) => `<li>${request.consent_at ? `Requested ${day(request.consent_at)}. ` : ""}${STATUS[request.status]}
${request.cancellable ? form("cancel", "Cancel this request", field("receipt", request.receipt)) : ""}</li>`,
  );
  const filed = record.filed.map(
    (item) =>
      `<li>${KIND[item.kind]}${item.subject ? `: ${SUBJECT[item.subject]}` : ""}. ${day(item.received_at)}. Reference ${item.id}</li>`,
  );
  return start(`${notice && `<p role="status">${notice}</p>`}
<p>This page covers your verified address and ${business}, at every location. It says nothing about any other business.</p>
<h2>Review requests</h2>
${requests.length ? `<ul>${requests.join("\n")}</ul>` : "<p>No review requests from the last month.</p>"}
${
  record.stopped
    ? `<p>You’ve opted out. We won’t email you review requests from ${business}.</p>
<details><summary>Resubscribe</summary>
<p>${wording.explained}</p>
${form(
  "resubscribe",
  "Resubscribe",
  `${field("version", RESUBSCRIBE_VERSION)}<label><input name="confirm" required type="checkbox" value="yes"> ${wording.confirmed}</label>`,
)}</details>`
    : `<p>You haven’t opted out of ${business}.</p>
${form("stop", `Stop all review requests from ${business}`)}`
}
<h2>What we hold about you</h2>
<p>We may keep limited records of your choices after your address is gone. Each request below is recorded with a reference. Asking doesn’t stop emails by itself, and we keep what we need to honor an opt-out.</p>
${form("access", "Ask to see what you hold")}
${form(
  "correction",
  "Ask for a correction",
  `<label>What is wrong?<select name="subject">${CORRECTION_SUBJECTS.map(
    (value) => `<option value="${value}">${SUBJECT[value]}</option>`,
  ).join("")}</select></label>`,
)}
${form("deletion", "Ask for deletion")}
${filed.length ? `<h2>Your recorded requests and changes</h2><ul>${filed.join("\n")}</ul>` : ""}
<p class="note">Questions? Write to ${contact}.</p>`);
}

/** The business as the customer named it, to put back into the next form. */
type Named = { link?: string; website?: string };
type Pending = {
  codeKey: string;
  fingerprint: string;
  place: PrivacyPlace;
  named: Named;
  requested: number;
  failures: number;
};

/** Holds a keyed fingerprint while a check lasts, and never the address. */
export class PrivacyCenter {
  private readonly key = ephemeralKey();
  private readonly limits = new CodeLimits();
  private readonly pending = new Map<string, Pending>();
  private readonly sessions = new Map<
    string,
    { fingerprint: string; place: PrivacyPlace; until: number }
  >();
  constructor(
    private readonly clock: () => number,
    private readonly outbox: (to: string, text: string) => void,
    private readonly store: Pick<Store, "privacyCenter">,
    private readonly keys: Pick<AskingKeys, "fingerprint" | "readChoiceToken">,
  ) {}

  private expire(now: number) {
    for (const [id, row] of this.pending)
      if (now - row.requested >= 10 * MINUTE) this.pending.delete(id);
    for (const [id, row] of this.sessions) if (row.until <= now) this.sessions.delete(id);
  }

  /** A link is put back into a page only when it is one we signed. */
  private async linked(link?: string | null): Promise<Named> {
    return link && (await this.keys.readChoiceToken(link)) ? { link } : {};
  }

  async respond(request: Request): Promise<Response> {
    if (request.method === "GET") {
      const link = new URL(request.url).searchParams.get("link");
      return reply(start(LINKS + entry(await this.linked(link))));
    }
    const fields = await readFields(request);
    const parsed = PrivacyFormSchema.safeParse(fields);
    if (!parsed.success)
      return reply(
        start(
          `<p role="alert">Check what you entered.</p>${entry(await this.linked(fields?.link))}`,
        ),
      );
    const input = parsed.data;
    this.expire(this.clock());
    if (input.step === "request")
      return this.sendCode(input, request.headers.get("CF-Connecting-IP"));
    if (input.step === "verify") return this.verify(input.attempt, input.code);

    const { session, ...choice } = input;
    const open = this.sessions.get(session);
    if (!open) return reply(ENDED);
    let change: PrivacyChange;
    if (choice.step === "resubscribe") change = { step: choice.step, version: choice.version };
    else change = choice;
    let record: PrivacyRecord | null;
    try {
      record = await this.store.privacyCenter(open.fingerprint, open.place, change);
    } catch {
      // The error may carry the fingerprint. Never echo or log it.
      return reply(
        start(
          `<p role="alert">We couldn’t save that, so nothing is confirmed. Go back and try again, or use the link in your email.</p>`,
        ),
        503,
      );
    }
    if (!record) return reply(ENDED);
    return reply(recordPage(record, session, this.notice(change, record)));
  }

  private notice(change: PrivacyChange, record: PrivacyRecord) {
    const business = record.business ? escaped(record.business) : "this business";
    switch (change.step) {
      case "cancel":
        return record.requests.some((r) => r.receipt === change.receipt && r.status === "cancel")
          ? "Cancelled. An email the mail service already accepted can’t be recalled."
          : "Nothing was cancelled.";
      case "stop":
        return "Your opt-out is recorded. An email the mail service already accepted can’t be recalled.";
      case "resubscribe":
        return record.stopped
          ? `You’re still opted out. An earlier opt-out covers more than this business, so we can’t lift it here. Write to ${contact}.`
          : `Your opt-out for ${business} is lifted. Nothing was sent. Other limits may still apply.`;
      default:
        return "Your request is recorded. Keep the reference below. Come back and verify your address again to see it.";
    }
  }

  private async sendCode(
    input: { address: string; website?: string; link?: string; challenge?: string },
    source: string | null,
  ) {
    const receipt = input.link ? await this.keys.readChoiceToken(input.link) : null;
    const website = hostOf(input.website);
    const place: PrivacyPlace | null = receipt ? { receipt } : website ? { website } : null;
    const named = receipt ? { link: input.link } : { website: input.website };
    if (!place || !source)
      return reply(start(`<p role="alert">Enter the business’s website.</p>${entry(named)}`));
    const attempt = crypto.randomUUID();
    const code = drawCode();
    const network = await signText(this.key, `network:${source}`);
    const addressKey = await signText(this.key, `address:${input.address}`);
    const placeKey = JSON.stringify(place);
    const codeKey = await signText(this.key, attempt + code);
    const fingerprint = await this.keys.fingerprint(input.address);
    // No await from here on, so simultaneous requests cannot share an allowance.
    const now = this.clock();
    const { volume, puzzle } = this.limits.challenge(network, input.challenge, now);
    if (puzzle)
      return reply(
        start(entry(named, `<label>${puzzle}<input name="challenge" required></label>`)),
      );
    // Past a limit the page is the same, and no code goes out.
    if (volume < 8 && !this.limits.limited(addressKey, placeKey)) {
      this.pending.set(attempt, {
        codeKey,
        fingerprint,
        place,
        named,
        requested: now,
        failures: 0,
      });
      this.limits.record({ at: now, network, addressKey, place: placeKey });
      this.outbox(
        input.address,
        `Your Nearcited privacy code is ${code}. It expires in ten minutes. If you didn't request it, ignore this message.`,
      );
    }
    return this.prompt(attempt, named);
  }

  private prompt(attempt: string, named?: Named) {
    return reply(
      start(`<p>If we can email that address, a code is on its way. It lasts ten minutes.</p>
<form method="post" autocomplete="off">${field("step", "verify")}${field("attempt", attempt)}
<label>Enter your code<input name="code" inputmode="numeric" pattern="[0-9]{6}" required></label>
<button>Verify code</button></form>
<h2>No code?</h2>
${entry(named)}`),
    );
  }

  private async verify(attempt: string, code: string) {
    const codeKey = await signText(this.key, attempt + code);
    // Checking and consuming the attempt is synchronous.
    const row = this.pending.get(attempt);
    if (!row || this.clock() - row.requested >= 10 * MINUTE) return this.prompt(attempt);
    if (row.codeKey !== codeKey) {
      row.failures++;
      if (row.failures >= 5) this.pending.delete(attempt);
      return this.prompt(attempt, row.named);
    }
    this.pending.delete(attempt);
    const { fingerprint, place, named } = row;
    let record: PrivacyRecord | null;
    try {
      record = await this.store.privacyCenter(fingerprint, place);
    } catch {
      return reply(
        start(
          `<p role="alert">We couldn’t open your choices. Ask for a new code, or use the link in your email.</p>${entry(named)}`,
        ),
        503,
      );
    }
    if (!record)
      return reply(
        start(`<p>We couldn’t identify that business. Check its website, or use the link in an email from it. You can also write to ${contact}.</p>
${entry(named)}`),
      );
    const session = crypto.randomUUID();
    this.sessions.set(session, { fingerprint, place, until: this.clock() + 10 * MINUTE });
    return reply(recordPage(record, session));
  }
}
