import {
  type ReviewDeliveryEvent,
  ReviewDeliveryEventSchema,
  type StopReason,
} from "@nearcited/shared";
import { z } from "zod";
import { REVIEW_REQUEST_TAG } from "./review-request";

/**
 * Hard bounces and complaints stop every organization asking that address again.
 * Tagged delivery events also reconcile simulated requests. The report arrives with no
 * signed-in user, and only its signature says it came from Resend, so nothing in it counts until
 * that is checked.
 */

/** The report is not signed with this deployment's secret, or not recently. */
export class DeliveryReportSignatureError extends Error {}

/** How far a report's timestamp may be from now: a replay older than this is refused. */
const TOLERANCE_SECONDS = 5 * 60;

const encoder = new TextEncoder();

/** The Standard Webhooks headers a report is signed with, as the request carried them. */
export interface SignedHeaders {
  id: string | null;
  timestamp: string | null;
  signature: string | null;
}

const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/**
 * Checks a Standard Webhooks signature, as Resend signs its webhooks: HMAC-SHA256, keyed by the
 * secret after `whsec_`, over `id.timestamp.body`, base64, one of the space-separated `v1,`
 * signatures. Throws where it does not verify.
 */
async function verify(
  body: string,
  headers: SignedHeaders,
  secret: string,
  now: Date,
): Promise<void> {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature || !/^\d+$/.test(timestamp)) {
    throw new DeliveryReportSignatureError("The report is not signed.");
  }
  if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) {
    throw new DeliveryReportSignatureError("The report's timestamp is too far from now.");
  }
  let key: CryptoKey;
  try {
    key = await crypto.subtle.importKey(
      "raw",
      fromBase64(secret.replace(/^whsec_/, "")),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
  } catch {
    throw new DeliveryReportSignatureError("The webhook secret is not one.");
  }
  const signed = encoder.encode(`${id}.${timestamp}.${body}`);
  for (const candidate of signature.split(" ")) {
    const [version, value] = candidate.split(",");
    if (version !== "v1" || !value || !/^[A-Za-z0-9+/]+=*$/.test(value)) continue;
    // A constant-time comparison.
    if (await crypto.subtle.verify("HMAC", key, fromBase64(value), signed)) return;
  }
  throw new DeliveryReportSignatureError("The signature did not verify.");
}

const ReportSchema = z.object({
  type: z.string(),
  data: z.object({
    email_id: z.unknown().optional(),
    to: z.array(z.string()).default([]),
    tags: z.record(z.string(), z.string()).nullish(),
    bounce: z.object({ type: z.string() }).nullish(),
  }),
});

/** The address in `Name <address>`, or the whole of it, as the provider writes a recipient. */
const addressOf = (recipient: string) =>
  (recipient.match(/<([^<>]+)>\s*$/)?.[1] ?? recipient).trim();

/**
 * Read stops independently of delivery metadata so old messages and malformed
 * delivery tags never prevent suppression. Opens and clicks cannot confirm delivery. Throws
 * `DeliveryReportSignatureError` where the report is not signed with `secret`.
 */
export async function readDeliveryReport(
  body: string,
  headers: SignedHeaders,
  secret: string,
  now = new Date(),
): Promise<{ reason?: StopReason; addresses: string[]; delivery?: ReviewDeliveryEvent } | null> {
  await verify(body, headers, secret, now);
  let report: z.infer<typeof ReportSchema>;
  try {
    report = ReportSchema.parse(JSON.parse(body));
  } catch {
    return null;
  }
  const { data } = report;
  if (data.tags?.[REVIEW_REQUEST_TAG.name] !== REVIEW_REQUEST_TAG.value) return null;
  const addresses = data.to.map(addressOf).filter((address) => address.includes("@"));
  if (addresses.length === 0) return null;
  const hard = report.type === "email.bounced" && data.bounce?.type === "Permanent";
  const reason = report.type === "email.complained" ? "complaint" : hard ? "bounce" : undefined;
  const event =
    report.type === "email.sent"
      ? "accepted"
      : report.type === "email.delivered"
        ? "delivered"
        : hard || report.type === "email.failed"
          ? "failed"
          : undefined;
  const delivery = ReviewDeliveryEventSchema.safeParse({
    action_id: data.tags.delivery,
    provider_id: data.email_id,
    event,
  });
  return reason || delivery.success ? { reason, addresses, delivery: delivery.data } : null;
}
