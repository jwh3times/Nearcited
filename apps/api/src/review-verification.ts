import { ReviewVerificationSchema, type SampleOffer } from "@nearcited/shared";
import { type AskingKeys, askingKeys } from "./actions/review-requests";
import { escaped, PAGE_HEADERS, page } from "./review-page";
import type { Store } from "./store/types";

const MINUTE = 60_000;

/** Simulate an authenticated reply to the original message. The deployed
 * inbound handler still refuses all mail before inspecting its headers. */
export async function sampleStopReply(
  store: Pick<Store, "recordReviewStop">,
  env: {
    PROVIDER_MODE: string;
    CONNECTIONS_KEY?: string;
    REVIEW_LINK_KEYS?: string;
    REVIEW_STOP_KEY?: string;
  },
  token: string,
  sender: string,
  text: string,
) {
  if (
    env.PROVIDER_MODE !== "mock" ||
    !sender.toLowerCase().endsWith("@example.test") ||
    !/^(stop|unsubscribe)$/i.test(text.split(/\r?\n/)[0]?.trim() ?? "")
  )
    return false;
  const keys = await askingKeys(env.CONNECTIONS_KEY, env.REVIEW_LINK_KEYS?.split(","));
  const choice = await keys?.readChoiceToken(token);
  if (!keys || !choice || !env.REVIEW_STOP_KEY) return false;
  await store.recordReviewStop(env.REVIEW_STOP_KEY, {
    choice,
    scope: "business",
    sender: await keys.fingerprint(sender),
  });
  return true;
}
type Pending = {
  receipt: string;
  addressKey: string;
  evidenceKey: string;
  attempt: string;
  codeKey: string;
  requested: number;
  failures: number;
  sends: number;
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

// Preserve each version for disputes. Substitute a placeholder for the business
// display name, which is deliberately absent from the evidence.
const version = "2026-12-18";
const wording = { "2026-12-18": entryDecember };
function entry(offer: SampleOffer, previous?: string, challenge = "") {
  return wording[version](offer, previous, challenge);
}
function entryDecember(
  offer: Pick<SampleOffer, "zone" | "business">,
  previous?: string,
  challenge = "",
) {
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

async function signText(key: Promise<CryptoKey>, text: string) {
  const bytes = await crypto.subtle.sign("HMAC", await key, new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
}

/** Worker capability for a separately authorized case. Never install on a request route. */
export class ReviewPrivacy {
  private readonly key;
  constructor(secret: Uint8Array<ArrayBuffer>) {
    if (secret.length !== 32) throw new Error("Expected a dedicated 32-byte consent key");
    this.key = crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, [
      "sign",
    ]);
  }
  fingerprint(token: string, address: string) {
    return signText(this.key, `consent:${token.toLowerCase()}:${address.toLowerCase()}`);
  }
  async lookup(worker: Pick<Store, "reviewConsent">, token: string, address: string) {
    const record = await worker.reviewConsent(
      token.toLowerCase(),
      await this.fingerprint(token, address),
    );
    if (!record) return null;
    return {
      ...record,
      wording: wording[record.consent_version]({ business: "[business]", zone: record.zone }),
    };
  }
}

/** Only the test harness supplies a reservation store and fake outbox.
 * No readable address enters the reservation, and no action is queued. */
export class SampleVerification {
  private readonly pending = new Map<string, Pending>();
  private readonly confirmed = new Map<string, boolean>();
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
    /** A fake mailbox with shared state must check the receipt synchronously at acceptance. */
    private readonly outbox: (
      to: string,
      message: string,
      headers: Record<string, string>,
      receipt: string,
    ) => void,
    private readonly pool: Pick<Store, "sampleReviewPlace">,
    private readonly privacy: ReviewPrivacy,
    private readonly keys: AskingKeys,
  ) {}
  cancelled(token: string) {
    return this.confirmed.get(token);
  }
  private challenge(network: string, answer: string | undefined, now: number) {
    this.history = this.history.filter((event) => now - event.at < 15 * MINUTE);
    for (const [key, value] of this.challenges) if (value.until <= now) this.challenges.delete(key);
    const volume = this.history.filter((event) => event.network === network).length;
    if (volume < 4 || volume >= 8) return { volume };
    const expected = this.challenges.get(network);
    this.challenges.delete(network);
    if (expected && expected.answer === answer) return { volume };
    const pair = new Uint8Array(2);
    do {
      crypto.getRandomValues(pair);
    } while (pair[0] === pair[1]);
    this.challenges.set(network, { answer: String(Math.max(...pair)), until: now + 2 * MINUTE });
    return { volume, puzzle: `Enter the larger number: ${pair[0]} or ${pair[1]}.` };
  }
  async respond(request: Request, token: string, form: string, offer?: SampleOffer) {
    const today = () =>
      offer &&
      new Date(this.clock()).toLocaleDateString("sv-SE", { timeZone: offer.zone }) ===
        offer.transaction_day;
    const closed = () => response(form, "<p>Email is unavailable.</p>");
    const available = () => this.pool.sampleReviewPlace(token, { step: "available" });
    if (request.method === "GET")
      return offer && today() && (await available()) ? response(form, entry(offer)) : closed();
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
    // Closing the offer at midnight must not revoke an existing cancellation receipt.
    if (input.step === "cancel") {
      if (await this.pool.sampleReviewPlace(token, { step: "cancel", receipt: input.attempt }))
        this.confirmed.set(token, true);
      return response(form, "<p>Any matching request was cancelled.</p>");
    }
    if (!offer || !today() || !(await available())) return closed();
    const prompt = (id: string) => response(form, promptCode(id) + entry(offer, id));
    if (input.step === "request") {
      const source = request.headers.get("CF-Connecting-IP");
      if (!source) return closed();
      const network = await signText(this.key, `network:${source}`);
      const attempt = input.previous ?? crypto.randomUUID();
      const code = drawCode();
      const addressKey = await signText(this.key, `address:${input.address}`);
      const evidenceKey = await this.privacy.fingerprint(token, input.address);
      const codeKey = await signText(this.key, attempt + code);
      const fingerprint = await this.keys.fingerprint(input.address);
      const now = this.clock();
      const existing = this.pending.get(token);
      if (!today()) return closed();
      const { volume, puzzle } = this.challenge(network, input.challenge, now);
      if (puzzle)
        return response(
          form,
          entry(offer, input.previous, `<label>${puzzle}<input name="challenge" required></label>`),
        );
      const location = offer.location_id;
      const limited = () =>
        this.history.filter((event) => event.addressKey === addressKey).length >= 3 ||
        this.history.filter((event) => event.location === location).length >= 12;
      if (volume >= 8 || limited()) return prompt(attempt);
      if (
        !this.confirmed.has(token) &&
        (!existing ||
          (existing.addressKey === addressKey &&
            existing.sends < 3 &&
            existing.failures < 5 &&
            now - existing.requested >= MINUTE))
      ) {
        const receipt = existing?.receipt ?? crypto.randomUUID();
        const choice = await this.keys.choiceToken(receipt);
        if (!(await this.pool.sampleReviewPlace(token, { step: "prepare", receipt, fingerprint })))
          return prompt(attempt);
        if (
          !today() ||
          this.pending.get(token) !== existing ||
          this.confirmed.has(token) ||
          limited() ||
          this.history.filter((event) => event.network === network).length !== volume
        )
          return prompt(attempt);
        this.pending.set(token, {
          receipt,
          attempt,
          addressKey,
          evidenceKey,
          codeKey,
          requested: now,
          failures: existing?.failures ?? 0,
          sends: (existing?.sends ?? 0) + 1,
        });
        this.history.push({ network, location, addressKey, at: now });
        const origin = new URL(request.url).origin;
        this.outbox(
          input.address,
          `Your Nearcited verification code is ${code}. It expires in ten minutes or at local midnight, whichever comes first. If you didn't request it, ignore this message.\nCancel this request or stop all requests from ${offer.business} at ${origin}/opt-out/${choice}\nYou can also reply STOP to stop all requests from this business.`,
          {
            "List-Unsubscribe": `<${origin}/api/opt-out/${choice}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
          receipt,
        );
      }
      return prompt(attempt);
    }
    const codeKey = await signText(this.key, input.attempt + input.code);
    // Re-read after the last await. Checking and consuming the attempt is synchronous.
    const row = this.pending.get(token);
    const now = this.clock();
    if (!today()) return closed();
    if (
      !row ||
      row.attempt !== input.attempt ||
      row.failures >= 5 ||
      now - row.requested >= 10 * MINUTE
    )
      return prompt(input.attempt);
    if (row.codeKey !== codeKey) {
      row.failures++;
      return prompt(input.attempt);
    }
    this.pending.delete(token);
    // Increment the local calendar date, never add 24 hours to the request instant.
    const tomorrow = new Date(offer.transaction_day);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const date = tomorrow.toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });
    const receiptId = row.receipt;
    if (
      !(await this.pool.sampleReviewPlace(token, {
        step: "reserve",
        receipt: receiptId,
        address_key: row.evidenceKey,
        requested_at: new Date(row.requested).toISOString(),
        consent_version: version,
      }))
    )
      return closed();
    this.confirmed.set(token, false);
    return response(
      form,
      `<p>Email verified for this sample request for ${date} at 10 a.m. (${escaped(offer.zone)}). No message is scheduled.</p>` +
        cancel(receiptId),
    );
  }
}
