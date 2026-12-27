import {
  CUSTOMER_WORDING_VERSION,
  consentWording,
  REVIEW_CHOICE,
  type ReviewConsent,
  ReviewVerificationSchema,
  type SampleOffer,
  verificationEmail,
} from "@nearcited/shared";
import { type AskingKeys, askingKeys } from "./actions/review-requests";
import { CodeLimits, drawCode, ephemeralKey, MINUTE, readFields, signText } from "./mailbox-code";
import { escaped, PAGE_HEADERS, page } from "./review-page";
import type { Store } from "./store/types";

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

function response(form: string, body: string) {
  return new Response(
    page(
      REVIEW_CHOICE.question,
      `<p>Sample only · No email will be sent</p>
<h1>${REVIEW_CHOICE.question}</h1>
<p>${REVIEW_CHOICE.note}</p>
<div class="choices"><a rel="noreferrer" href="${escaped(form)}">${REVIEW_CHOICE.now}</a>
${body}</div>`,
    ),
    { headers: PAGE_HEADERS },
  );
}

/** The wrong codes one invitation allows. */
const MOST_MISTAKES = 5;
type Asked = Pick<SampleOffer, "zone" | "business">;
type Entry = (offer: Asked, previous?: string, challenge?: string) => string;
// Preserve each version for disputes. Substitute a placeholder for the business
// display name, which is deliberately absent from the evidence.
const wording: Record<ReviewConsent["consent_version"], Entry> = {
  "2026-12-18": entryWith("We discard your readable address after the code request."),
  "2026-12-22":
    entryWith(`If you don’t verify your address, we delete it within 15 minutes of your last chance to enter
the code, which is never later than midnight. If you do, we delete it when the request is sent, cancelled or expires.`),
  "2026-12-26": (offer, previous, challenge) => {
    const { explained, consent, eligible, privacy, request } = consentWording(offer);
    return entryForm(
      `${explained.map((text) => `<p>${escaped(text)}</p>`).join("\n")}
<p><a href="/privacy">${privacy}</a></p>`,
      {
        later: REVIEW_CHOICE.later,
        consent: escaped(consent),
        eligible: escaped(eligible),
        request,
      },
      previous,
      challenge,
    );
  },
};
function entry(offer: SampleOffer, previous?: string, challenge = "") {
  return wording[CUSTOMER_WORDING_VERSION](offer, previous, challenge);
}
/** The first two versions. Only what they say of deleting the address differs. */
function entryWith(deletion: string): Entry {
  return (offer, previous, challenge) =>
    entryForm(
      `<p>Nearcited verifies your address with a code and handles one Google review link for ${escaped(offer.business)}.
Cancel on the confirmation page before delivery. The code lasts ten minutes, until local midnight at the latest.</p>
<p>${deletion} Limited records of the transaction,
declarations, verification and cancellation remain in this simulation. <a href="/privacy">Privacy notice</a></p>`,
      {
        later: "Email me a review link tomorrow",
        consent: `I request one email tomorrow at 10 a.m. in the business’s local time (${escaped(offer.zone)}).`,
        eligible: "I am at least 18 and live in North Carolina.",
        request: "Request a verification code",
      },
      previous,
      challenge,
    );
}
/** The form every version shares, around words already made safe for a page. */
function entryForm(
  explained: string,
  {
    later,
    consent,
    eligible,
    request,
  }: Record<"later" | "consent" | "eligible" | "request", string>,
  previous?: string,
  challenge = "",
) {
  return `<details${challenge ? " open" : ""}><summary>${later}</summary>
${explained}
<form method="post" autocomplete="off">
<input type="hidden" name="step" value="request">
${previous ? `<input type="hidden" name="previous" value="${escaped(previous)}">` : ""}
<label><input name="consent" required type="checkbox" value="yes"> ${consent}</label>
<label><input name="eligible" required type="checkbox" value="yes"> ${eligible}</label>
<label>Sample email address (use @example.test)<input name="address" type="email" maxlength="254" required></label>
${challenge}
<button>${request}</button></form></details>`;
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

/** Only the test harness supplies a reservation store and fake outbox. The store holds the readable
 * address until its deadline, and nothing here keeps it. No action is queued. */
export class SampleVerification {
  private readonly pending = new Map<string, Pending>();
  private readonly confirmed = new Map<string, boolean>();
  private readonly key = ephemeralKey();
  private readonly limits = new CodeLimits();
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
  async respond(request: Request, token: string, form: string, offer?: SampleOffer) {
    const today = () =>
      offer &&
      new Date(this.clock()).toLocaleDateString("sv-SE", { timeZone: offer.zone }) ===
        offer.transaction_day;
    const closed = () => response(form, "<p>Email is unavailable.</p>");
    const available = () => this.pool.sampleReviewPlace(token, { step: "available" });
    if (request.method === "GET")
      return offer && today() && (await available()) ? response(form, entry(offer)) : closed();
    const parsed = ReviewVerificationSchema.safeParse(await readFields(request));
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
      const { volume, puzzle } = this.limits.challenge(network, input.challenge, now);
      if (puzzle)
        return response(
          form,
          entry(offer, input.previous, `<label>${puzzle}<input name="challenge" required></label>`),
        );
      const location = offer.location_id;
      const limited = () => this.limits.limited(addressKey, location);
      if (volume >= 8 || limited()) return prompt(attempt);
      if (
        !this.confirmed.has(token) &&
        (!existing ||
          (existing.addressKey === addressKey &&
            existing.sends < 3 &&
            existing.failures < MOST_MISTAKES &&
            now - existing.requested >= MINUTE))
      ) {
        const receipt = existing?.receipt ?? crypto.randomUUID();
        const choice = await this.keys.choiceToken(receipt);
        const { address } = input;
        const prepare = { step: "prepare" as const, receipt, fingerprint, address };
        if (!(await this.pool.sampleReviewPlace(token, prepare))) return prompt(attempt);
        if (
          !today() ||
          this.pending.get(token) !== existing ||
          this.confirmed.has(token) ||
          limited() ||
          this.limits.volume(network) !== volume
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
        this.limits.record({ network, place: location, addressKey, at: now });
        const origin = new URL(request.url).origin;
        this.outbox(
          input.address,
          verificationEmail({
            business: offer.business,
            code,
            stop: `${origin}/opt-out/${choice}`,
            privacy: `${origin}/privacy`,
          }),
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
      row.failures >= MOST_MISTAKES ||
      now - row.requested >= 10 * MINUTE
    )
      return prompt(input.attempt);
    if (row.codeKey !== codeKey) {
      // The last mistake ends the attempts, and with them any use of the address.
      if (++row.failures === MOST_MISTAKES)
        await this.pool.sampleReviewPlace(token, { step: "forget", receipt: row.receipt });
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
        consent_version: CUSTOMER_WORDING_VERSION,
      }))
    ) {
      // The code is used up and no request was made, so nothing needs the address.
      await this.pool.sampleReviewPlace(token, { step: "forget", receipt: receiptId });
      return closed();
    }
    this.confirmed.set(token, false);
    return response(
      form,
      `<p>Email verified for this sample request for ${date} at 10 a.m. (${escaped(offer.zone)}). No message is scheduled.</p>` +
        cancel(receiptId),
    );
  }
}
