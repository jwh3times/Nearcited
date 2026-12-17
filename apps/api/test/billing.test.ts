import {
  BillingRedirectSchema,
  type LimitChangeMessage,
  OperatorPlanSchema,
  type Organization,
  OrganizationAccountSchema,
  type Plan,
  type PlanAssistant,
  type PriceChangeMessage,
  PriceChangeSchema,
  SubscriptionChangeSchema,
  type SubscriptionFitMessage,
} from "@nearcited/shared";
import Stripe from "stripe";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { fitSubscription } from "../src/billing/fit";
import { advanceLimitChanges } from "../src/billing/limit-change";
import { createStripePayments } from "../src/billing/stripe";
import {
  type BilledItem,
  type CheckoutRequest,
  PaymentDeclinedError,
  type Payments,
  type ProviderSubscription,
  SignatureError,
} from "../src/billing/types";
import { closeAccount } from "../src/closing";
import { sealingKey } from "../src/connections/seal";
import type { Env } from "../src/env";
import { createMemoryDb, type MemoryDb, memoryStore } from "./memory-store";
import { useSampleAllowances } from "./sample-allowances";

const alice = "a0000000-0000-4000-8000-000000000001";
const bob = "b0000000-0000-4000-8000-000000000002";
const operator = "f0000000-0000-4000-8000-000000000006";

let db: MemoryDb;
let env: Env;
/** What the provider would say about each subscription, by its ID. */
let atProvider: Map<string, ProviderSubscription>;
let checkouts: CheckoutRequest[];
let portals: { customerId: string; returnUrl: string }[];
let configured: boolean;
let provider: Payments;
/** What the stand-in provider was asked to do to a subscription, in order. */
let changes: {
  what: "now" | "at-period-end" | "keep" | "reprice" | "cancel";
  id: string;
  items?: BilledItem[];
}[];
let cardDeclines: boolean;
/** The emails the webhook sent. */
let sent: { to: string[]; subject: string; text: string }[];
let mailFails: boolean;
/** The prices the stand-in provider was asked to make. */
let made: { like: string | null; product_name: string; cents: number }[];
/** The price change steps put on the queue. */
let steps: (PriceChangeMessage | LimitChangeMessage | SubscriptionFitMessage)[];

/** A provider whose webhook body is just the subscription's ID, signed with the word "signed". */
const payments: Payments = {
  async createCheckout(request) {
    checkouts.push(request);
    return "https://checkout.example/session";
  },
  async createPortal(customerId, returnUrl) {
    portals.push({ customerId, returnUrl });
    return "https://portal.example/session";
  },
  async readEvent(body, signature) {
    if (signature !== "signed") throw new SignatureError();
    return body === "something-else" ? null : body;
  },
  async getSubscription(id) {
    return atProvider.get(id) ?? null;
  },
  async previewChange() {
    return 1234;
  },
  async changeNow(id, items) {
    if (cardDeclines) throw new PaymentDeclinedError();
    changes.push({ what: "now", id, items });
  },
  async changeAtPeriodEnd(id, items) {
    changes.push({ what: "at-period-end", id, items });
  },
  async keepCurrent(id) {
    changes.push({ what: "keep", id });
  },
  async reprice(id, items) {
    changes.push({ what: "reprice", id, items });
  },
  async createPrice(price) {
    made.push(price);
    return `price_new_${made.length}`;
  },
  async cancelNow(id) {
    changes.push({ what: "cancel", id });
  },
};

/** What the deployment says it has, which a test may change. Both assistants have Stronger. */
const deployment: { models: Record<string, string>; stronger_assistants: PlanAssistant[] } = {
  models: {},
  stronger_assistants: [],
};

const app = createApp({
  deployment,
  authenticate: async (request) => {
    const userId = request.headers.get("Authorization")?.replace("Bearer ", "");
    return userId
      ? { user: { id: userId, email: `${userId}@example.com` }, store: memoryStore(db, userId) }
      : null;
  },
  publicStore: () => memoryStore(db, "nobody"),
  workerStore: () => memoryStore(db, null),
  payments: () => (configured ? provider : null),
  sendEmail: async (_env, to, email) => {
    if (mailFails) throw new Error("The mail service is down.");
    sent.push({ to, ...email });
  },
});

function call(user: string | null, method: string, path: string, body?: unknown) {
  return app.request(
    `/api${path}`,
    {
      method,
      headers: {
        ...(user ? { Authorization: `Bearer ${user}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env,
  );
}

const webhook = (body: string, signature: string | null = "signed") =>
  app.request(
    "/api/stripe/webhook",
    {
      method: "POST",
      headers: signature === null ? {} : { "Stripe-Signature": signature },
      body,
    },
    env,
  );

async function errorCode(response: Response): Promise<string> {
  const body = (await response.json()) as { error: { code: string } };
  return body.error.code;
}

const plan = (key: string, position: number, extra: Partial<Plan> = {}): Plan => ({
  key,
  name: key,
  position,
  on_sale: true,
  price_cents: position * 1000,
  included_locations: 1,
  extra_location_price_cents: null,
  max_queries_per_location: 2 + position,
  assistants: 1,
  scan_every_days: 14,
  max_manual_scans_per_month: position,
  emails_report: position > 0,
  stronger_price_cents: null,
  allowances: {},
  ...extra,
});

async function organizationFor(user: string): Promise<Organization> {
  const response = await call(user, "POST", "/organizations", { name: "Raleigh Pizza Group" });
  const organization = (await response.json()) as Organization;
  // As the database does for a new organization.
  await memoryStore(db, null).applyPlan(organization.id, "free");
  return organization;
}

const subscription = (
  organizationId: string | null,
  extra: Partial<ProviderSubscription> = {},
): ProviderSubscription => ({
  id: "sub_1",
  customer_id: "cus_1",
  status: "active",
  organization_id: organizationId,
  items: [{ price_id: "price_standard", quantity: 1 }],
  period_end: "2026-11-09T00:00:00.000Z",
  pending: null,
  ...extra,
});

const current = (id: string) => db.organizations.find((o) => o.id === id);

beforeEach(() => {
  db = createMemoryDb();
  db.plans.push(
    plan("free", 0),
    plan("starter", 1),
    plan("standard", 2, { included_locations: 3, extra_location_price_cents: 1500, assistants: 2 }),
    plan("retired", 9, { on_sale: false }),
  );
  db.planPrices.set("starter", { base: "price_starter", extra: null });
  db.planPrices.set("standard", { base: "price_standard", extra: "price_standard_location" });
  db.planPrices.set("retired", { base: "price_retired", extra: null });
  atProvider = new Map();
  checkouts = [];
  portals = [];
  configured = true;
  provider = payments;
  changes = [];
  cardDeclines = false;
  sent = [];
  mailFails = false;
  made = [];
  steps = [];
  deployment.stronger_assistants = ["chatgpt", "claude"];
  env = {
    PROVIDER_MODE: "mock",
    APP_URL: "https://app.example",
    RESEND_API_KEY: "re_test",
    SCAN_QUEUE: {
      sendBatch: async (messages: { body: PriceChangeMessage | LimitChangeMessage }[]) => {
        steps.push(...messages.map((message) => message.body));
      },
    },
  } as unknown as Env;
});

async function confirmedCheckout(
  id: string,
  monthly_cents: number,
  input: { plan_key: string; locations?: number; stronger?: string[] },
) {
  const terms_version = "2026-12-17";
  await call(alice, "POST", `/organizations/${id}/terms`, { version: terms_version });
  const response = await call(alice, "POST", `/organizations/${id}/checkout`, {
    ...input,
    confirmation: { terms_version, monthly_cents },
  });
  expect(checkouts.at(-1)?.confirmation).toMatchObject({
    accepted_at: expect.any(String),
    terms_version,
    monthly_cents,
    plan_key: input.plan_key,
  });
  return response;
}

it("follows signed checkout, plan changes, payment retries and cancellation without a later charge", async () => {
  const org = await organizationFor(alice);
  db.emails.set(alice, "owner@example.com");
  const path = `/organizations/${org.id}`;
  const secret = "whsec_synthetic";
  const end = Date.parse("2027-01-17T12:00:00Z") / 1000;
  const line = { price: { id: "price_starter" }, quantity: 1, current_period_end: end };
  const remote = {
    id: "sub_1",
    customer: "cus_1",
    status: "active",
    schedule: null,
    metadata: { organization_id: org.id, checkout_terms: "2026-12-17" },
    cancel_at_period_end: false,
    items: { data: [line] },
  };
  const cancellations: string[] = [];
  const stripe = createStripePayments("sk_test_synthetic", secret, async (input, init) => {
    expect(String(input)).toContain(`/subscriptions/${remote.id}`);
    if (init?.method === "DELETE") {
      cancellations.push(remote.id);
      remote.status = "canceled";
    } else expect(init?.method).toBe("GET");
    return Response.json(remote);
  });
  // Leave the actual Stripe signature verifier and subscription reader in the Worker.
  // Record writes locally so no provider, card or inbox is involved.
  provider = {
    ...payments,
    readEvent: stripe.readEvent,
    getSubscription: stripe.getSubscription,
    cancelNow: stripe.cancelNow,
  };
  const deliver = async (type = "customer.subscription.updated") => {
    const body = JSON.stringify({
      id: "evt_test",
      object: "event",
      type,
      data: { object: { id: remote.id, subscription: remote.id, status: "active" } },
    });
    const signature = await Stripe.webhooks.generateTestHeaderStringAsync({
      payload: body,
      secret,
      cryptoProvider: Stripe.createSubtleCryptoProvider(),
    });
    expect((await webhook(body, signature)).status).toBe(200);
  };
  // Synthetic provider clock. A failed renewal retries the same invoice. Two failures
  // exhaust this fixture's retries, independently of the live provider settings.
  const invoices: number[] = [];
  const charges: number[] = [];
  const notices: { invoice: number; attempt: number }[] = [];
  let attempts = 0;
  const advance = async (at: number, succeeds = true) => {
    if (remote.status === "canceled" || at < line.current_period_end) return;
    if (remote.cancel_at_period_end) {
      remote.status = "canceled";
      return deliver("customer.subscription.deleted");
    }
    if (!attempts) invoices.push(line.current_period_end);
    if (succeeds) {
      charges.push(at);
      attempts = 0;
      remote.status = "active";
      const next = new Date(line.current_period_end * 1000);
      next.setUTCMonth(next.getUTCMonth() + 1);
      line.current_period_end = next.getTime() / 1000;
    } else {
      notices.push({ invoice: invoices.length, attempt: ++attempts });
      remote.status = attempts === 1 ? "past_due" : "unpaid";
      await deliver("invoice.payment_failed");
      expect(current(org.id)?.plan_key).toBe("starter");
    }
    await deliver();
  };
  const account = async () =>
    OrganizationAccountSchema.parse(await (await call(alice, "GET", `${path}/account`)).json())
      .billing;
  const change = (plan_key: string) => call(alice, "PUT", `${path}/subscription`, { plan_key });
  expect((await confirmedCheckout(org.id, 1000, { plan_key: "starter" })).status).toBe(200);
  expect(current(org.id)?.plan_key).toBe("free");
  await deliver("checkout.session.completed");
  expect(current(org.id)?.plan_key).toBe("starter");
  expect(sent[0]?.text).toContain("https://app.example/terms/2026-12-17");
  expect((await change("standard")).status).toBe(200);
  expect(current(org.id)?.plan_key).toBe("starter");
  line.price.id = changes[0]?.items?.[0]?.price_id ?? "";
  await deliver();
  expect(current(org.id)?.plan_key).toBe("standard");
  expect((await change("starter")).status).toBe(200);
  expect(changes.map((c) => c.what)).toEqual(["now", "at-period-end"]);
  expect(current(org.id)?.plan_key).toBe("standard");
  line.price.id = changes[1]?.items?.[0]?.price_id ?? "";
  await advance(end);
  expect(charges).toEqual([end]);
  expect(current(org.id)?.plan_key).toBe("starter");
  const february = line.current_period_end;
  await advance(february, false);
  expect(await account()).toMatchObject({ status: "past_due", subscribed: true });
  expect(current(org.id)?.plan_key).toBe("starter");
  expect((await change("standard")).status).toBe(409);
  await advance(february + 86400, false);
  expect(notices).toEqual([
    { invoice: 2, attempt: 1 },
    { invoice: 2, attempt: 2 },
  ]);
  expect(current(org.id)?.plan_key).toBe("free");
  expect(await account()).toMatchObject({ status: "unpaid", subscribed: false, renews_at: null });
  // The customer settles the outstanding invoice, then cancels in the portal.
  await advance(february + 2 * 86400);
  remote.cancel_at_period_end = true;
  await deliver();
  expect(await account()).toMatchObject({
    cancels_at: "2027-03-17T12:00:00.000Z",
    renews_at: null,
    subscribed: true,
  });
  expect(current(org.id)?.plan_key).toBe("starter");
  expect((await change("standard")).status).toBe(409);
  expect((await call(alice, "DELETE", `${path}/subscription/pending`)).status).toBe(409);
  const march = line.current_period_end;
  await advance(march - 1);
  expect(current(org.id)?.plan_key).toBe("starter");
  await advance(march);
  await advance(march + 31 * 86400);
  expect(invoices).toEqual([end, february]);
  expect(charges).toEqual([end, february + 2 * 86400]);
  await deliver("checkout.session.completed");
  expect(current(org.id)?.plan_key).toBe("free");
  expect(await account()).toMatchObject({ status: "canceled", subscribed: false, renews_at: null });
  expect((await change("standard")).status).toBe(409);
  expect(changes.map((c) => c.what)).toEqual(["now", "at-period-end"]);
  expect(sent).toHaveLength(1);

  // A new checkout followed by immediate closure must cancel at the provider first.
  expect((await confirmedCheckout(org.id, 1000, { plan_key: "starter" })).status).toBe(200);
  Object.assign(remote, { id: "sub_2", status: "active", cancel_at_period_end: false });
  line.current_period_end = march + 61 * 86400;
  await deliver("checkout.session.completed");
  expect(current(org.id)?.plan_key).toBe("starter");
  const closing = await memoryStore(db, alice).requestClosing(org.id, org.name);
  if (!("closing_id" in closing)) throw new Error(closing.refused);
  expect(
    await closeAccount(closing.closing_id, {
      store: memoryStore(db, null),
      payments: provider,
      key: await sealingKey(btoa(String.fromCharCode(...new Uint8Array(32).fill(9)))),
      appUrl: "https://app.example",
    }),
  ).toBe("closed");
  expect(cancellations).toEqual(["sub_2"]);
  await deliver("customer.subscription.deleted");
  await advance(line.current_period_end);
  expect(current(org.id)).toBeFalsy();
  expect(invoices).toEqual([end, february]);
  expect(charges).toEqual([end, february + 2 * 86400]);
});

describe("checkout", () => {
  it("requires the owner's current terms receipt and the exact amount confirmed before checkout", async () => {
    const org = await organizationFor(alice);
    const path = `/organizations/${org.id}`;
    const input = { plan_key: "starter" };
    const confirmation = { terms_version: "2026-12-17", monthly_cents: 1000 };
    const start = (terms: unknown) =>
      call(alice, "POST", `${path}/checkout`, { ...input, confirmation: terms });
    expect((await start(confirmation)).status).toBe(409);
    await call(alice, "POST", `${path}/terms`, { version: confirmation.terms_version });
    expect((await start(undefined)).status).toBe(409);
    expect((await start({ ...confirmation, monthly_cents: 999 })).status).toBe(409);
    expect((await start({ ...confirmation, terms_version: "2026-10-31" })).status).toBe(409);
    expect(checkouts).toHaveLength(0);
    expect((await start(confirmation)).status).toBe(200);
    expect(checkouts[0]?.confirmation).toMatchObject({
      ...confirmation,
      accepted_at: (await memoryStore(db, alice).ownerTerms(org.id))?.history[0]?.accepted_at,
      locations: 1,
      plan_key: "starter",
    });
    expect(current(org.id)?.plan_key).toBe("free");
  });

  it("sends the owner to the provider's checkout for the plan they chose", async () => {
    const organization = await organizationFor(alice);
    const response = await confirmedCheckout(organization.id, 1000, {
      plan_key: "starter",
    });
    expect(response.status).toBe(200);
    expect(BillingRedirectSchema.parse(await response.json())).toEqual({
      url: "https://checkout.example/session",
    });
    expect(checkouts).toEqual([
      {
        organization_id: organization.id,
        confirmation: {
          accepted_at: expect.any(String),
          terms_version: "2026-12-17",
          plan_key: "starter",
          monthly_cents: 1000,
          locations: 1,
        },
        customer_id: null,
        email: `${alice}@example.com`,
        items: [{ price_id: "price_starter", quantity: 1 }],
        success_url: "https://app.example/settings?billing=subscribed",
        cancel_url: "https://app.example/settings?billing=cancelled",
      },
    ]);
  });

  it("charges for each location beyond those the plan includes", async () => {
    const organization = await organizationFor(alice);
    await confirmedCheckout(organization.id, 5000, {
      plan_key: "standard",
      locations: 5,
    });
    expect(checkouts[0]?.items).toEqual([
      { price_id: "price_standard", quantity: 1 },
      { price_id: "price_standard_location", quantity: 2 },
    ]);
  });

  it("asks for no more than the plan when fewer locations are named than it includes", async () => {
    const organization = await organizationFor(alice);
    await confirmedCheckout(organization.id, 2000, {
      plan_key: "standard",
      locations: 2,
    });
    expect(checkouts[0]?.items).toEqual([{ price_id: "price_standard", quantity: 1 }]);
  });

  it("refuses more locations than a plan can have", async () => {
    const organization = await organizationFor(alice);
    const response = await call(alice, "POST", `/organizations/${organization.id}/checkout`, {
      plan_key: "starter",
      locations: 2,
    });
    expect(response.status).toBe(422);
    expect(checkouts).toEqual([]);
  });

  it("refuses a plan that is free, off sale, unknown or not set up at the provider", async () => {
    const organization = await organizationFor(alice);
    db.plans.push(plan("pro", 3));
    for (const plan_key of ["free", "retired", "nonesuch", "pro"]) {
      const response = await call(alice, "POST", `/organizations/${organization.id}/checkout`, {
        plan_key,
      });
      expect(response.status, plan_key).toBe(422);
      expect(await errorCode(response)).toBe("plan_unavailable");
    }
    expect(checkouts).toEqual([]);
  });

  it("is the owner's alone: not a member's, a stranger's or the operator's", async () => {
    const organization = await organizationFor(alice);
    const member = "c0000000-0000-4000-8000-000000000003";
    db.memberships.push({ organization_id: organization.id, user_id: member, role: "member" });
    db.operators.add(operator);
    for (const user of [member, bob, operator]) {
      const response = await call(user, "POST", `/organizations/${organization.id}/checkout`, {
        plan_key: "starter",
      });
      expect(response.status, user).toBe(404);
    }
    const anonymous = await call(null, "POST", `/organizations/${organization.id}/checkout`, {
      plan_key: "starter",
    });
    expect(anonymous.status).toBe(401);
    expect(checkouts).toEqual([]);
  });

  it("reuses the provider's customer for an organization that has subscribed before", async () => {
    const organization = await organizationFor(alice);
    db.subscriptions.set(organization.id, {
      stripe_customer_id: "cus_1",
      stripe_subscription_id: null,
      status: "canceled",
    });
    await confirmedCheckout(organization.id, 1000, {
      plan_key: "starter",
    });
    expect(checkouts[0]).toMatchObject({ customer_id: "cus_1", email: null });
  });

  it("refuses an organization that already has a subscription", async () => {
    const organization = await organizationFor(alice);
    db.subscriptions.set(organization.id, {
      stripe_customer_id: "cus_1",
      stripe_subscription_id: "sub_1",
      status: "active",
    });
    const response = await call(alice, "POST", `/organizations/${organization.id}/checkout`, {
      plan_key: "standard",
    });
    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe("already_subscribed");
    expect(checkouts).toEqual([]);
  });

  it("refuses a test organization, which pays for nothing", async () => {
    db.testAccounts.add(alice);
    const organization = await organizationFor(alice);
    const response = await call(alice, "POST", `/organizations/${organization.id}/checkout`, {
      plan_key: "starter",
    });
    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe("test_organization");
  });

  it("says so when the deployment has no payment provider set up", async () => {
    const organization = await organizationFor(alice);
    configured = false;
    const response = await call(alice, "POST", `/organizations/${organization.id}/checkout`, {
      plan_key: "starter",
    });
    expect(response.status).toBe(503);
    expect(await errorCode(response)).toBe("billing_unavailable");
  });
});

describe("an organization's account", () => {
  const account = async (user: string, organizationId: string) => {
    const response = await call(user, "GET", `/organizations/${organizationId}/account`);
    return response.status === 200
      ? OrganizationAccountSchema.parse(await response.json())
      : response.status;
  };

  it("tells its owner where billing stands, before and after subscribing", async () => {
    const organization = await organizationFor(alice);
    expect(await account(alice, organization.id)).toEqual({
      manual_scans_used: 0,
      allowance_use: {},
      limit_change: null,
      billing: {
        available: true,
        subscribed: false,
        status: null,
        has_customer: false,
        locations: null,
        renews_at: null,
        paying: null,
        stronger_offered: [],
        price_change: null,
        pending: null,
      },
    });

    atProvider.set("sub_1", subscription(organization.id, { status: "past_due" }));
    await webhook("sub_1");
    expect(await account(alice, organization.id)).toMatchObject({
      billing: { subscribed: true, status: "past_due", has_customer: true },
    });

    atProvider.set("sub_1", subscription(organization.id, { status: "canceled" }));
    await webhook("sub_1");
    expect(await account(alice, organization.id)).toMatchObject({
      billing: { subscribed: false, status: "canceled", has_customer: true },
    });
  });

  it("counts the scans started by hand this month", async () => {
    const organization = await organizationFor(alice);
    await memoryStore(db, null).applyPlan(organization.id, "standard");
    const location = await memoryStore(db, alice).createLocation(organization.id, {
      name: "Joe's Pizza",
      city: "Raleigh",
    } as Parameters<ReturnType<typeof memoryStore>["createLocation"]>[1]);
    const scan = await memoryStore(db, alice).createScan(location.id, "manual", alice);
    await memoryStore(db, null).failScan(scan.id, "not run");
    expect(await account(alice, organization.id)).toMatchObject({ manual_scans_used: 1 });
  });

  it("shows a member and the operator the usage, and nothing about billing", async () => {
    const organization = await organizationFor(alice);
    const member = "c0000000-0000-4000-8000-000000000003";
    db.memberships.push({ organization_id: organization.id, user_id: member, role: "member" });
    db.operators.add(operator);
    for (const user of [member, operator]) {
      expect(await account(user, organization.id), user).toEqual({
        manual_scans_used: 0,
        allowance_use: {},
        limit_change: null,
        billing: null,
      });
    }
  });

  it("does not exist for a stranger", async () => {
    const organization = await organizationFor(alice);
    expect(await account(bob, organization.id)).toBe(404);
  });

  it("says when the deployment has no payment provider, so nothing offers a subscription", async () => {
    const organization = await organizationFor(alice);
    configured = false;
    expect(await account(alice, organization.id)).toMatchObject({
      billing: { available: false },
    });
  });
});

describe("changing a subscription", () => {
  /** Alice's organization on Standard with four locations paid for: one more than it includes. */
  async function onStandard() {
    const organization = await organizationFor(alice);
    atProvider.set(
      "sub_1",
      subscription(organization.id, {
        items: [
          { price_id: "price_standard", quantity: 1 },
          { price_id: "price_standard_location", quantity: 1 },
        ],
      }),
    );
    await webhook("sub_1");
    return organization;
  }
  const change = async (
    user: string,
    organizationId: string,
    body: unknown,
    method: "preview" | "apply" = "apply",
  ) => {
    const response =
      method === "preview"
        ? await call(user, "POST", `/organizations/${organizationId}/subscription/preview`, body)
        : await call(user, "PUT", `/organizations/${organizationId}/subscription`, body);
    return response.status === 200
      ? SubscriptionChangeSchema.parse(await response.json())
      : `${response.status} ${await errorCode(response)}`;
  };

  beforeEach(() => {
    db.plans.push(plan("pro", 13, { included_locations: 3, extra_location_price_cents: 3500 }));
    db.planPrices.set("pro", { base: "price_pro", extra: "price_pro_location" });
  });

  it("shows the owner what is paid for, when it renews and what is waiting", async () => {
    const organization = await onStandard();
    atProvider.set(
      "sub_1",
      subscription(organization.id, {
        items: [
          { price_id: "price_standard", quantity: 1 },
          { price_id: "price_standard_location", quantity: 1 },
        ],
        pending: [{ price_id: "price_starter", quantity: 1 }],
      }),
    );
    const response = await call(alice, "GET", `/organizations/${organization.id}/account`);
    expect(OrganizationAccountSchema.parse(await response.json()).billing).toMatchObject({
      locations: 4,
      renews_at: "2026-11-09T00:00:00.000Z",
      pending: {
        plan_key: "starter",
        locations: 1,
        monthly_cents: 1000,
        at: "2026-11-09T00:00:00.000Z",
      },
    });
  });

  it("previews an upgrade with what is charged now, and changes nothing", async () => {
    const organization = await onStandard();
    expect(await change(alice, organization.id, { plan_key: "pro" }, "preview")).toEqual({
      kind: "upgrade",
      plan_key: "pro",
      locations: 3,
      stronger: [],
      monthly_cents: 13000,
      due_now_cents: 1234,
      effective_at: null,
    });
    expect(changes).toEqual([]);
  });

  it("makes an upgrade at once", async () => {
    const organization = await onStandard();
    expect(await change(alice, organization.id, { plan_key: "pro", locations: 5 })).toMatchObject({
      kind: "upgrade",
      locations: 5,
      monthly_cents: 13000 + 2 * 3500,
    });
    expect(changes).toEqual([
      {
        what: "now",
        id: "sub_1",
        items: [
          { price_id: "price_pro", quantity: 1 },
          { price_id: "price_pro_location", quantity: 2 },
        ],
      },
    ]);
    // The plan itself moves when the provider reports the change, not on the owner's request.
    expect(current(organization.id)?.plan_key).toBe("standard");
  });

  it("counts more locations on the same plan as an upgrade", async () => {
    const organization = await onStandard();
    expect(
      await change(alice, organization.id, { plan_key: "standard", locations: 6 }),
    ).toMatchObject({ kind: "upgrade", locations: 6 });
    expect(changes[0]).toMatchObject({
      what: "now",
      items: [
        { price_id: "price_standard", quantity: 1 },
        { price_id: "price_standard_location", quantity: 3 },
      ],
    });
  });

  it("holds a downgrade until the period paid for ends, and charges nothing", async () => {
    const organization = await onStandard();
    for (const [body, items] of [
      [{ plan_key: "starter" }, [{ price_id: "price_starter", quantity: 1 }]],
      [{ plan_key: "standard", locations: 3 }, [{ price_id: "price_standard", quantity: 1 }]],
    ] as const) {
      changes = [];
      expect(await change(alice, organization.id, body)).toMatchObject({
        kind: "downgrade",
        due_now_cents: null,
        effective_at: "2026-11-09T00:00:00.000Z",
      });
      expect(changes).toEqual([{ what: "at-period-end", id: "sub_1", items }]);
    }
  });

  it("judges a bigger plan with fewer locations by what it costs", async () => {
    const organization = await organizationFor(alice);
    // Standard with eleven locations costs more here than Pro with the three it includes.
    atProvider.set(
      "sub_1",
      subscription(organization.id, {
        items: [
          { price_id: "price_standard", quantity: 1 },
          { price_id: "price_standard_location", quantity: 8 },
        ],
      }),
    );
    await webhook("sub_1");
    expect(await change(alice, organization.id, { plan_key: "pro" })).toMatchObject({
      kind: "downgrade",
    });
  });

  it("refuses the plan it is already on, a plan not for sale and more locations than one takes", async () => {
    const organization = await onStandard();
    expect(await change(alice, organization.id, { plan_key: "standard", locations: 4 })).toBe(
      "422 no_change",
    );
    expect(await change(alice, organization.id, { plan_key: "free" })).toBe("422 plan_unavailable");
    expect(await change(alice, organization.id, { plan_key: "retired" })).toBe(
      "422 plan_unavailable",
    );
    expect(await change(alice, organization.id, { plan_key: "starter", locations: 2 })).toBe(
      "422 plan_unavailable",
    );
    expect(changes).toEqual([]);
  });

  it("says so, having changed nothing, when the card is declined", async () => {
    const organization = await onStandard();
    cardDeclines = true;
    expect(await change(alice, organization.id, { plan_key: "pro" })).toBe("402 payment_declined");
    expect(changes).toEqual([]);
  });

  it("waits for an outstanding payment to be settled", async () => {
    const organization = await onStandard();
    atProvider.set("sub_1", subscription(organization.id, { status: "past_due" }));
    expect(await change(alice, organization.id, { plan_key: "pro" })).toBe("409 payment_due");
    expect(changes).toEqual([]);
  });

  it("lets the owner keep the current plan instead of a change that is waiting", async () => {
    const organization = await onStandard();
    const response = await call(
      alice,
      "DELETE",
      `/organizations/${organization.id}/subscription/pending`,
    );
    expect(response.status).toBe(204);
    expect(changes).toEqual([{ what: "keep", id: "sub_1" }]);
  });

  it("is the owner's alone, and needs a subscription", async () => {
    const organization = await onStandard();
    const member = "c0000000-0000-4000-8000-000000000003";
    db.memberships.push({ organization_id: organization.id, user_id: member, role: "member" });
    db.operators.add(operator);
    for (const user of [member, bob, operator]) {
      expect(await change(user, organization.id, { plan_key: "pro" })).toBe("404 not_found");
      expect(await change(user, organization.id, { plan_key: "pro" }, "preview")).toBe(
        "404 not_found",
      );
      const kept = await call(
        user,
        "DELETE",
        `/organizations/${organization.id}/subscription/pending`,
      );
      expect(kept.status).toBe(404);
    }
    expect(changes).toEqual([]);

    db.subscriptions.clear();
    expect(await change(alice, organization.id, { plan_key: "pro" })).toBe("409 no_subscription");
  });
});

describe("stronger models", () => {
  const STRONGER = { chatgpt: "price_pro_chatgpt", claude: "price_pro_claude" };
  /** Pro sells Stronger at $20 a month for each location on each assistant, and checks both. */
  beforeEach(() => {
    db.plans.push(
      plan("pro", 13, {
        included_locations: 3,
        extra_location_price_cents: 3500,
        assistants: 2,
        stronger_price_cents: 2000,
        allowances: { stronger_models: true },
      }),
      plan("solo", 5, {
        included_locations: 2,
        stronger_price_cents: 1500,
        allowances: { stronger_models: true },
      }),
    );
    db.planPrices.set("pro", {
      base: "price_pro",
      extra: "price_pro_location",
      stronger: STRONGER,
    });
    db.planPrices.set("solo", {
      base: "price_solo",
      extra: null,
      stronger: { chatgpt: "price_solo_chatgpt", claude: "price_solo_claude" },
    });
  });

  /** Alice's organization, subscribed to a plan with these lines and applied by the webhook. */
  async function subscribed(items: BilledItem[]) {
    const organization = await organizationFor(alice);
    atProvider.set("sub_1", subscription(organization.id, { items }));
    await webhook("sub_1");
    return organization;
  }
  const onPro = (...stronger: PlanAssistant[]) =>
    subscribed([
      { price_id: "price_pro", quantity: 1 },
      ...stronger.map((surface) => ({ price_id: STRONGER[surface], quantity: 3 })),
    ]);
  const account = async (organizationId: string) =>
    OrganizationAccountSchema.parse(
      await (await call(alice, "GET", `/organizations/${organizationId}/account`)).json(),
    ).billing;
  const change = async (organizationId: string, body: unknown, preview = false) => {
    const response = preview
      ? await call(alice, "POST", `/organizations/${organizationId}/subscription/preview`, body)
      : await call(alice, "PUT", `/organizations/${organizationId}/subscription`, body);
    return response.status === 200
      ? SubscriptionChangeSchema.parse(await response.json())
      : `${response.status} ${await errorCode(response)}`;
  };

  it("offers Stronger on each assistant checked, at the price of the version paid", async () => {
    const organization = await onPro();
    expect(await account(organization.id)).toMatchObject({
      stronger_offered: ["chatgpt", "claude"],
      paying: { price_cents: 13000, stronger_price_cents: 2000, monthly_cents: 13000 },
    });
    // Not on an assistant the deployment has no stronger model for.
    deployment.stronger_assistants = ["chatgpt"];
    expect((await account(organization.id))?.stronger_offered).toEqual(["chatgpt"]);
  });

  it("offers none on a plan without it, at prices without it, or while a payment is owed", async () => {
    const standard = await subscribed([{ price_id: "price_standard", quantity: 1 }]);
    expect((await account(standard.id))?.stronger_offered).toEqual([]);

    db.planPrices.set("pro", { base: "price_pro", extra: "price_pro_location", stronger: null });
    atProvider.set(
      "sub_1",
      subscription(standard.id, { items: [{ price_id: "price_pro", quantity: 1 }] }),
    );
    await webhook("sub_1");
    expect((await account(standard.id))?.stronger_offered).toEqual([]);

    db.planPrices.set("pro", {
      base: "price_pro",
      extra: "price_pro_location",
      stronger: STRONGER,
    });
    atProvider.set(
      "sub_1",
      subscription(standard.id, {
        status: "past_due",
        items: [{ price_id: "price_pro", quantity: 1 }],
      }),
    );
    expect((await account(standard.id))?.stronger_offered).toEqual([]);
  });

  it("previews Stronger with what is charged now, and changes nothing", async () => {
    const organization = await onPro();
    expect(await change(organization.id, { plan_key: "pro", stronger: ["claude"] }, true)).toEqual({
      kind: "upgrade",
      plan_key: "pro",
      locations: 3,
      stronger: ["claude"],
      monthly_cents: 13000 + 3 * 2000,
      due_now_cents: 1234,
      effective_at: null,
    });
    expect(changes).toEqual([]);
  });

  it("makes Stronger at once for each location paid for, and the assistant is on it once the provider says so", async () => {
    const organization = await onPro();
    expect(await change(organization.id, { plan_key: "pro", stronger: ["claude"] })).toMatchObject({
      kind: "upgrade",
      stronger: ["claude"],
      monthly_cents: 13000 + 3 * 2000,
    });
    // The plan's three included locations are paid for, so the stronger line counts all three.
    expect(changes).toEqual([
      {
        what: "now",
        id: "sub_1",
        items: [
          { price_id: "price_pro", quantity: 1 },
          { price_id: "price_pro_claude", quantity: 3 },
        ],
      },
    ]);
    // Nothing a request says decides the tier: it moves when the provider reports the change.
    expect(current(organization.id)?.stronger_surfaces).toEqual([]);
    atProvider.set("sub_1", subscription(organization.id, { items: changes[0]?.items ?? [] }));
    await webhook("sub_1");
    expect(current(organization.id)?.stronger_surfaces).toEqual(["claude"]);
  });

  it("holds a return to Standard until the period paid for ends", async () => {
    const organization = await onPro("chatgpt", "claude");
    expect(current(organization.id)?.stronger_surfaces).toEqual(["chatgpt", "claude"]);
    expect(await change(organization.id, { plan_key: "pro", stronger: ["chatgpt"] })).toMatchObject(
      {
        kind: "downgrade",
        stronger: ["chatgpt"],
        effective_at: "2026-11-09T00:00:00.000Z",
      },
    );
    expect(changes).toEqual([
      {
        what: "at-period-end",
        id: "sub_1",
        items: [
          { price_id: "price_pro", quantity: 1 },
          { price_id: "price_pro_chatgpt", quantity: 3 },
        ],
      },
    ]);
    // What is waiting says so on the account.
    atProvider.set(
      "sub_1",
      subscription(organization.id, {
        items: [
          { price_id: "price_pro", quantity: 1 },
          { price_id: "price_pro_chatgpt", quantity: 3 },
          { price_id: "price_pro_claude", quantity: 3 },
        ],
        pending: changes[0]?.items ?? null,
      }),
    );
    expect((await account(organization.id))?.pending).toMatchObject({
      plan_key: "pro",
      stronger: ["chatgpt"],
      monthly_cents: 13000 + 3 * 2000,
    });
  });

  it("keeps Stronger through a change that does not mention it, where the plan sells it", async () => {
    const organization = await onPro("claude");
    expect(await change(organization.id, { plan_key: "pro", locations: 4 })).toMatchObject({
      kind: "upgrade",
      stronger: ["claude"],
      monthly_cents: 13000 + 3500 + 4 * 2000,
    });
    expect(changes[0]?.items).toEqual([
      { price_id: "price_pro", quantity: 1 },
      { price_id: "price_pro_location", quantity: 1 },
      { price_id: "price_pro_claude", quantity: 4 },
    ]);
  });

  it("moves every stronger line with the locations, at once for more", async () => {
    const organization = await onPro("chatgpt", "claude");
    expect(await change(organization.id, { plan_key: "pro", locations: 5 }, true)).toMatchObject({
      kind: "upgrade",
      locations: 5,
      stronger: ["chatgpt", "claude"],
      monthly_cents: 13000 + 2 * 3500 + 2 * 5 * 2000,
    });
    expect(changes).toEqual([]);
    await change(organization.id, { plan_key: "pro", locations: 5 });
    expect(changes).toEqual([
      {
        what: "now",
        id: "sub_1",
        items: [
          { price_id: "price_pro", quantity: 1 },
          { price_id: "price_pro_location", quantity: 2 },
          { price_id: "price_pro_chatgpt", quantity: 5 },
          { price_id: "price_pro_claude", quantity: 5 },
        ],
      },
    ]);
  });

  it("moves every stronger line with the locations, at the end of the period for fewer", async () => {
    const organization = await subscribed([
      { price_id: "price_pro", quantity: 1 },
      { price_id: "price_pro_location", quantity: 2 },
      { price_id: "price_pro_chatgpt", quantity: 5 },
      { price_id: "price_pro_claude", quantity: 5 },
    ]);
    expect(await account(organization.id)).toMatchObject({
      locations: 5,
      paying: { monthly_cents: 13000 + 2 * 3500 + 2 * 5 * 2000 },
    });
    expect(await change(organization.id, { plan_key: "pro", locations: 4 })).toMatchObject({
      kind: "downgrade",
      stronger: ["chatgpt", "claude"],
      monthly_cents: 13000 + 3500 + 2 * 4 * 2000,
      effective_at: "2026-11-09T00:00:00.000Z",
    });
    expect(changes).toEqual([
      {
        what: "at-period-end",
        id: "sub_1",
        items: [
          { price_id: "price_pro", quantity: 1 },
          { price_id: "price_pro_location", quantity: 1 },
          { price_id: "price_pro_chatgpt", quantity: 4 },
          { price_id: "price_pro_claude", quantity: 4 },
        ],
      },
    ]);
  });

  it("decides Stronger and locations asked for together as one change, from the total", async () => {
    const organization = await subscribed([
      { price_id: "price_pro", quantity: 1 },
      { price_id: "price_pro_location", quantity: 1 },
      { price_id: "price_pro_chatgpt", quantity: 4 },
      { price_id: "price_pro_claude", quantity: 4 },
    ]);
    // One fewer location and one assistant off Stronger, against one more location: less in all.
    expect(
      await change(organization.id, { plan_key: "pro", locations: 5, stronger: ["claude"] }),
    ).toMatchObject({ kind: "downgrade", monthly_cents: 13000 + 2 * 3500 + 5 * 2000 });
    expect(changes).toEqual([
      {
        what: "at-period-end",
        id: "sub_1",
        items: [
          { price_id: "price_pro", quantity: 1 },
          { price_id: "price_pro_location", quantity: 2 },
          { price_id: "price_pro_claude", quantity: 5 },
        ],
      },
    ]);
  });

  it("leaves Stronger behind on a move to a plan that does not sell it", async () => {
    const organization = await onPro("claude");
    expect(await change(organization.id, { plan_key: "standard" })).toMatchObject({
      kind: "downgrade",
      stronger: [],
    });
    expect(changes[0]?.items).toEqual([{ price_id: "price_standard", quantity: 1 }]);
  });

  it("refuses Stronger where it cannot be had, and the tier it already has", async () => {
    const organization = await onPro("claude");
    expect(await change(organization.id, { plan_key: "standard", stronger: ["claude"] })).toBe(
      "422 stronger_unavailable",
    );
    deployment.stronger_assistants = ["claude"];
    expect(
      await change(organization.id, { plan_key: "pro", stronger: ["chatgpt", "claude"] }),
    ).toBe("422 stronger_unavailable");
    expect(await change(organization.id, { plan_key: "pro", stronger: ["claude"] })).toBe(
      "422 no_change",
    );
    expect(await change(organization.id, { plan_key: "pro", stronger: ["gemini"] })).toBe(
      "422 validation_failed",
    );
    expect(changes).toEqual([]);
  });

  it("reads a stronger line of an older version as Stronger, whatever version the plan is paid at", async () => {
    db.pastPrices.push({
      plan_key: "pro",
      price_cents: 9900,
      extra_location_price_cents: null,
      stripe_price_id: "price_pro_old",
      stripe_extra_location_price_id: null,
      stronger_price_cents: 1500,
      stripe_stronger_price_ids: {
        chatgpt: "price_pro_old_chatgpt",
        claude: "price_pro_old_claude",
      },
    });
    const organization = await subscribed([
      { price_id: "price_pro", quantity: 1 },
      { price_id: "price_pro_old_claude", quantity: 1 },
    ]);
    expect(current(organization.id)?.stronger_surfaces).toEqual(["claude"]);
  });

  it("is the owner's alone, and never a test organization's", async () => {
    const organization = await onPro();
    const member = "c0000000-0000-4000-8000-000000000003";
    db.memberships.push({ organization_id: organization.id, user_id: member, role: "member" });
    const asMember = await call(member, "PUT", `/organizations/${organization.id}/subscription`, {
      plan_key: "pro",
      stronger: ["claude"],
    });
    expect(asMember.status).toBe(404);

    // A test organization pays for nothing, whatever it has come to be subscribed to.
    const kept = current(organization.id);
    if (kept) kept.is_test = true;
    expect((await account(organization.id))?.stronger_offered).toEqual([]);
    expect(await change(organization.id, { plan_key: "pro", stronger: ["claude"] })).toBe(
      "422 stronger_unavailable",
    );
    expect(changes).toEqual([]);
  });

  it("starts a checkout with none", async () => {
    const organization = await organizationFor(alice);
    const response = await confirmedCheckout(organization.id, 13000, {
      plan_key: "pro",
      stronger: ["claude"],
    });
    expect(response.status).toBe(200);
    expect(checkouts[0]?.items).toEqual([{ price_id: "price_pro", quantity: 1 }]);
  });

  it("is paid for only on the assistant checked, on a plan that checks one", async () => {
    const organization = await subscribed([{ price_id: "price_solo", quantity: 1 }]);
    // Both are said to be on offer, so the owner switching assistant knows Stronger goes with it.
    expect((await account(organization.id))?.stronger_offered).toEqual(["chatgpt", "claude"]);
    expect(await change(organization.id, { plan_key: "solo", stronger: ["claude"] })).toBe(
      "422 stronger_unavailable",
    );
    expect(
      await change(organization.id, { plan_key: "solo", stronger: ["chatgpt"] }),
    ).toMatchObject({ kind: "upgrade", monthly_cents: 5000 + 2 * 1500 });
  });

  it("follows a switch of assistant at no extra charge on a plan that checks one", async () => {
    const organization = await subscribed([
      { price_id: "price_solo", quantity: 1 },
      { price_id: "price_solo_chatgpt", quantity: 2 },
    ]);
    expect(current(organization.id)).toMatchObject({
      surfaces: ["chatgpt"],
      stronger_surfaces: ["chatgpt"],
    });
    const sub = atProvider.get("sub_1");
    if (!sub) throw new Error("missing subscription");
    sub.cancels_at = sub.period_end ?? "2027-01-17T12:00:00Z";
    expect(
      (
        await call(alice, "PUT", `/organizations/${organization.id}/assistants`, {
          surfaces: ["claude"],
        })
      ).status,
    ).toBe(409);
    expect(current(organization.id)?.surfaces).toEqual(["chatgpt"]);
    expect(changes).toEqual([]);
    delete sub.cancels_at;
    const switched = await call(alice, "PUT", `/organizations/${organization.id}/assistants`, {
      surfaces: ["claude"],
    });
    expect(switched.status).toBe(200);
    expect(changes).toEqual([
      {
        what: "now",
        id: "sub_1",
        items: [
          { price_id: "price_solo", quantity: 1 },
          { price_id: "price_solo_claude", quantity: 2 },
        ],
      },
    ]);
  });

  it("lets Stronger go at the end of the period when the new assistant has none", async () => {
    const organization = await subscribed([
      { price_id: "price_solo", quantity: 1 },
      { price_id: "price_solo_chatgpt", quantity: 2 },
    ]);
    deployment.stronger_assistants = ["chatgpt"];
    await call(alice, "PUT", `/organizations/${organization.id}/assistants`, {
      surfaces: ["claude"],
    });
    expect(changes).toEqual([
      { what: "at-period-end", id: "sub_1", items: [{ price_id: "price_solo", quantity: 1 }] },
    ]);
    expect(current(organization.id)?.surfaces).toEqual(["claude"]);
  });

  it("changes nothing at the provider for a switch with no Stronger paid for", async () => {
    const organization = await subscribed([{ price_id: "price_solo", quantity: 1 }]);
    await call(alice, "PUT", `/organizations/${organization.id}/assistants`, {
      surfaces: ["claude"],
    });
    expect(changes).toEqual([]);
  });
});

describe("the account pages", () => {
  it("open for the owner of an organization the provider knows", async () => {
    const organization = await organizationFor(alice);
    db.subscriptions.set(organization.id, {
      stripe_customer_id: "cus_1",
      stripe_subscription_id: "sub_1",
      status: "active",
    });
    const response = await call(alice, "POST", `/organizations/${organization.id}/billing-portal`);
    expect(response.status).toBe(200);
    expect(BillingRedirectSchema.parse(await response.json())).toEqual({
      url: "https://portal.example/session",
    });
    expect(portals).toEqual([{ customerId: "cus_1", returnUrl: "https://app.example/settings" }]);
  });

  it("do not open for anyone else, or before the organization has been through checkout", async () => {
    const organization = await organizationFor(alice);
    const before = await call(alice, "POST", `/organizations/${organization.id}/billing-portal`);
    expect(before.status).toBe(409);
    expect(await errorCode(before)).toBe("no_subscription");

    db.subscriptions.set(organization.id, {
      stripe_customer_id: "cus_1",
      stripe_subscription_id: "sub_1",
      status: "active",
    });
    const stranger = await call(bob, "POST", `/organizations/${organization.id}/billing-portal`);
    expect(stranger.status).toBe(404);
    expect(portals).toEqual([]);
  });
});

describe("the provider's webhook", () => {
  it("needs no sign-in, and turns away anything the provider did not sign", async () => {
    const organization = await organizationFor(alice);
    atProvider.set("sub_1", subscription(organization.id));
    for (const signature of ["forged", null]) {
      const response = await webhook("sub_1", signature);
      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_signature");
    }
    expect(current(organization.id)?.plan_key).toBe("free");
    expect(db.subscriptions.size).toBe(0);
  });

  it("puts the organization on the plan it subscribed to", async () => {
    const organization = await organizationFor(alice);
    atProvider.set("sub_1", subscription(organization.id));
    const response = await webhook("sub_1");
    expect(response.status).toBe(200);
    expect(current(organization.id)).toMatchObject({
      plan_key: "standard",
      max_locations: 3,
      max_queries_per_location: 4,
    });
    expect(db.subscriptions.get(organization.id)).toEqual({
      stripe_customer_id: "cus_1",
      stripe_subscription_id: "sub_1",
      status: "active",
    });
  });

  it("counts the locations paid for beyond those the plan includes", async () => {
    const organization = await organizationFor(alice);
    atProvider.set(
      "sub_1",
      subscription(organization.id, {
        items: [
          { price_id: "price_standard_location", quantity: 2 },
          { price_id: "price_standard", quantity: 1 },
        ],
      }),
    );
    await webhook("sub_1");
    expect(current(organization.id)).toMatchObject({ plan_key: "standard", max_locations: 5 });
  });

  it("follows a change of plan made on the provider's pages", async () => {
    const organization = await organizationFor(alice);
    atProvider.set("sub_1", subscription(organization.id));
    await webhook("sub_1");
    atProvider.set(
      "sub_1",
      subscription(organization.id, { items: [{ price_id: "price_starter", quantity: 1 }] }),
    );
    await webhook("sub_1");
    expect(current(organization.id)).toMatchObject({ plan_key: "starter", max_locations: 1 });
  });

  it("keeps the plan while a payment is being retried", async () => {
    const organization = await organizationFor(alice);
    atProvider.set("sub_1", subscription(organization.id));
    await webhook("sub_1");
    atProvider.set("sub_1", subscription(organization.id, { status: "past_due" }));
    await webhook("sub_1");
    expect(current(organization.id)?.plan_key).toBe("standard");
    expect(db.subscriptions.get(organization.id)?.status).toBe("past_due");
  });

  it("moves the organization to the free plan when its subscription ends or goes unpaid", async () => {
    for (const status of ["canceled", "unpaid"]) {
      db.organizations.length = 0;
      db.memberships.length = 0;
      db.subscriptions.clear();
      const organization = await organizationFor(alice);
      atProvider.set("sub_1", subscription(organization.id));
      await webhook("sub_1");
      atProvider.set("sub_1", subscription(organization.id, { status }));
      expect((await webhook("sub_1")).status).toBe(200);
      expect(current(organization.id), status).toMatchObject({
        plan_key: "free",
        max_locations: 1,
      });
      // The customer is kept, so subscribing again reuses it.
      expect(db.subscriptions.get(organization.id)).toEqual({
        stripe_customer_id: "cus_1",
        stripe_subscription_id: null,
        status,
      });
    }
  });

  it("is not moved to the free plan by the end of a subscription that is not its current one", async () => {
    const organization = await organizationFor(alice);
    atProvider.set("sub_2", subscription(organization.id, { id: "sub_2" }));
    await webhook("sub_2");
    atProvider.set("sub_1", subscription(organization.id, { status: "canceled" }));
    await webhook("sub_1");
    expect(current(organization.id)?.plan_key).toBe("standard");
    expect(db.subscriptions.get(organization.id)?.stripe_subscription_id).toBe("sub_2");
  });

  it("leaves limits set by hand alone when a checkout is never paid for", async () => {
    const organization = await organizationFor(alice);
    db.operators.add(operator);
    await memoryStore(db, operator).setOrganizationLimits(organization.id, {
      max_locations: 40,
      max_queries_per_location: 40,
      max_manual_scans_per_month: 40,
      scan_every_days: 1,
      allowances: {},
    });
    for (const status of ["incomplete", "incomplete_expired"]) {
      atProvider.set("sub_1", subscription(organization.id, { status }));
      expect((await webhook("sub_1")).status).toBe(200);
    }
    expect(current(organization.id)).toMatchObject({ plan_key: null, max_locations: 40 });
    expect(db.subscriptions.size).toBe(0);
  });

  it("takes an organization whose limits were set by hand onto a plan once it subscribes", async () => {
    const organization = await organizationFor(alice);
    db.operators.add(operator);
    await memoryStore(db, operator).setOrganizationLimits(organization.id, {
      max_locations: 40,
      max_queries_per_location: 40,
      max_manual_scans_per_month: 40,
      scan_every_days: 1,
      allowances: {},
    });
    atProvider.set("sub_1", subscription(organization.id));
    await webhook("sub_1");
    expect(current(organization.id)).toMatchObject({ plan_key: "standard", max_locations: 3 });
  });

  it("gives the same answer when the provider sends an event twice", async () => {
    const organization = await organizationFor(alice);
    atProvider.set("sub_1", subscription(organization.id, { status: "canceled" }));
    db.subscriptions.set(organization.id, {
      stripe_customer_id: "cus_1",
      stripe_subscription_id: "sub_1",
      status: "active",
    });
    await webhook("sub_1");
    // The operator then sets its limits by hand. A repeat of the old event must not undo that.
    db.operators.add(operator);
    await memoryStore(db, operator).setOrganizationLimits(organization.id, {
      max_locations: 40,
      max_queries_per_location: 40,
      max_manual_scans_per_month: 40,
      scan_every_days: 1,
      allowances: {},
    });
    await webhook("sub_1");
    expect(current(organization.id)).toMatchObject({ plan_key: null, max_locations: 40 });
  });

  it("accepts and ignores what is not about one of our subscriptions", async () => {
    const organization = await organizationFor(alice);
    atProvider.set("sub_1", subscription(null));
    atProvider.set("sub_2", subscription("not-an-organization", { id: "sub_2" }));
    atProvider.set("sub_3", subscription(crypto.randomUUID(), { id: "sub_3" }));
    for (const body of ["something-else", "sub_gone", "sub_1", "sub_2", "sub_3"]) {
      expect((await webhook(body)).status, body).toBe(200);
    }
    expect(current(organization.id)?.plan_key).toBe("free");
    expect(db.subscriptions.size).toBe(0);
  });

  it("fails, so the provider tries again, when a subscription is for a price no plan has", async () => {
    const organization = await organizationFor(alice);
    atProvider.set(
      "sub_1",
      subscription(organization.id, { items: [{ price_id: "price_unknown", quantity: 1 }] }),
    );
    expect((await webhook("sub_1")).status).toBe(500);
    expect(current(organization.id)?.plan_key).toBe("free");
  });

  it("says so when the deployment has no payment provider set up", async () => {
    configured = false;
    const response = await webhook("sub_1");
    expect(response.status).toBe(503);
  });
});

describe("a plan's prices", () => {
  const setPrices = (user: string | null, key: string, body: unknown) =>
    call(user, "PUT", `/operator/plans/${key}/prices`, body);
  const dearer = { price_cents: 5900, extra_location_price_cents: 1900 };

  /** Alice subscribed to Standard with one extra location at its first prices; Bob operates. */
  async function subscribedThenRepriced() {
    const organization = await organizationFor(alice);
    const items = [
      { price_id: "price_standard", quantity: 1 },
      { price_id: "price_standard_location", quantity: 1 },
    ];
    atProvider.set("sub_1", subscription(organization.id, { items }));
    await webhook("sub_1");
    db.operators.add(bob);
    expect((await setPrices(bob, "standard", dearer)).status).toBe(200);
    return organization;
  }

  it("are set by the operator: two new prices at the provider, and the plan sold at them", async () => {
    db.operators.add(bob);
    const response = await setPrices(bob, "standard", dearer);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ key: "standard", ...dearer });
    // Each is a price of the product the old one was for.
    expect(made).toEqual([
      { like: "price_standard", product_name: "Nearcited standard", cents: 5900 },
      {
        like: "price_standard_location",
        product_name: "Nearcited standard: extra location",
        cents: 1900,
      },
    ]);
    const plans = await memoryStore(db, null).listPlanPrices();
    expect(plans.find((p) => p.key === "standard")).toMatchObject({
      current: { price_cents: 5900, stripe_price_id: "price_new_1" },
      versions: [{ stripe_price_id: "price_new_1" }, { stripe_price_id: "price_standard" }],
    });
  });

  it("sell Stronger at a price of their own for each location, made at the provider for each assistant", async () => {
    db.operators.add(bob);
    const response = await setPrices(bob, "standard", { ...dearer, stronger_price_cents: 2500 });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ key: "standard", stronger_price_cents: 2500 });
    expect(made.slice(2)).toEqual([
      {
        like: null,
        product_name: "Nearcited standard: stronger ChatGPT, for each location",
        cents: 2500,
      },
      {
        like: null,
        product_name: "Nearcited standard: stronger Claude, for each location",
        cents: 2500,
      },
    ]);
    const plans = await memoryStore(db, null).listPlanPrices();
    expect(plans.find((p) => p.key === "standard")?.current).toMatchObject({
      stronger_price_cents: 2500,
      stripe_stronger_price_ids: { chatgpt: "price_new_3", claude: "price_new_4" },
    });

    // A new price for Stronger alone is a change, and its prices are of the same products.
    made = [];
    const again = await setPrices(bob, "standard", { ...dearer, stronger_price_cents: 2900 });
    expect(again.status).toBe(200);
    expect(made.slice(2)).toEqual([
      {
        like: "price_new_3",
        product_name: "Nearcited standard: stronger ChatGPT, for each location",
        cents: 2900,
      },
      {
        like: "price_new_4",
        product_name: "Nearcited standard: stronger Claude, for each location",
        cents: 2900,
      },
    ]);
    // Left out, as a form from before stronger models sends it, it is kept as it is.
    made = [];
    expect((await setPrices(bob, "standard", { ...dearer, price_cents: 6900 })).status).toBe(200);
    expect(made.map((price) => price.cents)).toEqual([6900, 1900, 2900, 2900]);
    // Empty, the version sells none.
    made = [];
    expect(
      (await setPrices(bob, "standard", { ...dearer, stronger_price_cents: null })).status,
    ).toBe(200);
    expect(made).toHaveLength(2);
    expect(
      (await memoryStore(db, null).listPlanPrices()).find((p) => p.key === "standard")?.current,
    ).toMatchObject({ stronger_price_cents: null, stripe_stronger_price_ids: null });
  });

  it("charge a new subscriber the new price at once", async () => {
    await subscribedThenRepriced();
    db.organizations.length = 0;
    db.memberships.length = 0;
    db.subscriptions.clear();
    const organization = await organizationFor(alice);
    await confirmedCheckout(organization.id, 7800, {
      plan_key: "standard",
      locations: 4,
    });
    expect(checkouts[0]?.items).toEqual([
      { price_id: "price_new_1", quantity: 1 },
      { price_id: "price_new_2", quantity: 1 },
    ]);
  });

  it("leave a current subscriber on their plan, at the price they pay", async () => {
    const organization = await subscribedThenRepriced();
    // The provider reports on the subscription again, still billing the old prices.
    expect((await webhook("sub_1")).status).toBe(200);
    expect(current(organization.id)).toMatchObject({ plan_key: "standard", max_locations: 4 });

    const response = await call(alice, "GET", `/organizations/${organization.id}/account`);
    expect(OrganizationAccountSchema.parse(await response.json()).billing).toMatchObject({
      locations: 4,
      paying: { price_cents: 2000, extra_location_price_cents: 1500, monthly_cents: 3500 },
    });
  });

  it("keep a subscriber's own prices when they change locations, and give another plan's as sold now", async () => {
    const organization = await subscribedThenRepriced();
    const change = (body: unknown) =>
      call(alice, "PUT", `/organizations/${organization.id}/subscription`, body);

    expect(
      SubscriptionChangeSchema.parse(
        await (await change({ plan_key: "standard", locations: 6 })).json(),
      ),
    ).toMatchObject({
      kind: "upgrade",
      monthly_cents: 2000 + 3 * 1500,
    });
    expect(changes[0]?.items).toEqual([
      { price_id: "price_standard", quantity: 1 },
      { price_id: "price_standard_location", quantity: 3 },
    ]);

    // A plan they are not on is bought at today's price, here one that has just gone up.
    db.plans.push(plan("pro", 3));
    db.planPrices.set("pro", { base: "price_pro", extra: null });
    expect(
      (await setPrices(bob, "pro", { price_cents: 9900, extra_location_price_cents: null })).status,
    ).toBe(200);
    await change({ plan_key: "pro" });
    expect(changes[1]?.items).toEqual([{ price_id: "price_new_3", quantity: 1 }]);
  });

  it("tells the operator which plans cannot be bought yet, and sets one up at the amount it has", async () => {
    db.operators.add(bob);
    db.plans.push(plan("pro", 3));
    const listed = async () =>
      Object.fromEntries(
        OperatorPlanSchema.array()
          .parse(await (await call(bob, "GET", "/operator/plans")).json())
          .map((row) => [row.key, row.at_provider]),
      );
    expect(await listed()).toMatchObject({ free: false, standard: true, pro: false });
    // The amount is not changing; what is missing is the price at the provider.
    const response = await setPrices(bob, "pro", {
      price_cents: 3000,
      extra_location_price_cents: null,
    });
    expect(response.status).toBe(200);
    expect(made).toEqual([{ like: null, product_name: "Nearcited pro", cents: 3000 }]);
    expect((await listed()).pro).toBe(true);
  });

  it("can stop a plan selling extra locations, and start it again", async () => {
    db.operators.add(bob);
    await setPrices(bob, "standard", { price_cents: 5900, extra_location_price_cents: null });
    expect(made).toHaveLength(1);
    const organization = await organizationFor(alice);
    const refused = await call(alice, "POST", `/organizations/${organization.id}/checkout`, {
      plan_key: "standard",
      locations: 4,
    });
    expect(refused.status).toBe(422);

    // With no extra-location price to copy, a product is made for the new one.
    await setPrices(bob, "standard", dearer);
    expect(made[2]).toEqual({
      like: null,
      product_name: "Nearcited standard: extra location",
      cents: 1900,
    });
  });

  it("are refused when nothing would change, for the free plan, and for amounts that are surely a slip", async () => {
    db.operators.add(bob);
    expect(
      await errorCode(
        await setPrices(bob, "standard", { price_cents: 2000, extra_location_price_cents: 1500 }),
      ),
    ).toBe("no_change");
    expect(await errorCode(await setPrices(bob, "free", dearer))).toBe("free_plan");
    for (const bad of [
      { price_cents: 0, extra_location_price_cents: 1500 },
      { price_cents: 29.5, extra_location_price_cents: 1500 },
      { price_cents: 5900, extra_location_price_cents: 0 },
      { price_cents: 99_000_000, extra_location_price_cents: null },
      { price_cents: 5900 },
    ]) {
      expect((await setPrices(bob, "standard", bad)).status, JSON.stringify(bad)).toBe(422);
    }
    expect((await setPrices(bob, "nonesuch", dearer)).status).toBe(404);
    expect(made).toEqual([]);
  });

  it("are the operator's alone to set, and need a payment provider", async () => {
    await organizationFor(alice);
    expect((await setPrices(alice, "standard", dearer)).status).toBe(404);
    expect((await setPrices(null, "standard", dearer)).status).toBe(401);
    db.operators.add(bob);
    configured = false;
    expect(await errorCode(await setPrices(bob, "standard", dearer))).toBe("billing_unavailable");
    expect(made).toEqual([]);
  });
});

describe("announcing a price change", () => {
  const dearer = { price_cents: 5900, extra_location_price_cents: 1900 };
  const DAY = 86_400_000;
  const dayFrom = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
  const announce = (user: string | null, key: string, effective_on: string) =>
    call(user, "POST", `/operator/plans/${key}/price-change`, { effective_on });
  const callOff = (user: string | null, key: string) =>
    call(user, "DELETE", `/operator/plans/${key}/price-change`);

  /** Alice subscribes to Standard, then Bob, the operator, puts its prices up. */
  async function repriced() {
    const organization = await organizationFor(alice);
    atProvider.set("sub_1", subscription(organization.id));
    await webhook("sub_1");
    db.operators.add(bob);
    await call(bob, "PUT", "/operator/plans/standard/prices", dearer);
    return organization;
  }

  it("records the day, and queues the announcement for each subscriber on the plan", async () => {
    const organization = await repriced();
    const response = await announce(bob, "standard", dayFrom(45));
    expect(response.status).toBe(201);
    const change = PriceChangeSchema.parse(await response.json());
    expect(change).toMatchObject({
      plan_key: "standard",
      stripe_price_id: "price_new_1",
      effective_at: `${dayFrom(45)}T00:00:00.000Z`,
    });
    expect(steps).toEqual([
      { price_change_id: change.id, organization_id: organization.id, step: "announce" },
    ]);
  });

  it("refuses a price rise less than thirty days away, and a second announcement", async () => {
    await repriced();
    const soon = await announce(bob, "standard", dayFrom(29));
    expect(soon.status).toBe(409);
    expect(await errorCode(soon)).toBe("limit_reached");
    expect(steps).toEqual([]);

    expect((await announce(bob, "standard", dayFrom(31))).status).toBe(201);
    expect((await announce(bob, "standard", dayFrom(60))).status).toBe(409);
    expect(steps).toHaveLength(1);
  });

  it("holds the plan's prices as announced until the change is finished or called off", async () => {
    await repriced();
    await announce(bob, "standard", dayFrom(45));
    const again = await call(bob, "PUT", "/operator/plans/standard/prices", {
      price_cents: 6900,
      extra_location_price_cents: 1900,
    });
    expect(again.status).toBe(409);
    expect(db.plans.find((row) => row.key === "standard")?.price_cents).toBe(5900);
  });

  it("shows the operator the open change with how many were told and moved", async () => {
    const organization = await repriced();
    const change = PriceChangeSchema.parse(
      await (await announce(bob, "standard", dayFrom(45))).json(),
    );
    await memoryStore(db, null).recordPriceChangeNotice(change.id, organization.id, {
      announced_at: new Date().toISOString(),
    });
    const plans = OperatorPlanSchema.array().parse(
      await (await call(bob, "GET", "/operator/plans")).json(),
    );
    expect(plans.find((row) => row.key === "standard")?.price_change).toMatchObject({
      id: change.id,
      told: 1,
      moved: 0,
    });
    expect(plans.find((row) => row.key === "starter")?.price_change).toBeNull();
  });

  it("tells a subscriber on Account settings what they will pay, and from when", async () => {
    const organization = await repriced();
    await announce(bob, "standard", dayFrom(45));
    const account = OrganizationAccountSchema.parse(
      await (await call(alice, "GET", `/organizations/${organization.id}/account`)).json(),
    );
    expect(account.billing).toMatchObject({
      paying: { monthly_cents: 2000 },
      price_change: { monthly_cents: 5900, at: `${dayFrom(45)}T00:00:00.000Z` },
    });
  });

  it("can be called off before the day, telling everyone who was told", async () => {
    const organization = await repriced();
    const change = PriceChangeSchema.parse(
      await (await announce(bob, "standard", dayFrom(45))).json(),
    );
    await memoryStore(db, null).recordPriceChangeNotice(change.id, organization.id, {
      announced_at: new Date().toISOString(),
    });
    steps = [];
    const response = await callOff(bob, "standard");
    expect(response.status).toBe(200);
    expect(PriceChangeSchema.parse(await response.json()).called_off_at).not.toBeNull();
    expect(steps).toEqual([
      { price_change_id: change.id, organization_id: organization.id, step: "call_off" },
    ]);
    // There is nothing left to call off, and the prices can be changed again.
    expect((await callOff(bob, "standard")).status).toBe(404);
    const account = OrganizationAccountSchema.parse(
      await (await call(alice, "GET", `/organizations/${organization.id}/account`)).json(),
    );
    expect(account.billing?.price_change).toBeNull();
  });

  it("is the operator's alone, and needs both the payment provider and outgoing email", async () => {
    await repriced();
    expect((await announce(alice, "standard", dayFrom(45))).status).toBe(404);
    expect((await announce(null, "standard", dayFrom(45))).status).toBe(401);
    expect((await callOff(alice, "standard")).status).toBe(404);
    expect((await announce(bob, "standard", "soon")).status).toBe(422);
    expect((await announce(bob, "nonesuch", dayFrom(45))).status).toBe(404);

    env = { ...env, RESEND_API_KEY: undefined } as unknown as Env;
    const noEmail = await announce(bob, "standard", dayFrom(45));
    expect(noEmail.status).toBe(503);
    expect(db.priceChanges).toEqual([]);
    expect(steps).toEqual([]);
  });
});

describe("lowering what a plan allows", () => {
  const DAY = 86_400_000;
  const dayFrom = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
  /** Standard as the tests set it up, to send back with something changed. */
  const asIs = {
    name: "standard",
    on_sale: true,
    max_queries_per_location: 4,
    assistants: 2,
    scan_every_days: 14,
    max_manual_scans_per_month: 2,
    emails_report: true,
    allowances: {},
  };
  const save = (user: string | null, key: string, body: unknown) =>
    call(user, "PUT", `/operator/plans/${key}`, body);
  const standard = () => db.plans.find((row) => row.key === "standard");

  /** Alice subscribes to Standard; Bob is the operator. */
  async function subscribed() {
    const organization = await organizationFor(alice);
    atProvider.set("sub_1", subscription(organization.id));
    await webhook("sub_1");
    db.operators.add(bob);
    return organization;
  }

  it("is refused on a plan somebody pays for, until a day is given", async () => {
    const organization = await subscribed();
    const response = await save(bob, "standard", { ...asIs, max_queries_per_location: 2 });
    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe("needs_notice");
    expect(standard()?.max_queries_per_location).toBe(4);
    expect(current(organization.id)?.max_queries_per_location).toBe(4);
    expect(steps).toEqual([]);
  });

  it("announces the reduction for the day, tells everyone on the plan, and changes nothing yet", async () => {
    const organization = await subscribed();
    const response = await save(bob, "standard", {
      ...asIs,
      max_queries_per_location: 2,
      emails_report: false,
      reduce_on: dayFrom(40),
    });
    expect(response.status).toBe(200);
    expect(standard()).toMatchObject({ max_queries_per_location: 4, emails_report: true });
    expect(db.limitChanges).toMatchObject([
      {
        plan_key: "standard",
        lowered: {
          max_queries_per_location: { from: 4, to: 2 },
          emails_report: { from: true, to: false },
        },
        effective_at: `${dayFrom(40)}T00:00:00.000Z`,
        completed_at: null,
      },
    ]);
    expect(steps).toEqual([
      {
        limit_change_id: db.limitChanges[0]?.id,
        organization_id: organization.id,
        step: "announce",
      },
    ]);
  });

  it("saves what goes up, and the name, at once, and holds back only what goes down", async () => {
    const organization = await subscribed();
    await save(bob, "standard", {
      ...asIs,
      name: "Standard Plus",
      max_queries_per_location: 2,
      max_manual_scans_per_month: 9,
      reduce_on: dayFrom(40),
    });
    expect(standard()).toMatchObject({
      name: "Standard Plus",
      max_manual_scans_per_month: 9,
      max_queries_per_location: 4,
    });
    expect(current(organization.id)).toMatchObject({
      max_manual_scans_per_month: 9,
      max_queries_per_location: 4,
    });
    expect(Object.keys(db.limitChanges[0]?.lowered ?? {})).toEqual(["max_queries_per_location"]);
  });

  it("refuses a day less than thirty days away, and saves nothing else either", async () => {
    await subscribed();
    const response = await save(bob, "standard", {
      ...asIs,
      name: "Renamed",
      max_queries_per_location: 2,
      reduce_on: dayFrom(20),
    });
    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe("limit_reached");
    expect(standard()?.name).toBe("standard");
    expect(db.limitChanges).toEqual([]);
  });

  it("holds what is going down where it is until the day, and leaves the rest editable", async () => {
    await subscribed();
    await save(bob, "standard", { ...asIs, max_queries_per_location: 2, reduce_on: dayFrom(40) });
    const raised = await save(bob, "standard", { ...asIs, max_queries_per_location: 8 });
    expect(raised.status).toBe(409);
    expect(standard()?.max_queries_per_location).toBe(4);
    const other = await save(bob, "standard", { ...asIs, max_manual_scans_per_month: 5 });
    expect(other.status).toBe(200);
    expect(standard()?.max_manual_scans_per_month).toBe(5);
  });

  it("shows the operator who has been told and who has not, and everyone in the organization what is coming", async () => {
    const organization = await subscribed();
    await save(bob, "standard", { ...asIs, max_queries_per_location: 2, reduce_on: dayFrom(40) });
    const plans = async () =>
      OperatorPlanSchema.array()
        .parse(await (await call(bob, "GET", "/operator/plans")).json())
        .find((row) => row.key === "standard")?.limit_change;
    expect(await plans()).toMatchObject({ told: 0, not_told: ["Raleigh Pizza Group"] });
    await memoryStore(db, null).recordLimitChangeNotice(
      db.limitChanges[0]?.id ?? "",
      organization.id,
      { announced_at: new Date().toISOString() },
    );
    expect(await plans()).toMatchObject({ told: 1, not_told: [] });

    const account = OrganizationAccountSchema.parse(
      await (await call(alice, "GET", `/organizations/${organization.id}/account`)).json(),
    );
    expect(account.limit_change).toEqual({
      lowered: { max_queries_per_location: { from: 4, to: 2 } },
      at: `${dayFrom(40)}T00:00:00.000Z`,
    });
  });

  it("can be called off before the day, telling everyone who was told", async () => {
    const organization = await subscribed();
    await save(bob, "standard", { ...asIs, max_queries_per_location: 2, reduce_on: dayFrom(40) });
    const id = db.limitChanges[0]?.id ?? "";
    await memoryStore(db, null).recordLimitChangeNotice(id, organization.id, {
      announced_at: new Date().toISOString(),
    });
    steps = [];
    const response = await call(bob, "DELETE", "/operator/plans/standard/limit-change");
    expect(response.status).toBe(200);
    expect(steps).toEqual([
      { limit_change_id: id, organization_id: organization.id, step: "call_off" },
    ]);
    expect((await call(bob, "DELETE", "/operator/plans/standard/limit-change")).status).toBe(404);
    expect((await call(alice, "DELETE", "/operator/plans/standard/limit-change")).status).toBe(404);
  });

  it("is made at once on a plan nobody pays for, with no email", async () => {
    const organization = await organizationFor(alice);
    await memoryStore(db, null).applyPlan(organization.id, "standard");
    db.operators.add(bob);
    const response = await save(bob, "standard", { ...asIs, max_queries_per_location: 2 });
    expect(response.status).toBe(200);
    expect(current(organization.id)?.max_queries_per_location).toBe(2);
    expect(db.limitChanges).toEqual([]);
    expect(steps).toEqual([]);
  });

  it("is made at once on the free plan, and each organization on it is told that day", async () => {
    const organization = await organizationFor(alice);
    db.operators.add(bob);
    const free = db.plans.find((row) => row.key === "free");
    const response = await save(bob, "free", {
      name: "free",
      on_sale: true,
      max_queries_per_location: 1,
      assistants: free?.assistants,
      scan_every_days: free?.scan_every_days,
      max_manual_scans_per_month: free?.max_manual_scans_per_month,
      emails_report: free?.emails_report,
      allowances: {},
    });
    expect(response.status).toBe(200);
    expect(current(organization.id)?.max_queries_per_location).toBe(1);
    expect(db.limitChanges).toMatchObject([
      { plan_key: "free", lowered: { max_queries_per_location: { to: 1 } } },
    ]);
    expect(db.limitChanges[0]?.completed_at).not.toBeNull();
    expect(steps).toEqual([
      {
        limit_change_id: db.limitChanges[0]?.id,
        organization_id: organization.id,
        step: "announce",
      },
    ]);
  });

  it("needs outgoing email to announce, and saves nothing without it", async () => {
    await subscribed();
    env = { ...env, RESEND_API_KEY: undefined } as unknown as Env;
    const response = await save(bob, "standard", {
      ...asIs,
      max_queries_per_location: 2,
      reduce_on: dayFrom(40),
    });
    expect(response.status).toBe(503);
    expect(db.limitChanges).toEqual([]);
  });

  describe("its allowances", () => {
    useSampleAllowances();
    const both = { sample_count: 30, sample_access: true };

    it("are raised at once, for everyone on the plan", async () => {
      const organization = await subscribed();
      const response = await save(bob, "standard", { ...asIs, allowances: both });
      expect(response.status).toBe(200);
      expect(standard()?.allowances).toEqual(both);
      expect(current(organization.id)?.allowances).toEqual(both);
      expect(db.limitChanges).toEqual([]);
    });

    it("are neither lowered nor taken away on the spot where somebody pays", async () => {
      const organization = await subscribed();
      await save(bob, "standard", { ...asIs, allowances: both });
      for (const allowances of [{ sample_count: 10, sample_access: true }, { sample_count: 30 }]) {
        const response = await save(bob, "standard", { ...asIs, allowances });
        expect(response.status).toBe(409);
        expect(await errorCode(response)).toBe("needs_notice");
      }
      expect(standard()?.allowances).toEqual(both);
      expect(current(organization.id)?.allowances).toEqual(both);
    });

    it("go down kind by kind on the announced day, while what was raised is saved at once", async () => {
      const organization = await subscribed();
      await save(bob, "standard", { ...asIs, allowances: both });
      const response = await save(bob, "standard", {
        ...asIs,
        max_manual_scans_per_month: 9,
        allowances: { sample_count: 10 },
        reduce_on: dayFrom(40),
      });
      expect(response.status).toBe(200);
      expect(standard()).toMatchObject({ max_manual_scans_per_month: 9, allowances: both });
      expect(db.limitChanges[0]?.lowered).toEqual({
        allowances: {
          sample_count: { from: 30, to: 10 },
          sample_access: { from: true, to: false },
        },
      });

      db.now = new Date(Date.now() + 41 * DAY).toISOString();
      expect(await memoryStore(db, null).applyLimitChange(db.limitChanges[0]?.id ?? "")).toBe(true);
      expect(standard()?.allowances).toEqual({ sample_count: 10 });
      expect(current(organization.id)?.allowances).toEqual({ sample_count: 10 });
    });

    it("hold a kind that is going down where it is, and leave the rest of the plan editable", async () => {
      await subscribed();
      await save(bob, "standard", { ...asIs, allowances: both });
      await save(bob, "standard", {
        ...asIs,
        allowances: { sample_count: 10, sample_access: true },
        reduce_on: dayFrom(40),
      });
      const raised = await save(bob, "standard", {
        ...asIs,
        allowances: { sample_count: 50, sample_access: true },
      });
      expect(raised.status).toBe(409);
      expect(standard()?.allowances).toEqual(both);
      const other = await save(bob, "standard", {
        ...asIs,
        max_manual_scans_per_month: 5,
        allowances: both,
      });
      expect(other.status).toBe(200);
      expect(standard()).toMatchObject({ max_manual_scans_per_month: 5, allowances: both });
    });

    it("are taken away at once on a plan nobody pays for", async () => {
      db.operators.add(bob);
      await save(bob, "standard", { ...asIs, allowances: both });
      const response = await save(bob, "standard", { ...asIs, allowances: {} });
      expect(response.status).toBe(200);
      expect(standard()?.allowances).toEqual({});
      expect(db.limitChanges).toEqual([]);
    });

    it("may name only a kind that exists, with a value it takes", async () => {
      db.operators.add(bob);
      for (const allowances of [
        { typo: 5 },
        { sample_count: 2.5 },
        { sample_count: 0 },
        { sample_access: 3 },
        { sample_access: false },
      ]) {
        const response = await save(bob, "standard", { ...asIs, allowances });
        expect(response.status, JSON.stringify(allowances)).toBe(422);
      }
      expect((await save(bob, "standard", asIs)).status).toBe(200);
      const { allowances: _, ...without } = asIs;
      expect((await save(bob, "standard", without)).status).toBe(422);
      expect(standard()?.allowances).toEqual({});
    });

    it("are set for one organization by the operator, which takes it off its plan", async () => {
      const organization = await subscribed();
      const response = await call(bob, "PUT", `/operator/organizations/${organization.id}/limits`, {
        max_locations: 3,
        max_queries_per_location: 4,
        max_manual_scans_per_month: 2,
        scan_every_days: 14,
        allowances: { sample_count: 5 },
      });
      expect(response.status).toBe(200);
      expect(current(organization.id)).toMatchObject({
        plan_key: null,
        allowances: { sample_count: 5 },
      });
    });

    it("are counted for the month across the locations the plan covers, by the worker alone", async () => {
      // Standard covers three locations, so two for each is six a month between them.
      const organization = await subscribed();
      await save(bob, "standard", {
        ...asIs,
        allowances: { sample_count: 2, sample_access: true },
      });
      const worker = memoryStore(db, null);
      const claim = (kind: string, amount?: number) =>
        worker.claimAllowance(organization.id, kind, amount);
      expect(await claim("sample_count")).toEqual({ claimed: true, allowed: 6, used: 1 });
      expect(await claim("sample_count", 5)).toEqual({ claimed: true, allowed: 6, used: 6 });
      expect(await claim("sample_count")).toEqual({ claimed: false, allowed: 6, used: 6 });
      // Included without a number, there is nothing to count. Not included, nothing to take.
      expect(await claim("sample_access")).toEqual({ claimed: true, allowed: null, used: 0 });
      expect(await claim("nonesuch")).toEqual({ claimed: false, allowed: 0, used: 0 });
      expect(await worker.claimAllowance(crypto.randomUUID(), "sample_count")).toBeNull();
      await expect(
        memoryStore(db, alice).claimAllowance(organization.id, "sample_count"),
      ).rejects.toMatchObject({ kind: "forbidden" });

      const account = async () =>
        OrganizationAccountSchema.parse(
          await (await call(alice, "GET", `/organizations/${organization.id}/account`)).json(),
        );
      expect((await account()).allowance_use).toEqual({ sample_count: 6 });
      // The operator reads it too. A stranger is told nothing.
      const stranger = "c0000000-0000-4000-8000-000000000003";
      expect(await memoryStore(db, bob).getAllowanceUse(organization.id)).toEqual({
        sample_count: 6,
      });
      expect(await memoryStore(db, stranger).getAllowanceUse(organization.id)).toEqual({});

      // Another month starts from nothing.
      const now = new Date();
      db.now = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 2)).toISOString();
      expect((await account()).allowance_use).toEqual({});
      expect(await claim("sample_count")).toEqual({ claimed: true, allowed: 6, used: 1 });
    });

    it("are all given to a test organization, with room to exercise them", async () => {
      db.testAccounts.add(alice);
      const response = await call(alice, "POST", "/organizations", { name: "Exercises" });
      const organization = (await response.json()) as Organization;
      expect(organization.allowances).toMatchObject({ sample_count: 1000, sample_access: true });
    });

    describe("of a kind the database has and this build does not", () => {
      // A migration added the kind, and the Worker that knows it is not deployed yet.
      const withUnknownKind = (row: { allowances: Record<string, number | true> } | undefined) => {
        db.allowanceKinds.set("not_built_yet", true);
        if (row) row.allowances = { not_built_yet: 7, sample_count: 30 };
      };

      it("stay on a plan when it is saved, and are not taken for a reduction", async () => {
        // Somebody pays for the plan, so dropping the kind would have needed thirty days' notice.
        const organization = await subscribed();
        withUnknownKind(standard());
        const response = await save(bob, "standard", {
          ...asIs,
          allowances: { sample_count: 40 },
        });
        expect(response.status).toBe(200);
        expect(standard()?.allowances).toEqual({ not_built_yet: 7, sample_count: 40 });
        expect(current(organization.id)?.allowances).toEqual({
          not_built_yet: 7,
          sample_count: 40,
        });
        expect(db.limitChanges).toEqual([]);
      });

      it("stay on an organization when its limits are set by hand", async () => {
        const organization = await subscribed();
        withUnknownKind(current(organization.id));
        const response = await call(
          bob,
          "PUT",
          `/operator/organizations/${organization.id}/limits`,
          {
            max_locations: 3,
            max_queries_per_location: 4,
            max_manual_scans_per_month: 2,
            scan_every_days: 14,
            allowances: { sample_access: true },
          },
        );
        expect(response.status).toBe(200);
        expect(current(organization.id)?.allowances).toEqual({
          not_built_yet: 7,
          sample_access: true,
        });
      });

      it("cannot be set by name: a form sends only the kinds its build lists", async () => {
        db.operators.add(bob);
        withUnknownKind(standard());
        const response = await save(bob, "standard", {
          ...asIs,
          allowances: { not_built_yet: 9 },
        });
        expect(response.status).toBe(422);
        expect(standard()?.allowances).toEqual({ not_built_yet: 7, sample_count: 30 });
      });
    });
  });
});

describe("the day a plan stops selling Stronger", () => {
  const DAY = 86_400_000;
  const pro = plan("pro", 13, {
    included_locations: 3,
    assistants: 2,
    stronger_price_cents: 2000,
    allowances: { stronger_models: true },
  });

  beforeEach(() => {
    db.plans.push({ ...pro });
    db.planPrices.set("pro", {
      base: "price_pro",
      extra: null,
      stronger: { chatgpt: "price_pro_chatgpt", claude: "price_pro_claude" },
    });
    db.operators.add(bob);
  });

  it("takes the stronger lines off each subscription on it, charging nothing", async () => {
    const organization = await organizationFor(alice);
    const items = [
      { price_id: "price_pro", quantity: 1 },
      { price_id: "price_pro_claude", quantity: 3 },
    ];
    atProvider.set("sub_1", subscription(organization.id, { items, pending: items }));
    await webhook("sub_1");
    expect(current(organization.id)?.stronger_surfaces).toEqual(["claude"]);

    const effective = new Date(Date.now() + 40 * DAY).toISOString();
    const { allowances: _, ...settings } = pro;
    await memoryStore(db, bob).announceLimitChange(
      "pro",
      { ...settings, allowances: {} },
      effective,
    );
    db.now = effective;
    const queue = {
      sendBatch: async (
        messages: Iterable<{ body: LimitChangeMessage | SubscriptionFitMessage }>,
      ) => {
        for (const message of messages) steps.push(message.body);
      },
    };
    expect(await advanceLimitChanges(memoryStore(db, null), queue, new Date(effective))).toBe(1);
    // Nobody is on Stronger from the day, and each subscription is queued to stop paying for it.
    expect(current(organization.id)?.stronger_surfaces).toEqual([]);
    expect(steps).toEqual([{ fit_subscription: organization.id }]);

    const fit = { store: memoryStore(db, null), payments };
    expect(await fitSubscription(organization.id, fit)).toBe("fitted");
    expect(changes).toEqual([
      { what: "reprice", id: "sub_1", items: [{ price_id: "price_pro", quantity: 1 }] },
      { what: "at-period-end", id: "sub_1", items: [{ price_id: "price_pro", quantity: 1 }] },
    ]);

    // Run again, once the provider has the change, it has nothing to do.
    atProvider.set(
      "sub_1",
      subscription(organization.id, { items: [{ price_id: "price_pro", quantity: 1 }] }),
    );
    changes = [];
    expect(await fitSubscription(organization.id, fit)).toBe("nothing to do");
    expect(changes).toEqual([]);
  });
});

describe("the thanks for subscribing", () => {
  it("are sent to the owners once, however often the provider reports the subscription", async () => {
    const organization = await organizationFor(alice);
    db.emails.set(alice, "alice@example.com");
    atProvider.set(
      "sub_1",
      subscription(organization.id, {
        items: [
          { price_id: "price_standard", quantity: 1 },
          { price_id: "price_standard_location", quantity: 2 },
        ],
      }),
    );
    await Promise.all([webhook("sub_1"), webhook("sub_1")]);
    await webhook("sub_1");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toEqual(["alice@example.com"]);
    expect(sent[0]?.subject).toBe("Your Nearcited standard subscription has started");
    expect(sent[0]?.text).toContain("Raleigh Pizza Group is now on the standard plan.");
    expect(sent[0]?.text).toContain("Locations: 5");
    expect(sent[0]?.text).toContain("Price: $50 a month, before tax");
    expect(sent[0]?.text).toContain("Renews: November 9, 2026");
    expect(sent[0]?.text).toContain("https://app.example/settings");
  });

  it("are not said again for a change of plan, a retried payment or the end", async () => {
    const organization = await organizationFor(alice);
    db.emails.set(alice, "alice@example.com");
    atProvider.set("sub_1", subscription(organization.id));
    await webhook("sub_1");
    for (const next of [
      { items: [{ price_id: "price_starter", quantity: 1 }] },
      { status: "past_due" },
      { status: "canceled" },
    ]) {
      atProvider.set("sub_1", subscription(organization.id, next));
      await webhook("sub_1");
    }
    expect(sent).toHaveLength(1);
  });

  it("are said again for a new subscription after the last one ended", async () => {
    const organization = await organizationFor(alice);
    db.emails.set(alice, "alice@example.com");
    atProvider.set("sub_1", subscription(organization.id));
    await webhook("sub_1");
    atProvider.set("sub_1", subscription(organization.id, { status: "canceled" }));
    await webhook("sub_1");
    atProvider.set("sub_2", subscription(organization.id, { id: "sub_2" }));
    await webhook("sub_2");
    expect(sent).toHaveLength(2);
  });

  it("are not sent for a subscription that has not been paid for yet", async () => {
    const organization = await organizationFor(alice);
    db.emails.set(alice, "alice@example.com");
    atProvider.set("sub_1", subscription(organization.id, { status: "incomplete" }));
    await webhook("sub_1");
    expect(sent).toHaveLength(0);
  });

  it("do not fail the webhook when the email cannot be sent", async () => {
    const organization = await organizationFor(alice);
    db.emails.set(alice, "alice@example.com");
    mailFails = true;
    atProvider.set("sub_1", subscription(organization.id));
    expect((await webhook("sub_1")).status).toBe(200);
    expect(current(organization.id)?.plan_key).toBe("standard");
  });
});
