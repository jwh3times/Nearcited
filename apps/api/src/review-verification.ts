import { ReviewVerificationSchema, type SampleOffer } from "@nearcited/shared";
import { escaped, PAGE_HEADERS, page } from "./review-page";

const MINUTE = 60_000;
type Pending = {
  addressKey: string;
  attempt: string;
  codeKey: string;
  requested: number;
  failures: number;
  sends: number;
};
type Consent = {
  addressKey: string;
  verified: number;
  attempt: string;
  cancelled: boolean;
  deliveryDay: string;
  consentVersion: string;
  requested: number;
  zone: string;
};

function drawCode() {
  // Discard the short final range rather than biasing the first digits.
  let n: number;
  do {
    n = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
  } while (n >= 4294000000);
  return String(n % 1000000).padStart(6, "0");
}

function response(form: string, body: string) {
  return new Response(
    page(
      "Would you like to leave a review?",
      `<p>Sample only · No email will be sent</p>
<h1>Would you like to leave a review?</h1>
<p>Honest feedback on Google, positive or negative, is optional and has no effect on your service.</p>
<div class="choices"><a rel="noreferrer" href="${escaped(form)}">Leave a review now</a>
${body}</div>`,
    ),
    { headers: PAGE_HEADERS },
  );
}

function entry(offer: SampleOffer, previous?: string, challenge = "") {
  return `<details${challenge ? " open" : ""}><summary>Email me a review link tomorrow</summary>
<p>Nearcited verifies your address with a code and handles one Google review link for ${escaped(offer.business)}.
Cancel on the confirmation page before delivery. The code lasts ten minutes, until local midnight at the latest.</p>
<p>We discard your readable address after the code request. Limited records of the transaction,
declarations, verification and cancellation remain in this simulation. <a href="/privacy">Privacy notice</a></p>
<form method="post" autocomplete="off">
<input type="hidden" name="step" value="request">
${previous ? `<input type="hidden" name="previous" value="${escaped(previous)}">` : ""}
<label><input name="consent" required type="checkbox" value="yes"> I request one email tomorrow at 10 a.m. in the business’s local time (${escaped(offer.zone)}).</label>
<label><input name="eligible" required type="checkbox" value="yes"> I am at least 18 and live in North Carolina.</label>
<label>Sample email address (use @example.test)<input name="address" type="email" maxlength="254" required></label>
${challenge}
<button>Request a verification code</button></form></details>`;
}
function cancel(id: string) {
  return `<form method="post"><input type="hidden" name="step" value="cancel"><input type="hidden" name="attempt" value="${id}"><button>Cancel request</button></form>`;
}
function promptCode(attempt: string) {
  return `<form method="post" autocomplete="off">
<input type="hidden" name="step" value="verify"><input type="hidden" name="attempt" value="${attempt}">
<label>Enter your code<input name="code" inputmode="numeric" pattern="[0-9]{6}" required></label>
<button>Verify code</button></form>
<p>If eligible, a new code replaces the previous code. Wait at least 60 seconds before requesting another.</p>`;
}

/** A single isolated exercise, created by the test harness only. There is no live sender,
 * database permission or action queue here. No readable address enters either journal. */
export class SampleVerification {
  private readonly pending = new Map<string, Pending>();
  private readonly confirmed = new Map<string, Consent>();
  private readonly key = crypto.subtle.importKey(
    "raw",
    crypto.getRandomValues(new Uint8Array(32)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  private history: { at: number; network: string; addressKey: string; location: string }[] = [];
  private readonly challenges = new Map<string, { answer: string; until: number }>();
  constructor(
    private readonly clock: () => number,
    private readonly outbox: (to: string, message: string) => void,
  ) {}
  cancelled(token: string) {
    return this.confirmed.get(token)?.cancelled;
  }
  private async fingerprint(text: string) {
    const bytes = await crypto.subtle.sign("HMAC", await this.key, new TextEncoder().encode(text));
    return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
  }
  async respond(request: Request, token: string, form: string, offer: SampleOffer) {
    const today = () =>
      new Date(this.clock()).toLocaleDateString("sv-SE", { timeZone: offer.zone }) ===
      offer.transaction_day;
    const closed = () => response(form, "<p>Email is unavailable.</p>");
    if (!today()) return closed();
    const start = entry(offer);
    if (request.method === "GET") return response(form, start);
    if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))
      return closed();
    const params = new URLSearchParams(await request.text());
    const fields: Record<string, string> = {};
    for (const [key, value] of params) {
      if (key in fields) return closed();
      fields[key] = value;
    }
    const parsed = ReviewVerificationSchema.safeParse(fields);
    if (!parsed.success) return closed();
    const input = parsed.data;
    if (input.step === "request") {
      const source = request.headers.get("CF-Connecting-IP");
      if (!source) return closed();
      const network = await this.fingerprint("network:" + source);
      const attempt = crypto.randomUUID();
      const code = drawCode();
      const addressKey = await this.fingerprint("address:" + input.address);
      const codeKey = await this.fingerprint(attempt + code);
      const now = this.clock();
      const existing = this.pending.get(token);
      if (!today()) return closed();
      this.history = this.history.filter((event) => now - event.at < 15 * MINUTE);
      for (const [key, value] of this.challenges)
        if (value.until <= now) this.challenges.delete(key);
      const volume = this.history.filter((event) => event.network === network).length;
      if (volume >= 4 && volume < 8) {
        const expected = this.challenges.get(network);
        this.challenges.delete(network);
        if (!expected || expected.answer !== input.challenge) {
          const [a = 0, b = 0] = crypto.getRandomValues(new Uint8Array(2));
          this.challenges.set(network, { answer: String(a + b), until: now + 2 * MINUTE });
          return response(
            form,
            entry(
              offer,
              input.previous,
              `<label>What is ${a} plus ${b}?<input name="challenge" required></label>`,
            ),
          );
        }
      }
      const location = offer.location_id;
      // A refused resend can reuse only a handle the caller already knows.
      const prompt = (id: string) => response(form, promptCode(id) + entry(offer, id));
      if (
        volume >= 8 ||
        this.history.filter((event) => event.addressKey === addressKey).length >= 3 ||
        this.history.filter((event) => event.location === location).length >= 12
      )
        return prompt(input.previous ?? attempt);
      if (
        !this.confirmed.has(token) &&
        (!existing ||
          (existing.addressKey === addressKey &&
            existing.sends < 3 &&
            existing.failures < 5 &&
            now - existing.requested >= MINUTE))
      ) {
        this.pending.set(token, {
          attempt,
          addressKey,
          codeKey,
          requested: now,
          failures: existing?.failures ?? 0,
          sends: (existing?.sends ?? 0) + 1,
        });
        this.history.push({ network, location, addressKey, at: now });
        this.outbox(
          input.address,
          `Your Nearcited verification code is ${code}. It expires in ten minutes or at local midnight, whichever comes first. If you didn't request it, ignore this message.`,
        );
        return prompt(attempt);
      }
      return prompt(input.previous ?? attempt);
    }
    if (input.step === "cancel") {
      const receipt = this.confirmed.get(token);
      if (receipt?.attempt === input.attempt) receipt.cancelled = true;
      return response(form, "<p>Any matching request was cancelled.</p>");
    }
    const codeKey = await this.fingerprint(input.attempt + input.code);
    // Re-read after the last await. Checking and consuming the attempt is synchronous.
    const row = this.pending.get(token);
    const now = this.clock();
    if (
      !today() ||
      !row ||
      row.attempt !== input.attempt ||
      row.failures >= 5 ||
      now - row.requested >= 10 * MINUTE
    )
      return closed();
    if (row.codeKey !== codeKey) {
      row.failures++;
      return response(form, promptCode(row.attempt) + entry(offer, row.attempt));
    }
    this.pending.delete(token);
    // Increment the local calendar date, never add 24 hours to the request instant.
    const tomorrow = new Date(offer.transaction_day);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const date = tomorrow.toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });
    this.confirmed.set(token, {
      addressKey: row.addressKey,
      attempt: row.attempt,
      requested: row.requested,
      verified: now,
      cancelled: false,
      zone: offer.zone,
      deliveryDay: tomorrow.toISOString().slice(0, 10),
      consentVersion: "2026-12-18",
    });
    return response(
      form,
      `<p>Email verified for this sample request for ${date} at 10 a.m. (${escaped(offer.zone)}). No message is scheduled.</p>` +
        cancel(row.attempt),
    );
  }
}
