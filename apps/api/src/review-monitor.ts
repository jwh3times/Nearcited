import type { ReviewAdvisory, ReviewAlert, ReviewMonitor } from "@nearcited/shared";
import type { Email } from "./email/report";
import type { Store } from "./store/types";

/**
 * Tells the operator what the database found wrong with review requests (ADR 0043). The database
 * has already stopped them by the time any of this runs, so an email that fails holds nothing up.
 * No message names a business or a customer: each says what happened, and the page says where.
 */

export interface Watching {
  store: Pick<Store, "watchReviews" | "containReviews" | "reviewAlertsTold" | "reviewDigest">;
  /** The address the operator reads. */
  to: string | null;
  send: ((to: string[], email: Email) => Promise<void>) | undefined;
  appUrl: string;
  /** What the email provider's reports are recorded with, or null where none can be taken. */
  stopKey: string | null;
}

const HAPPENED: Record<ReviewAlert["kind"], string> = {
  unauthorized: "An email went out, or nearly did, that nobody had agreed to",
  duplicate: "A customer was sent a second email, or nearly was",
  misdirected: "An email went to the wrong person",
  post_stop: "An email nearly went to someone who had said stop",
  suppression: "Someone said stop and their request was still waiting",
  breach: "A breach of customers’ information is suspected",
  complaints: "Bounces and spam reports can’t be taken in",
  overdue_deletion: "A customer’s information was not deleted in time",
  delivery_failures: "Most of a business’s emails are failing",
  sensitive_intake: "Sensitive information came in that should not have",
  eligibility: "A business that may not ask for reviews still has requests waiting",
  rates: "Bounces or spam reports are near the email provider’s limit",
};
const STOPPED: Record<ReviewAlert["scope"], string> = {
  service: "every business",
  organization: "one organization",
  location: "one location",
};
const ADVICE: Record<ReviewAdvisory["kind"], string> = {
  volume: "making far more invitations than usual",
  exclusions: "leaving out an unusual share of customers",
  rates: "bounces or spam reports getting high",
  uncertain: "deliveries nobody can confirm",
  capacity: "most of the month’s requests used",
  renewal: "verification or agreement due for renewal",
  stops: "a marketing stop the business has not carried out",
  quarter: "last quarter’s compliance review is due",
};

const stopped = ({ severity, scope }: ReviewAlert) =>
  `Review requests are ${severity === "critical" ? "suspended" : "paused"} for ${STOPPED[scope]}.`;
const operatorPage = (appUrl: string) => `${appUrl.replace(/\/$/, "")}/operator`;

export function buildReviewAlertEmail(alerts: readonly ReviewAlert[], appUrl: string): Email {
  const critical = alerts.some((alert) => alert.severity === "critical");
  return {
    subject: `${critical ? "Critical" : "Urgent"}: review requests ${critical ? "suspended" : "paused"}`,
    text: [
      ...alerts.flatMap((alert) => [`${HAPPENED[alert.kind]}.`, stopped(alert), ""]),
      "Open the incident, record who was told and what was decided, and fix the cause:",
      operatorPage(appUrl),
    ].join("\n"),
  };
}

/** The day's list, or null when there is nothing to say. */
export function buildReviewDigestEmail(monitor: ReviewMonitor, appUrl: string): Email | null {
  const open = monitor.incidents.filter((incident) => !incident.closed_at);
  if (open.length + monitor.advisories.length === 0) return null;
  const counts = new Map<ReviewAdvisory["kind"], number>();
  for (const { kind } of monitor.advisories) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  const { sent, bounces, complaints } = monitor.rates;
  return {
    subject: "Review requests: what to look at today",
    text: [
      ...(open.length > 0
        ? ["Still open:", ...open.map((incident) => `  ${HAPPENED[incident.kind]}.`), ""]
        : []),
      ...(counts.size > 0
        ? ["Worth a look:", ...[...counts].map(([kind, n]) => `  ${n}: ${ADVICE[kind]}`), ""]
        : []),
      `Last 30 days: ${sent} sent, ${bounces} bounced, ${complaints} reported as spam.`,
      "",
      operatorPage(appUrl),
    ].join("\n"),
  };
}

/**
 * Looks for a failed safeguard and tells the operator of each. The log always says so. One that was
 * not emailed is told again at every sweep until it is.
 */
export async function watchReviewRequests(watching: Watching): Promise<void> {
  const { store, to, send, appUrl, stopKey } = watching;
  try {
    const alerts = await store.watchReviews(stopKey);
    // Nothing more is handed over already. Trouble ending what waits must not keep the news back.
    await store
      .containReviews()
      .catch((error) =>
        console.error("Ending suspended review requests failed, will retry", error),
      );
    if (alerts.length === 0) return;
    for (const alert of alerts)
      console.error(`Review request incident ${alert.id}: ${alert.kind}. ${stopped(alert)}`);
    if (!send || !to) return;
    await send([to], buildReviewAlertEmail(alerts, appUrl));
    await store.reviewAlertsTold(alerts.map((alert) => alert.id));
  } catch (error) {
    // The rest of the sweep has deadlines of its own.
    console.error("Watching review requests failed, will retry", error);
  }
}

/** Once a day, what is open and what deserves a look. */
export async function sendReviewDigest(watching: Watching): Promise<void> {
  const { store, to, send, appUrl } = watching;
  try {
    const email = buildReviewDigestEmail(await store.reviewDigest(), appUrl);
    if (!email) return;
    if (send && to) await send([to], email);
    else console.warn(email.text);
  } catch (error) {
    console.error("The digest of review requests failed", error);
  }
}
