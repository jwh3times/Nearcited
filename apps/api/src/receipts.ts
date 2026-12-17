import { sampleReceipts } from "@nearcited/shared";
import type { Store } from "./store/types";

/** A copied receipt cannot establish consent. Reject it before reading any customer data. */
export function receiveEmail(message: Pick<ForwardableEmailMessage, "setReject">): void {
  message.setReject("Receipt forwarding is disabled.");
}

/**
 * Makes up the day's receipts for a test organization's review requests, or any on a deployment
 * on sample data, as though its owner's tool had copied them: from a sender that waits to be
 * confirmed like any other. Nothing is received. Returns how many were kept.
 */
export async function receiveSampleReceipts(
  connectionId: string,
  location: { id: string; time_zone: string | null },
  { store, now }: { store: Store; now?: Date },
): Promise<number> {
  let kept = 0;
  for (const receipt of sampleReceipts(location.id, location.time_zone, now ?? new Date())) {
    const outcome = await store.receiveReceipt({
      connection_id: connectionId,
      ...receipt,
      sample: true,
    });
    if (outcome === "ready" || outcome === "held") kept++;
  }
  return kept;
}
