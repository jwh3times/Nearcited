import {
  ATTENTION_WINDOW_MS,
  AuditInputSchema,
  BusinessDecisionSchema,
  buildAccounts,
  buildOperatorOverview,
  buildOperatorPlans,
  buildSpend,
  keepUnknownAllowances,
  monthOf,
  monthStart,
  type OperatorAccounts,
  type OperatorAudit,
  type OperatorOverview,
  type OperatorPlan,
  type OperatorSpend,
  OrganizationLimitsSchema,
  type PlanAssistant,
  PlanChangeInputSchema,
  type PlanImpact,
  PlanPricesInputSchema,
  PlanSettingsSchema,
  PriceChangeInputSchema,
  type PrivacyStepped,
  PrivacyStepSchema,
  planImpact,
  type ReviewIncidentStepped,
  ReviewIncidentStepSchema,
  ReviewSuspensionSchema,
  type ReviewSuspensionStepped,
  ReviewSuspensionStepSchema,
  reductions,
  SURFACE_LABELS,
  withoutReductions,
} from "@nearcited/shared";
import { Hono } from "hono";
import type { AppEnv } from "../app";
import { enqueueLimitChangeSteps } from "../billing/limit-change";
import { enqueuePriceChangeSteps } from "../billing/price-change";
import { ApiError, notFound } from "../errors";
import { usesSampleData } from "../providers";
import type { ListedAudit, Store } from "../store/types";
import { parseJson, uuidParam } from "../validation";

/**
 * The operator's view: every organization, read through the same store as any request. The
 * database lets the operator read every row and write none of a customer's
 * (docs/adr/0004-the-operator-reads-through-policies.md), so nothing here uses the secret key.
 * Each operator change uses a bounded, audited function (ADR 0005).
 */
export const operatorRoutes = new Hono<AppEnv>();

/**
 * Everything under /operator answers only the operator. To anyone else it does not exist: the
 * store's "every" reads would otherwise hand a member their own rows dressed as the whole product.
 */
operatorRoutes.use("/operator/*", async (c, next) => {
  const role = await c.get("store").getPlatformRole(c.get("user").id);
  if (role !== "operator") throw new ApiError(404, "not_found", "Not found");
  await next();
});

operatorRoutes.put("/operator/locations/:locationId/business-review", async (c) => {
  const loc = uuidParam(c, "locationId", "Location");
  const decision = await parseJson(c, BusinessDecisionSchema);
  const saved = await c.get("store").businessReview(loc, decision);
  if (!saved)
    throw new ApiError(
      409,
      "review_changed",
      "Check the latest business details, category and proof of control before reviewing again.",
    );
  return c.json(saved);
});

/** Why a step on a privacy request cannot be taken, as the operator reads it. */
const PRIVACY_REFUSED: Record<NonNullable<PrivacyStepped["refused"]>, string> = {
  acknowledged: "This request is already acknowledged.",
  not_acknowledged: "Acknowledge the request first.",
  too_late: "The deadline has passed, so it can’t be moved later.",
  no_owner: "No verified business has an owner to ask.",
  not_asked: "Nobody is waiting on that answer.",
  not_looked: "Look up what is held first.",
  nothing_to_do: "A request to see data changes nothing. Close it to release the answer.",
  not_carried_out: "Carry the request out before you close it.",
  waiting_on_help: "Confirm the help you asked for before you close it.",
  nothing_held: "There is no record to correct. Decline it because nothing is held.",
  still_held: "The lookup still finds data that this answer says isn’t there. Nothing was closed.",
  breach_open: "A suspected breach is open. Record its assessment first.",
  no_breach: "No suspected breach is open on this request.",
  closed: "This request is closed.",
};

operatorRoutes.get("/operator/privacy-requests", async (c) => {
  const cases = await c.get("store").privacyCases();
  if (!cases) throw new ApiError(404, "not_found", "Not found");
  return c.json({ cases });
});

/** One step on one privacy request. The database records who took it. */
operatorRoutes.post("/operator/privacy-requests/:requestId", async (c) => {
  const id = uuidParam(c, "requestId", "Privacy request");
  const change = await parseJson(c, PrivacyStepSchema);
  const result = await c.get("store").privacyStep(id, change);
  if (!result) throw notFound("Privacy request");
  if (result.refused) throw new ApiError(409, result.refused, PRIVACY_REFUSED[result.refused]);
  // Logged at once, not at the next sweep, and the one log line that gives a request's reference.
  if (change.step === "breach") console.error(`Suspected breach on privacy request ${id}`);
  return c.json(result);
});

/** Why a step on a suspension changed nothing, as the operator reads it. */
const SUSPENSION_REFUSED: Record<NonNullable<ReviewSuspensionStepped["refused"]>, string> = {
  suspended: "Review requests are already suspended there.",
  lifted: "This suspension was already lifted.",
  no_appeal: "No appeal is waiting for an answer.",
  incident: "Close the incident behind this suspension first.",
  final: "This ended the business’s access after a repeated breach. Only an error lifts it.",
};
/** Why a step on an incident changed nothing. */
const INCIDENT_REFUSED: Record<NonNullable<ReviewIncidentStepped["refused"]>, string> = {
  no_reference: "No request has that reference. Nothing was reported.",
  closed: "This incident is already closed.",
  reviewed: "There is no quarter to review.",
  no_counsel: "Tell counsel first, then record what you decided together.",
  nobody_to_notify: "The assessment says nobody has to be told.",
  not_contained: "Requests are still being stopped. Try again in five minutes.",
  not_escalated: "Record that the owner and counsel were told first.",
  not_assessed: "Record whether anyone has to be told first.",
  not_notified: "Record that the people affected were told first.",
  not_fixed: "Record the fix first.",
  not_retested: "Record a passing retest of the fix first.",
  still_wrong:
    "The problem is still there, or hasn’t been looked for since the fix. Try again in five minutes.",
};

operatorRoutes.get("/operator/review-suspensions", async (c) => {
  const at = c.req.query("location_id");
  if (at !== undefined && !ReviewSuspensionSchema.shape.id.safeParse(at).success)
    throw notFound("Location");
  const suspensions = await c.get("store").reviewSuspensions(at);
  if (!suspensions) throw new ApiError(404, "not_found", "Not found");
  return c.json({ suspensions });
});

/** Suspends review requests, or decides on a suspension. The database records who did. */
operatorRoutes.post("/operator/review-suspensions", async (c) => {
  const change = await parseJson(c, ReviewSuspensionStepSchema);
  const result = await c.get("store").reviewSuspensionStep(change);
  if (!result)
    throw notFound(change.step === "suspend" ? "Location or organization" : "Suspension");
  if (result.refused) throw new ApiError(409, result.refused, SUSPENSION_REFUSED[result.refused]);
  return c.json(result);
});

/** Review requests in counts, with what is wrong and what deserves a look. */
operatorRoutes.get("/operator/review-monitor", async (c) => {
  const monitor = await c.get("store").reviewMonitor();
  if (!monitor) throw new ApiError(404, "not_found", "Not found");
  return c.json(monitor);
});

/** Reports an incident, or takes one step on it. The database records who did. */
operatorRoutes.post("/operator/review-incidents", async (c) => {
  const change = await parseJson(c, ReviewIncidentStepSchema);
  const result = await c.get("store").reviewIncidentStep(change);
  if (!result) throw notFound(change.step === "report" ? "Location" : "Incident");
  if (result.refused) throw new ApiError(409, result.refused, INCIDENT_REFUSED[result.refused]);
  if (change.step === "report")
    console.error(`The operator reported a review request incident: ${change.kind}`);
  return c.json(result);
});

/** How far back scans are read. The missed-scan check looks no further than the attention window. */
const sinceWindow = (now: Date) => new Date(now.getTime() - ATTENTION_WINDOW_MS).toISOString();

async function overview(store: Store, now: Date, strongerAssistants: readonly PlanAssistant[]) {
  const [organizations, locations, activePrompts, scans, latestScans, audits, mine, untoldActions] =
    await Promise.all([
      store.listEveryOrganization(),
      store.listEveryLocation(),
      store.countActiveQueries(),
      store.listScansSince(sinceWindow(now)),
      store.listLatestOrganizationScans(),
      store.listEveryAudit(),
      store.listOrganizations(),
      store.listUntoldActions(),
    ]);
  return buildOperatorOverview({
    now,
    operatorOrganizationIds: mine.map((organization) => organization.id),
    organizations,
    locations,
    activePrompts,
    scans,
    latestScans,
    audits,
    untoldActions,
    strongerAssistants,
  });
}

operatorRoutes.get("/operator/overview", async (c) => {
  const body: OperatorOverview = {
    ...(await overview(c.get("store"), new Date(), c.get("deployment").stronger_assistants ?? [])),
    deployment: {
      sample_data: usesSampleData(c.env),
      models: c.get("deployment").models,
      commit: c.env.COMMIT?.trim().slice(0, 7) || null,
    },
  };
  return c.json(body);
});

/** How many calendar months of spend are shown, counting this one. */
const SPEND_MONTHS = 3;

/**
 * What the providers were paid, by calendar month in UTC. The counts come from the database and
 * the rates from the tuning; only the dollars leave the server.
 */
operatorRoutes.get("/operator/spend", async (c) => {
  const store = c.get("store");
  const now = new Date();
  const [usage, organizations, mine] = await Promise.all([
    store.listUsageByMonth(monthStart(monthOf(now, SPEND_MONTHS - 1))),
    store.listEveryOrganization(),
    store.listOrganizations(),
  ]);
  const body: OperatorSpend = buildSpend({
    now,
    months: SPEND_MONTHS,
    rates: c.get("deployment").rates ?? {},
    operatorOrganizationIds: mine.map((organization) => organization.id),
    organizations,
    usage,
  });
  return c.json(body);
});

/** Who has signed up, and how far each account has got. */
operatorRoutes.get("/operator/accounts", async (c) => {
  const store = c.get("store");
  const [accounts, roles, memberships, organizations, locations] = await Promise.all([
    store.listAccounts(),
    store.listPlatformRoles(),
    store.listEveryMembership(),
    store.listEveryOrganization(),
    store.listEveryLocation(),
  ]);
  const body: OperatorAccounts = buildAccounts({
    now: new Date(),
    accounts,
    roles,
    memberships,
    organizations,
    locations,
  });
  return c.json(body);
});

/** An audit as the operator's list shows it, with its link only while the link works. */
function listed({ token, ...audit }: ListedAudit, appUrl: string, now: string): OperatorAudit {
  const app = appUrl.replace(/\/$/, "");
  return {
    ...audit,
    link: audit.revoked_at === null && audit.expires_at > now ? `${app}/audit/${token}` : null,
  };
}

/**
 * Every shareable audit. They belong to no organization, so this is the only list they are on.
 * The link is given only while it works: holding it is the permission to read the report.
 */
operatorRoutes.get("/operator/audits", async (c) => {
  const now = new Date().toISOString();
  const body: OperatorAudit[] = (await c.get("store").listEveryAudit()).map((audit) =>
    listed(audit, c.env.APP_URL, now),
  );
  return c.json(body);
});

/**
 * Makes a shareable audit and queues it, one message per prompt. An audit is shown to a prospect
 * as a measurement, so a deployment serving sample data refuses to make one at all.
 */
operatorRoutes.post("/operator/audits", async (c) => {
  const input = await parseJson(c, AuditInputSchema);
  if (usesSampleData(c.env)) {
    throw new ApiError(
      409,
      "audits_unavailable",
      "Audits need live data, and this deployment serves sample data.",
    );
  }
  const audit = await c.get("store").createAudit(input);
  if (!audit) throw new ApiError(404, "not_found", "Not found");
  // If a send fails the row stays "queued" with nothing behind it. The request returns an error,
  // and the sweep in the scheduled handler fails the audit, so its link does not wait for ever.
  await c.env.SCAN_QUEUE.sendBatch(
    input.prompts.map((_, prompt_index) => ({ body: { audit_id: audit.id, prompt_index } })),
  );
  return c.json(listed(audit, c.env.APP_URL, new Date().toISOString()), 201);
});

/** One organization, for reading through its pages. */
operatorRoutes.get("/operator/organizations/:organizationId", async (c) => {
  const id = uuidParam(c, "organizationId", "Organization");
  const organization = await c.get("store").getOrganization(id);
  if (!organization) throw notFound("Organization");
  return c.json(organization);
});

/** Changes what an organization's plan allows. The database records who changed what. */
operatorRoutes.put("/operator/organizations/:organizationId/limits", async (c) => {
  const id = uuidParam(c, "organizationId", "Organization");
  const limits = await parseJson(c, OrganizationLimitsSchema);
  const store = c.get("store");
  const was = await store.getOrganization(id);
  if (!was) throw notFound("Organization");
  // As for a plan: a kind of allowance this build does not know stays as it is.
  const organization = await store.setOrganizationLimits(id, {
    ...limits,
    allowances: keepUnknownAllowances(was.allowances, limits.allowances),
  });
  if (!organization) throw notFound("Organization");
  return c.json(organization);
});

/** Every plan, on sale or not, with who is on it. */
operatorRoutes.get("/operator/plans", async (c) => {
  const store = c.get("store");
  const [plans, organizations, subscriptions, priceChanges, limitChanges] = await Promise.all([
    store.listPlans(),
    store.listEveryOrganization(),
    store.listEverySubscription(),
    store.listOpenPriceChanges(),
    store.listOpenLimitChanges(),
  ]);
  const atProvider = (await store.listPlanPrices())
    .filter((plan) => plan.current !== null)
    .map((plan) => plan.key);
  const limitNotices = (
    await Promise.all(limitChanges.map((change) => store.listLimitChangeNotices(change.id)))
  ).flat();
  const notices = (
    await Promise.all(priceChanges.map((change) => store.listPriceChangeNotices(change.id)))
  ).flat();
  return c.json(
    buildOperatorPlans({
      plans,
      organizations,
      subscriptions,
      atProvider,
      priceChanges,
      notices,
      limitChanges,
      limitNotices,
    }) satisfies OperatorPlan[],
  );
});

/** A plan's key as it is in the database. Anything else cannot name one, so it is a 404. */
const PLAN_KEY = /^[a-z][a-z0-9_]{1,30}$/;

function planKey(key: string): string {
  if (!PLAN_KEY.test(key)) throw notFound("Plan");
  return key;
}

/**
 * Who a change to a plan would reach, for the operator to read before lowering a limit. Changes
 * nothing.
 */
operatorRoutes.post("/operator/plans/:key/impact", async (c) => {
  const key = planKey(c.req.param("key"));
  const settings = await parseJson(c, PlanSettingsSchema);
  const store = c.get("store");
  const [organizations, locations, activePrompts] = await Promise.all([
    store.listEveryOrganization(),
    store.listEveryLocation(),
    store.countActiveQueries(),
  ]);
  return c.json(
    planImpact(key, settings.max_queries_per_location, {
      organizations,
      locations,
      activePrompts,
    }) satisfies PlanImpact,
  );
});

/**
 * Changes what a plan allows, and the database records who changed what.
 *
 * Whatever is raised, the name and the on-sale flag are saved at once, for every organization on
 * the plan. Whatever is lowered depends on who pays. On a plan with subscribers it is announced
 * for `reduce_on`, at least thirty days out, everyone on the plan is emailed, and it is made on
 * the day; without the day the request is refused. On a plan nobody pays for it is made at once,
 * and on the free plan each organization is told the same day.
 */
operatorRoutes.put("/operator/plans/:key", async (c) => {
  const key = planKey(c.req.param("key"));
  const { reduce_on, ...sent } = await parseJson(c, PlanChangeInputSchema);
  const store = c.get("store");
  const plan = (await store.listPlans()).find((candidate) => candidate.key === key);
  if (!plan) throw notFound("Plan");
  // The form sends the kinds of allowance this build knows. One it does not know stays as it is.
  const settings = {
    ...sent,
    allowances: keepUnknownAllowances(plan.allowances, sent.allowances),
  };

  const lowered = reductions(plan, settings);
  const lowers = Object.keys(lowered).length > 0;
  const paid = key !== "free" && (await store.listPlanSubscribers(key)).length > 0;
  if (!lowers || !paid) {
    const saved = await store.setPlan(key, settings);
    if (!saved) throw notFound("Plan");
    // A cut to the free plan was made just now. Its organizations are told, where email is set
    // up; where it is not, the cut stands and nobody is told.
    const made = lowers && key === "free" ? await store.getLatestMadeLimitChange(key) : null;
    if (made && c.env.RESEND_API_KEY) {
      await enqueueLimitChangeSteps(
        c.env.SCAN_QUEUE,
        made,
        await store.listPlanOrganizations(key),
        "announce",
      );
    }
    return c.json(saved);
  }

  if (!reduce_on) {
    throw new ApiError(
      409,
      "needs_notice",
      "Subscribers pay for this plan, so what it allows can only be lowered with 30 days' notice. Choose the day the reduction takes effect.",
    );
  }
  if (!c.env.RESEND_API_KEY) {
    throw new ApiError(
      503,
      "billing_unavailable",
      "A reduction has to be announced by email, and outgoing email is not set up here.",
    );
  }
  // The announcement first: if the day is refused, nothing else has been saved either.
  const change = await store.announceLimitChange(key, settings, `${reduce_on}T00:00:00.000Z`);
  if (!change) throw notFound("Plan");
  const saved = await store.setPlan(key, withoutReductions(plan, settings));
  if (!saved) throw notFound("Plan");
  await enqueueLimitChangeSteps(
    c.env.SCAN_QUEUE,
    change,
    await store.listPlanOrganizations(key),
    "announce",
  );
  return c.json(saved);
});

/**
 * Calls off a plan's announced reduction before its day. Everyone who was told is told it is
 * off.
 */
operatorRoutes.delete("/operator/plans/:key/limit-change", async (c) => {
  const key = planKey(c.req.param("key"));
  const store = c.get("store");
  const change = await store.callOffLimitChange(key);
  if (!change) throw notFound("Reduction");
  const told = (await store.listLimitChangeNotices(change.id))
    .filter((notice) => notice.announced_at !== null)
    .map((notice) => notice.organization_id);
  await enqueueLimitChangeSteps(c.env.SCAN_QUEUE, change, told, "call_off");
  return c.json(change);
});

/**
 * Sets what a new subscriber pays for a plan. The payment provider cannot edit a price, so two
 * new ones are made there, the plan's and its extra location's, and the plan is pointed at them.
 * Whoever already subscribes goes on paying what they were: nothing here touches a subscription.
 */
operatorRoutes.put("/operator/plans/:key/prices", async (c) => {
  const key = planKey(c.req.param("key"));
  const input = await parseJson(c, PlanPricesInputSchema);
  const payments = c.get("payments")();
  if (!payments) {
    throw new ApiError(503, "billing_unavailable", "No payment provider is set up here.");
  }
  const store = c.get("store");
  const [plans, prices] = await Promise.all([store.listPlans(), store.listPlanPrices()]);
  const plan = plans.find((candidate) => candidate.key === key);
  const sold = prices.find((candidate) => candidate.key === key);
  if (!plan || !sold) throw notFound("Plan");
  if (plan.price_cents === 0) {
    throw new ApiError(409, "free_plan", "The free plan has no price to change.");
  }
  const stronger =
    input.stronger_price_cents === undefined
      ? (sold.current?.stronger_price_cents ?? null)
      : input.stronger_price_cents;
  if (
    sold.current?.price_cents === input.price_cents &&
    sold.current.extra_location_price_cents === input.extra_location_price_cents &&
    sold.current.stronger_price_cents === stronger
  ) {
    throw new ApiError(422, "no_change", "That is what the plan is already sold at.");
  }

  // Every one is made new, even when only one amount changed, so that any of them names this
  // version of the plan's prices and no other.
  const stripe_price_id = await payments.createPrice({
    like: sold.current?.stripe_price_id ?? null,
    product_name: `Nearcited ${plan.name}`,
    cents: input.price_cents,
  });
  const stripe_extra_location_price_id =
    input.extra_location_price_cents === null
      ? null
      : await payments.createPrice({
          like: sold.current?.stripe_extra_location_price_id ?? null,
          product_name: `Nearcited ${plan.name}: extra location`,
          cents: input.extra_location_price_cents,
        });
  // Stronger is one amount for each location with a price of its own for each assistant, so the
  // webhook can tell which assistant a subscription pays it on.
  const strongerOn = async (surface: PlanAssistant, cents: number) =>
    payments.createPrice({
      like: sold.current?.stripe_stronger_price_ids?.[surface] ?? null,
      product_name: `Nearcited ${plan.name}: stronger ${SURFACE_LABELS[surface]}, for each location`,
      cents,
    });
  const stripe_stronger_price_ids =
    stronger === null
      ? null
      : {
          chatgpt: await strongerOn("chatgpt", stronger),
          claude: await strongerOn("claude", stronger),
        };
  const saved = await store.setPlanPrices(key, {
    ...input,
    stronger_price_cents: stronger,
    stripe_price_id,
    stripe_extra_location_price_id,
    stripe_stronger_price_ids,
  });
  if (!saved) throw notFound("Plan");
  return c.json(saved);
});

/**
 * Announces a plan's present prices to the subscribers it already has: from the day given, each
 * is moved to them at its next renewal. The database refuses a day that gives a price rise less
 * than thirty days. The announcement emails are queued here, one organization to a message.
 *
 * Refused where no email can be sent: an announcement nobody receives is not notice.
 */
operatorRoutes.post("/operator/plans/:key/price-change", async (c) => {
  const key = planKey(c.req.param("key"));
  const { effective_on } = await parseJson(c, PriceChangeInputSchema);
  if (!c.get("payments")() || !c.env.RESEND_API_KEY) {
    throw new ApiError(
      503,
      "billing_unavailable",
      "A price change needs the payment provider and outgoing email, and one is not set up here.",
    );
  }
  const store = c.get("store");
  const change = await store.announcePriceChange(key, `${effective_on}T00:00:00.000Z`);
  if (!change) throw notFound("Plan");
  await enqueuePriceChangeSteps(
    c.env.SCAN_QUEUE,
    change,
    await store.listPlanSubscribers(key),
    "announce",
  );
  return c.json(change, 201);
});

/**
 * Calls off a plan's announced price change before it takes effect. Everyone who was told is
 * told it is off. New subscribers go on paying the plan's present price either way.
 */
operatorRoutes.delete("/operator/plans/:key/price-change", async (c) => {
  const key = planKey(c.req.param("key"));
  const store = c.get("store");
  const change = await store.callOffPriceChange(key);
  if (!change) throw notFound("Price change");
  const told = (await store.listPriceChangeNotices(change.id))
    .filter((notice) => notice.announced_at !== null)
    .map((notice) => notice.organization_id);
  await enqueuePriceChangeSteps(c.env.SCAN_QUEUE, change, told, "call_off");
  return c.json(change);
});
