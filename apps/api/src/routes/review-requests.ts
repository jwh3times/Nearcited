import {
  isConfidentialCategory,
  type Location,
  type LocationFoundAnswers,
  type LocationReviewRequests,
  MerchantChangeSchema,
  type Organization,
  qualifyingSites,
  REVIEW_REQUESTS_ALLOWANCE,
  type ReviewAppealed,
  ReviewAppealInputSchema,
  ReviewLinkInputSchema,
  type ReviewRequestSettings,
  type ReviewRequestsBar,
  ReviewRequestsInputSchema,
  type ReviewSite,
  receiptAddress,
  SCAN_WINDOW,
} from "@nearcited/shared";
import { type Context, Hono } from "hono";
import type { AppEnv } from "../app";
import { ApiError, notFound } from "../errors";
import { usesSampleData } from "../providers";
import type { KeptReviewRequests, Store } from "../store/types";
import { citedIn } from "../tasks";
import { parseJson, uuidParam } from "../validation";
import { requireLocation } from "./locations";

/**
 * A location's review requests (issue #290, part of #146): the receipt address its owner copies
 * receipts to, the site a customer is asked to review the business on, and where a reply goes.
 * Any member reads them; only an owner or admin turns them on, replaces the receipt address, and
 * turns them off, as any connection is removed. Nothing is received or sent yet.
 */
export const reviewRequestRoutes = new Hono<AppEnv>();

const APPEAL_REFUSED: Record<Exclude<ReviewAppealed, "received">, [409 | 422, string]> = {
  open: [409, "Your appeal is already with us."],
  lifted: [409, "This suspension was already lifted."],
  unusable: [422, "Say what you changed in up to 2,000 characters, with no email addresses."],
};

reviewRequestRoutes.post("/locations/:locationId/review-links", async (c) => {
  const id = uuidParam(c, "locationId", "Location");
  const declaration = await parseJson(c, ReviewLinkInputSchema);
  const token = await c.get("store").issueReviewLink(id, declaration.transaction_id);
  if (!token) throw notFound("Location or Google review form");
  return c.json({ token });
});

/** What suspends the location's review requests, for its owner. It names no customer. */
reviewRequestRoutes.get("/locations/:locationId/review-suspensions", async (c) => {
  const id = uuidParam(c, "locationId", "Location");
  const suspensions = await c.get("store").reviewSuspensionsAt(id);
  if (!suspensions) throw notFound("Location");
  return c.json({ suspensions });
});

/** Whether requests are paused or ended here, and what the owner should look at. */
reviewRequestRoutes.get("/locations/:locationId/review-notices", async (c) => {
  const id = uuidParam(c, "locationId", "Location");
  const notices = await c.get("store").reviewNoticesAt(id);
  if (!notices) throw notFound("Location");
  return c.json(notices);
});

/** An owner's appeal. What it says goes to the operator alone, and into no log. */
reviewRequestRoutes.post("/review-suspensions/:suspensionId/appeals", async (c) => {
  const id = uuidParam(c, "suspensionId", "Suspension");
  const { statement } = await parseJson(c, ReviewAppealInputSchema);
  const outcome = await c.get("store").appealReviewSuspension(id, statement);
  if (!outcome) throw notFound("Suspension");
  if (outcome !== "received") {
    const [status, message] = APPEAL_REFUSED[outcome];
    throw new ApiError(status, outcome, message);
  }
  return c.json({ outcome }, 201);
});

reviewRequestRoutes.get("/locations/:locationId/review-capacity", async (c) => {
  const id = uuidParam(c, "locationId", "Location");
  const store = c.get("store");
  const capacity = await store.reviewCapacity(id);
  return c.json(capacity);
});

reviewRequestRoutes.get("/locations/:locationId/merchant-renewal", async (c) => {
  const store = c.get("store");
  const id = uuidParam(c, "locationId", "Location");
  const renewal = await store.merchantRenewal(id);
  if (!renewal) await requireLocation(store, id);
  return c.json(renewal);
});

reviewRequestRoutes.get("/locations/:locationId/merchant-setup", async (c) => {
  const setup = await c.get("store").merchantSetup(uuidParam(c, "locationId", "Location"));
  return c.json(setup);
});

reviewRequestRoutes.put("/locations/:locationId/merchant-setup", async (c) => {
  const change = await parseJson(c, MerchantChangeSchema);
  const setup = await c.get("store").merchantSetup(uuidParam(c, "locationId", "Location"), change);
  if (!setup)
    throw new ApiError(
      409,
      "setup_changed",
      "Check your entries against the verified details and reload if setup has changed.",
    );
  return c.json(setup);
});

reviewRequestRoutes.get("/locations/:locationId/business-review", async (c) => {
  const review = await c.get("store").businessReview(uuidParam(c, "locationId", "Location"));
  if (!review) throw notFound("Location");
  return c.json(review);
});

function simulation(c: Context<AppEnv>, organization: Organization): boolean {
  return usesSampleData(c.env) || organization.is_test;
}

/** The sites a location's review requests may ask for, the one its answers cited most first. */
async function sitesFor(
  c: Context<AppEnv>,
  store: Store,
  organization: Organization,
  location: Location,
): Promise<ReviewSite[]> {
  // Generated and real results never share a window, as on the location's own page.
  const sample = simulation(c, organization);
  const [listings, recent] = await Promise.all([
    store.listListings(location.id),
    store.listRecentResults(location.id, SCAN_WINDOW, sample),
  ]);
  return qualifyingSites(listings, citedIn(recent, location.website).sources);
}

/** What stands in the way of turning a location's review requests on, or null where nothing does. */
function barred(
  organization: Organization,
  location: Location,
  sites: readonly ReviewSite[],
): ReviewRequestsBar | null {
  if (organization.allowances[REVIEW_REQUESTS_ALLOWANCE] === undefined) return "not_included";
  if (location.time_zone === null) return "no_time_zone";
  if (isConfidentialCategory(location.primary_category)) return "confidential";
  if (sites.length === 0) return "no_site";
  return null;
}

const BARRED: Record<ReviewRequestsBar, ApiError> = {
  disabled: new ApiError(422, "connection_unavailable", "Automated review requests are disabled."),
  not_included: new ApiError(
    422,
    "connection_unavailable",
    "This organization's plan does not include review requests.",
  ),
  no_time_zone: new ApiError(
    422,
    "no_time_zone",
    "Set this location's time zone under Settings first: a request is sent at a time of its day.",
  ),
  confidential: new ApiError(
    422,
    "confidential",
    "Review requests are not offered to a business whose list of customers is confidential, such as a clinic or a law firm.",
  ),
  no_site: new ApiError(
    422,
    "no_site",
    "Add this location's listing on Google, BBB or Trustpilot first, so there is a review form to send customers to.",
  ),
};

/**
 * Review requests as a member is sent them, for the location they were read for: with the receipt
 * address written out whole.
 */
function sentReviewRequests(location: Location, kept: KeptReviewRequests): ReviewRequestSettings {
  return {
    connection_id: kept.connection_id,
    location_id: location.id,
    receipt_address: receiptAddress(kept.receipt_address),
    address_made_at: kept.address_made_at,
    site: kept.site,
    reply_to: kept.reply_to,
    turned_on_by_email: kept.connected_by_email,
    turned_on_at: kept.connected_at,
    status: kept.status,
    paused_at: kept.paused_at,
  };
}

/**
 * Refuses a caller who can read the location but not change its review requests: a plain member,
 * or the operator reading through.
 */
async function requireManager(store: Store, organizationId: string) {
  if (!(await store.managesConnections(organizationId))) {
    throw new ApiError(
      403,
      "owners_and_admins_only",
      "Only an owner or admin turns review requests on or changes them.",
    );
  }
}

/** A location's review requests, for anyone who can read the location. */
reviewRequestRoutes.get("/locations/:locationId/review-requests", async (c) => {
  const store = c.get("store");
  const location = await requireLocation(store, uuidParam(c, "locationId", "Location"));
  const organization = await store.getOrganization(location.organization_id);
  if (!organization) throw notFound("Location");
  const [sites, canManage, kept] = await Promise.all([
    sitesFor(c, store, organization, location),
    store.managesConnections(organization.id),
    store.getLocationReviewRequests(location.id),
  ]);
  const sample = simulation(c, organization);
  return c.json({
    barred: sample ? barred(organization, location, sites) : "disabled",
    can_manage: canManage,
    settings: sample && kept ? sentReviewRequests(location, kept) : null,
    sites,
    reply_to: c.get("user").email ?? null,
  } satisfies LocationReviewRequests);
});

/**
 * Turns a location's review requests on, which approves the wording as it stands. Owner or admin
 * only. Refused with the reason for a location that has no time zone, whose category is a
 * confidential one or that has no listing to ask for a review on, for a site that is not one of
 * those, and without the owner's word that the list of customers is not confidential.
 */
reviewRequestRoutes.post("/locations/:locationId/review-requests", async (c) => {
  const store = c.get("store");
  const location = await requireLocation(store, uuidParam(c, "locationId", "Location"));
  const organization = await store.getOrganization(location.organization_id);
  if (!organization) throw notFound("Location");
  await requireManager(store, organization.id);
  if (!simulation(c, organization)) throw BARRED.disabled;
  const input = await parseJson(c, ReviewRequestsInputSchema);
  if (await store.getLocationReviewRequests(location.id)) {
    throw new ApiError(
      409,
      "already_connected",
      "Review requests are on for this location already.",
    );
  }
  const sites = await sitesFor(c, store, organization, location);
  const bar = barred(organization, location, sites);
  if (bar) throw BARRED[bar];
  if (!sites.some((site) => site.site === input.site)) {
    throw new ApiError(
      422,
      "not_a_site",
      "Choose one of the sites where this location has a listing with a review form.",
    );
  }

  const made = await store.turnOnReviewRequests({
    id: crypto.randomUUID(),
    location_id: location.id,
    site: input.site,
    reply_to: input.reply_to,
    confirmed: input.confirmed,
  });
  if (!made) throw notFound("Location");
  const kept = await store.getLocationReviewRequests(location.id);
  if (!kept) throw notFound("Location");
  return c.json(sentReviewRequests(location, kept), 201);
});

/**
 * Gives a location's review requests a new receipt address. Owner or admin only. The old one is
 * nobody's from then on, so a receipt copied to it reaches nothing.
 */
reviewRequestRoutes.post("/locations/:locationId/review-requests/address", async (c) => {
  const store = c.get("store");
  const location = await requireLocation(store, uuidParam(c, "locationId", "Location"));
  await requireManager(store, location.organization_id);
  const organization = await store.getOrganization(location.organization_id);
  if (!organization || !simulation(c, organization)) throw BARRED.disabled;
  const kept = await store.replaceReceiptAddress(location.id);
  if (!kept) throw notFound("Review requests");
  return c.json(sentReviewRequests(location, kept));
});

/**
 * A location's found answers over the months shown, for anyone who can read the location: how many
 * customers who followed a review request said each way they found the business, by month (issue
 * #148). A test organization's, and every one in a deployment on sample data, are the made-up ones.
 */
reviewRequestRoutes.get("/locations/:locationId/found-answers", async (c) => {
  const store = c.get("store");
  const location = await requireLocation(store, uuidParam(c, "locationId", "Location"));
  const organization = await store.getOrganization(location.organization_id);
  if (!organization) throw notFound("Location");
  const sampleData = simulation(c, organization);
  const first = organization.is_test ? await store.firstReviewInvitationAt(location.id) : null;
  const started = first ?? (await store.getLocationReviewRequests(location.id))?.connected_at;
  let mentions: LocationFoundAnswers["mentions"];
  if (started) {
    const start = Date.parse(started);
    const recent = await store.listRecentResults(location.id, SCAN_WINDOW, sampleData);
    const totals = { before: { checks: 0, named: 0 }, since: { checks: 0, named: 0 } };
    for (const answer of recent.flat()) {
      if (!answer.shown) continue;
      const period = Date.parse(answer.sampled_at) < start ? totals.before : totals.since;
      period.checks++;
      if (answer.mentioned) period.named++;
    }
    if (totals.before.checks || totals.since.checks) mentions = totals;
  }
  return c.json({
    mentions,
    months: await store.getLocationFoundAnswers(location.id, sampleData),
    sample_data: sampleData,
  } satisfies LocationFoundAnswers);
});
