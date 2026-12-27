import {
  CRITICAL_INCIDENTS,
  type ReviewAdvisory,
  type ReviewIncident,
  type ReviewMonitor,
  type ReviewNotices,
} from "@nearcited/shared";

/** The operator's own names for what went wrong. */
export const INCIDENTS: Record<ReviewIncident["kind"], string> = {
  unauthorized: "Email nobody agreed to",
  duplicate: "Second email to one customer",
  misdirected: "Email to the wrong person",
  post_stop: "Email after a stop",
  suppression: "Stop not carried out",
  breach: "Suspected breach",
  complaints: "Spam reports not taken in",
  overdue_deletion: "Information not deleted in time",
  delivery_failures: "Most deliveries failing",
  sensitive_intake: "Sensitive information received",
  eligibility: "Ineligible business still asking",
  rates: "Bounces or spam reports near the limit",
};
export const ADVISORIES: Record<ReviewAdvisory["kind"], string> = {
  volume: "Far more invitations than usual",
  exclusions: "Unusual share of customers left out",
  rates: "Bounces or spam reports getting high",
  uncertain: "Deliveries nobody can confirm",
  capacity: "Most of the month’s requests used",
  renewal: "Verification or agreement due for renewal",
  stops: "Marketing stop not carried out",
  quarter: "Quarterly review due",
};

/** Failures that suspend every business wherever they are reported. */
export const isCritical = (kind: ReviewIncident["kind"]): boolean =>
  CRITICAL_INCIDENTS.some((known) => known === kind);

/** The counts to show, in the order a request goes through them. */
export const COUNTS: { key: keyof ReviewMonitor["requests"]; label: string }[] = [
  { key: "invitations", label: "Invitations" },
  { key: "code_requests", label: "Codes requested" },
  { key: "verified", label: "Verified" },
  { key: "abandoned", label: "Given up before verifying" },
  { key: "handed_over", label: "Handed to the mail service" },
  { key: "delivered", label: "Delivered" },
  { key: "retries", label: "Retries" },
  { key: "failed", label: "Failed" },
  { key: "unresolved", label: "Outcome unknown" },
  { key: "expired", label: "Expired" },
  { key: "cancelled", label: "Cancelled by the customer" },
  { key: "excluded", label: "Left out by the business" },
  { key: "duplicates_prevented", label: "Repeats prevented" },
];

/** A share as a percentage that keeps a small one from reading as none. */
export function rate(part: number, whole: number): string {
  if (whole === 0) return "None sent";
  const percent = (part / whole) * 100;
  return `${part} (${percent > 0 && percent < 0.01 ? "under 0.01" : Number(percent.toFixed(2))}%)`;
}

type Step = "owner" | "counsel" | "assess" | "notified" | "fixed" | "retested" | "close";
/** What is still to do on an incident, the next first. Nothing once it is closed. */
export function stepsLeft(i: ReviewIncident): Step[] {
  if (i.closed_at) return [];
  const grave = i.severity === "critical" || i.kind === "sensitive_intake";
  const left: Step[] = [];
  if (grave && !i.owner_at) left.push("owner");
  if (grave && !i.counsel_at) left.push("counsel");
  if (grave && !i.assessed_at) left.push("assess");
  if (i.notify === "required" && !i.notified_at) left.push("notified");
  if (!i.fixed_at) left.push("fixed");
  if (!i.retested_at) left.push("retested");
  left.push("close");
  return left;
}

export interface Notice {
  title: string;
  body: string;
}
/** What an owner is told beside a suspension. A suspension says the rest. */
export function noticesOf({ paused, ended, watch }: ReviewNotices): Notice[] {
  const shown: Notice[] = [];
  if (ended)
    shown.push({
      title: "Automated review requests have ended for this business",
      body: "Our terms were broken again after an earlier suspension, so correcting it won’t bring them back. If we’re mistaken, say why in your appeal. Your printed code and links straight to the review form still work.",
    });
  if (paused)
    shown.push({
      title: "Review requests are paused",
      body: "We’re checking a problem, and there’s nothing you need to do. Requests already waiting go out only if we finish before their time. Your printed code still works, and customers can still use their privacy choices.",
    });
  if (watch.includes("volume"))
    shown.push({
      title: "You’re making far more invitations than usual",
      body: "Make one link for each completed visit. If this wasn’t your staff, check who can sign in.",
    });
  if (watch.includes("rates"))
    shown.push({
      title: "Too many review emails are bouncing or being reported as spam",
      body: "Ask customers to type their own address, and offer the email only to people who want it. We pause requests if this goes on.",
    });
  return shown;
}
