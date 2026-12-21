import { type Asking, askingKeys, type ReviewRequestMessage } from "../actions/review-requests";
import type { Env } from "../env";
import { usesSampleData } from "../providers";

/** The tag every review request carries, so the provider's reports on it can be told apart. */
export const REVIEW_REQUEST_TAG = { name: "kind", value: "review_request" } as const;

/**
 * A review request as it is handed to the mail service: from the product's sending address under
 * the business's name, with replies going to the location's reply address. The name is quoted, so
 * nothing in it can add an address or a header. Its headers name the one-click unsubscribe
 * (RFC 8058), and its tag marks it as a review request for the provider's reports.
 */
export function reviewRequestPayload(from: string, message: ReviewRequestMessage) {
  const name = message.from_name
    .replace(/[\r\n]+/g, " ")
    .replace(/[\\"]/g, "\\$&")
    .trim();
  return {
    from: `"${name}" <${from}>`,
    to: [message.to],
    replyTo: message.reply_to,
    subject: message.subject,
    text: message.text,
    headers: {
      "List-Unsubscribe": `<${message.unsubscribe}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
    tags: [REVIEW_REQUEST_TAG] as { name: string; value: string }[],
  };
}

/**
 * No receipt establishes customer consent. Keep signing keys for existing links and sample
 * actions, but never supply a delivery adapter, even on a fully configured deployment.
 */
export async function reviewRequestsOf(env: Env): Promise<Asking | undefined> {
  const keys = await askingKeys(env.CONNECTIONS_KEY, env.REVIEW_LINK_KEYS?.split(","));
  return keys ? { keys, appUrl: env.APP_URL, sampleData: usesSampleData(env) } : undefined;
}
