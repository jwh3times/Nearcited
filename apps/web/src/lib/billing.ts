import {
  ALLOWANCE_KINDS,
  allowanceLines,
  type Organization,
  type OrganizationAccount,
  PLAN_ASSISTANTS,
  type Plan,
  type PlanAssistant,
  STRONGER_MODELS_ALLOWANCE,
  type Tier,
} from "@nearcited/shared";

/**
 * The prices something is sold at: the plan, each location beyond those it includes, and a
 * stronger model for each location paid for, on each assistant.
 */
type Prices = Pick<Plan, "price_cents" | "extra_location_price_cents" | "stronger_price_cents">;

/**
 * What a plan costs a month, in US cents, for a number of locations and with Stronger on
 * `stronger` assistants. `prices` is for a subscriber still paying what the plan was sold at when
 * they joined. The locations paid for are never fewer than the plan includes.
 */
export function monthlyCents(
  plan: Plan,
  locations: number,
  prices: Prices = plan,
  stronger = 0,
): number {
  const paid = Math.max(plan.included_locations, locations);
  return (
    prices.price_cents +
    (paid - plan.included_locations) * (prices.extra_location_price_cents ?? 0) +
    stronger * paid * (prices.stronger_price_cents ?? 0)
  );
}

/** Dollars as typed, "29" or "29.50", in cents. NaN for anything else, which no schema accepts. */
export function dollarsToCents(typed: string): number {
  const match = /^\$?\s*(\d{1,7})(?:\.(\d{1,2}))?$/.exec(typed.trim());
  if (!match) return Number.NaN;
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

/** Cents as dollars to type back: "29" for a whole number, "29.50" otherwise. */
export function centsToDollars(cents: number): string {
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

/** "$29", "$12.50": a price in whole dollars when it is one. */
export function formatPrice(cents: number): string {
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}

/** Who is looking at the price list. Null is a visitor who is not signed in. */
export type PricingViewer = {
  /** Null while an account has not made its organization yet. */
  organization: Organization | null;
  /** Null until it has loaded. */
  account: OrganizationAccount | null;
} | null;

/**
 * What a plan on the price list offers the person looking at it.
 *
 * - `sign-in`: a visitor, who signs in first and comes back to the plan.
 * - `finish-setup`: an account with no organization yet.
 * - `current`: the plan the organization is on.
 * - `subscribe`: the owner can go to checkout for it.
 * - `change`: a subscriber can move to it, or change how many locations they pay for on it.
 * - `manage`: a subscriber cancels on the provider's account pages, which is how to go free.
 * - `owner-only`: a member, who can read the prices but not buy.
 * - `unavailable`: nobody can subscribe in this deployment.
 * - `none`: nothing to offer, such as the free plan to an organization not on it.
 */
export type PlanOffer =
  | "sign-in"
  | "finish-setup"
  | "current"
  | "subscribe"
  | "change"
  | "manage"
  | "owner-only"
  | "unavailable"
  | "none";

export function planOffer(plan: Plan, viewer: PricingViewer): PlanOffer {
  if (!viewer) return "sign-in";
  const { organization, account } = viewer;
  if (!organization) return "finish-setup";
  const subscribed = account?.billing?.subscribed === true;
  // A subscriber's own plan is still something to change: the locations paid for on it.
  if (organization.plan_key === plan.key && !subscribed) return "current";
  // A test organization pays for nothing, and until the account loads nothing is known.
  if (organization.is_test || !account) return "none";
  if (!account.billing) return organization.plan_key === plan.key ? "current" : "owner-only";
  if (account.billing.cancels_at) return "none";
  if (subscribed) return plan.price_cents === 0 ? "manage" : "change";
  // Moving to the free plan is cancelling, which an organization with no subscription cannot do.
  if (plan.price_cents === 0) return "none";
  return account.billing.available ? "subscribe" : "unavailable";
}

const PENDING_PLAN = "nearcited.pending-plan";

/** Remembers the plan a visitor chose, so the price list can come back to it after sign-in. */
export function rememberPlan(key: string): void {
  try {
    localStorage.setItem(PENDING_PLAN, key);
  } catch {
    // Storage can be turned off. The visitor then lands on their account, not the price list.
  }
}

/** The plan a visitor chose before signing in, once: reading it forgets it. */
export function takeRememberedPlan(): string | null {
  try {
    const key = localStorage.getItem(PENDING_PLAN);
    if (key) localStorage.removeItem(PENDING_PLAN);
    return key;
  } catch {
    return null;
  }
}

export const PLAN_LOSS =
  "Excess locations and prompts pause and stay readable. Most paused connections expire after 30 days. Hosted pages can stay visible for 30 days and redirect for another 90 days before removal. Losing review requests immediately deletes stored customer contacts and ends waiting requests. Opt-outs remain in force.";

export function cancellationNotice(end: string, renewal: string | null): string {
  return renewal
    ? `Your plan renews on ${formatDay(renewal)} and ends on ${formatDay(end)}.`
    : `Your paid plan ends on ${formatDay(end)} and will not renew.`;
}

/** What to tell an owner about a subscription that needs something from them, or null. */
export function billingWarning(status: string | null): string | null {
  if (status === "past_due") {
    return "Your last payment did not go through. We are trying again; update your payment method to keep your plan.";
  }
  if (status === "unpaid" || status === "canceled") {
    return `Your subscription has ended. You are on the free plan. ${PLAN_LOSS}`;
  }
  return null;
}

const longDate = new Intl.DateTimeFormat(undefined, { dateStyle: "long" });

/** "November 9, 2026": a day, without a time. */
export function formatDay(iso: string): string {
  return longDate.format(new Date(iso));
}

/** Example only. Checkout can finish later, so the provider supplies the actual end. */
export function firstPaidMonthEnd(start: Date): string {
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 2, 0));
  end.setUTCDate(Math.min(start.getUTCDate(), end.getUTCDate()));
  return end.toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });
}

/** A count of locations in words: "1 location", "4 locations". */
export function locationCount(count: number): string {
  return count === 1 ? "1 location" : `${count} locations`;
}

/**
 * What a plan includes, as lines of the price list. Stronger is said with its price, which is a
 * month for each location, on each assistant on it, or as available while the plan has no price
 * for it yet.
 */
export function priceListLines(plan: Plan): string[] {
  const { [STRONGER_MODELS_ALLOWANCE]: _, ...kinds } = ALLOWANCE_KINDS;
  const lines = allowanceLines(plan.allowances, kinds);
  if (plan.allowances[STRONGER_MODELS_ALLOWANCE] === true) {
    lines.push(
      plan.stronger_price_cents === null
        ? "Stronger models available"
        : `Stronger models: ${formatPrice(plan.stronger_price_cents)} a month for each location, on each assistant`,
    );
  }
  return lines;
}

/** The assistants paid Stronger on once one of them is put on `tier`, in a fixed order. */
export function strongerChange(
  paid: readonly PlanAssistant[],
  surface: PlanAssistant,
  tier: Tier,
): PlanAssistant[] {
  return PLAN_ASSISTANTS.filter((candidate) =>
    candidate === surface ? tier === "stronger" : paid.includes(candidate),
  );
}

/**
 * What a stronger model costs the owner, said once for the assistants it is offered `on`: the
 * rate for each location, and what it comes to for the locations paid for, once they are known.
 */
export function strongerPrice(
  on: readonly string[],
  priceCents: number,
  locations: number | null,
): string {
  const model = `A stronger model on ${on.length === 1 ? on[0] : "an assistant"}`;
  const rate = `${formatPrice(priceCents)} a month`;
  if (locations === null) return `${model} is ${rate} for each location, before tax.`;
  if (locations === 1) return `${model} is ${rate} for your location, before tax.`;
  const total = `${formatPrice(priceCents * locations)}${on.length === 1 ? "" : " for each assistant"}`;
  return `${model} is ${rate} for each of your ${locations} locations (${total}), before tax.`;
}
