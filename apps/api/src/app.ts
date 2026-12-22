import {
  assistantOf,
  type DraftKind,
  hostOf,
  isGoogleReviewForm,
  MarketingUpdateSchema,
  type OptOutAnswer,
  type PlanAssistant,
  type Rates,
  type ReviewStop,
  toPublicAudit,
  type VisitSent,
  VisitSentSchema,
} from "@nearcited/shared";
import { type Context, Hono } from "hono";
import { askingKeys } from "./actions/review-requests";
import { type AuthedUser, type Authenticate, authenticateWithSupabase } from "./auth";
import { thankForSubscription } from "./billing/started";
import { createStripePayments } from "./billing/stripe";
import { syncSubscription } from "./billing/sync";
import { type Payments, SignatureError, SubscriptionEndingError } from "./billing/types";
import { DeliveryReportSignatureError, readDeliveryReport } from "./email/delivery-reports";
import { type Email, sendEmail } from "./email/report";
import type { Env } from "./env";
import { ApiError } from "./errors";
import { foundRoutes, reviewChoicePage } from "./found";
import { type PrivacyCenter, privacyContactPage } from "./privacy-center";
import { usesSampleData } from "./providers";
import type { SampleVerification } from "./review-verification";
import { actionRoutes } from "./routes/actions";
import { alertRoutes } from "./routes/alerts";
import { billingRoutes } from "./routes/billing";
import { connectionRoutes } from "./routes/connections";
import { draftRoutes } from "./routes/drafts";
import { fetchRoutes } from "./routes/fetches";
import { googleRoutes } from "./routes/google";
import { hostedPagesRoutes } from "./routes/hosted-pages";
import { listingRoutes } from "./routes/listings";
import { locationRoutes } from "./routes/locations";
import { memberRoutes } from "./routes/members";
import { operatorRoutes } from "./routes/operator";
import { organizationRoutes } from "./routes/organizations";
import { pageRoutes } from "./routes/pages";
import { receiptRoutes } from "./routes/receipts";
import { reviewRequestRoutes } from "./routes/review-requests";
import { scanRoutes } from "./routes/scans";
import { visitRoutes } from "./routes/visits";
import { wordpressRoutes } from "./routes/wordpress";
import { createAdminClient, createAnonClient, createSupabaseStore } from "./store/supabase";
import { type Store, StoreError } from "./store/types";
import { uuidParam } from "./validation";

export type AppEnv = {
  Bindings: Env;
  Variables: {
    user: AuthedUser;
    store: Store;
    deployment: Deployment;
    /** The payment provider, made when a route asks. Null in a deployment with none set up. */
    payments: () => Payments | null;
    /** Sends an email from a request: an invitation, the one email a request sends. */
    send: (to: string[], email: Email) => Promise<void>;
  };
};

export interface AppDeps {
  /** Only supplied by a synthetic exercise. The deployment has no verification outbox. */
  verification?: SampleVerification;
  /** Only supplied by a synthetic exercise, for the same reason. */
  privacy?: PrivacyCenter;
  authenticate: Authenticate;
  /**
   * A store for a caller who is not signed in. It reads the price list and an audit by its
   * token, and counts a visit for whoever holds a site's key.
   */
  publicStore?: (env: Env) => Store;
  /**
   * The worker's store, which bypasses row-level security. Used by one route: the payment
   * provider's webhook, whose caller is the provider and is known by its signature.
   */
  workerStore?: (env: Env) => Store;
  /** The payment provider, or null when this deployment has none set up. */
  payments?: (env: Env) => Payments | null;
  /**
   * Sends an email. The webhook uses it to thank an organization's owners for subscribing, and an
   * owner's invitation uses it to reach the person invited.
   */
  sendEmail?: (env: Env, to: string[], email: Email) => Promise<void>;
  /**
   * What the operator's view says about this deployment. Passed in by the Worker's entry point,
   * the one place allowed to read the tuning.
   */
  deployment?: Deployment;
}

export interface Deployment {
  /** The model each assistant is asked with, by surface. */
  models: Record<string, string>;
  /**
   * What each model costs. Used on the server to price usage for the operator, and never sent
   * to anyone: only the dollars worked out from it are.
   */
  rates?: Rates;
  /**
   * The kinds of draft this build has instructions to write on real data. None without the
   * private tuning.
   */
  draft_kinds?: readonly DraftKind[];
  /** The assistants the tuning has a stronger model for, which are the only ones it is sold on. */
  stronger_assistants?: readonly PlanAssistant[];
}

/** The token in an audit's link: 64 hex characters. Anything else is not worth a query. */
const AUDIT_TOKEN = /^[0-9a-f]{64}$/;

const STORE_ERRORS = {
  conflict: { status: 409, message: "That already exists." },
  forbidden: { status: 403, message: "You do not have access to do that." },
} as const;

/** More than the line on a site ever sends. Anything longer is not read. */
const LONGEST_VISIT = 4096;

/** What the line on a site sent, or null when it is not that. */
function readVisit(body: string): VisitSent | null {
  if (body.length > LONGEST_VISIT) return null;
  try {
    return VisitSentSchema.safeParse(JSON.parse(body)).data ?? null;
  } catch {
    return null;
  }
}

/** Billing needs both secrets: one to ask the provider, one to know it is the provider asking. */
function stripeFromEnv(env: Env): Payments | null {
  return env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET
    ? createStripePayments(env.STRIPE_SECRET_KEY, env.STRIPE_WEBHOOK_SECRET)
    : null;
}

/** What a path nothing answers gets, under the API or beside it. */
const noSuchRoute = (c: Context<AppEnv>) =>
  c.json({ error: { code: "not_found", message: "No such route" } }, 404);

export function createApp(deps: AppDeps = { authenticate: authenticateWithSupabase }) {
  const app = new Hono<AppEnv>().basePath("/api");
  const paymentsFor = deps.payments ?? stripeFromEnv;
  const publicStoreFor =
    deps.publicStore ?? ((env: Env) => createSupabaseStore(createAnonClient(env)));

  app.get("/health", (c) => c.json({ ok: true }));

  app.on(["GET", "POST"], "/review-links/:token", async (c) => {
    const token = uuidParam(c, "token", "Review link");
    const choice = await publicStoreFor(c.env).openReviewLink(token);
    if (!choice || !isGoogleReviewForm(choice.form))
      throw new ApiError(404, "not_found", "This review link is unavailable.");
    const offer = choice.expired ? undefined : choice.sample_offer;
    if (deps.verification && usesSampleData(c.env) && (offer || c.req.method === "POST")) {
      try {
        return await deps.verification.respond(c.req.raw, token, choice.form, offer);
      } catch {
        // A provider error might include the submitted address. Never log or echo it.
        return reviewChoicePage(choice);
      }
    }
    if (c.req.method === "POST") throw new ApiError(404, "not_found", "Email is unavailable.");
    return reviewChoicePage(choice);
  });

  // The customer privacy center. No sign-in: a code sent to the mailbox comes before anything is
  // shown. A deployment installs no center, so it collects no address and names the contact.
  app.on(["GET", "POST"], "/privacy-center", (c) => {
    if (deps.privacy && usesSampleData(c.env)) return deps.privacy.respond(c.req.raw);
    if (c.req.method === "POST") return noSuchRoute(c);
    return privacyContactPage();
  });

  // A shareable audit. No sign-in: holding the link is the permission, and the database function
  // behind it answers only for a token that is neither revoked nor expired.
  app.get("/audits/:token", async (c) => {
    const token = c.req.param("token");
    const store = publicStoreFor(c.env);
    const audit = AUDIT_TOKEN.test(token) ? await store.getAuditByToken(token) : null;
    if (!audit) throw new ApiError(404, "not_found", "This report is no longer available.");
    // The link is the secret, so keep the page out of shared caches and search results.
    c.header("Cache-Control", "private, no-store");
    c.header("X-Robots-Tag", "noindex, nofollow");
    return c.json(toPublicAudit(audit));
  });

  // The price list. No sign-in: it is what a visitor reads before deciding to make an account.
  app.get("/plans", async (c) => {
    const store = publicStoreFor(c.env);
    c.header("Cache-Control", "public, max-age=300");
    return c.json(await store.listPlans());
  });

  // A visit to a business's own site that came from an assistant, reported by the line on that
  // site. No sign-in: the visitor is a stranger who holds only the site's key, and the database
  // function behind this answers to the key. Which assistant it was is worked out here from
  // what the visit carried, and the site it is on is the one the browser says it is posting
  // from, never one the body names. The answer is the same whatever became of it, so asking
  // tells nobody whether a key is somebody's.
  app.post("/visits", async (c) => {
    const tooLong = Number(c.req.header("Content-Length") ?? 0) > LONGEST_VISIT;
    const sent = tooLong ? null : readVisit(await c.req.text());
    const host = hostOf(c.req.header("Origin"));
    if (sent && host) {
      const store = publicStoreFor(c.env);
      if ("check" in sent) {
        await store.checkVisitLine({ key: sent.key, host });
      } else {
        const assistant = assistantOf(sent);
        if (assistant) await store.recordVisit({ key: sent.key, host, assistant, path: sent.path });
      }
    }
    return c.body(null, 204);
  });

  // The payment provider reporting on a subscription. No sign-in: the signature on the request is
  // what says it came from the provider, and nothing in the body is acted on. The subscription
  // is read back from the provider and the organization's plan made to agree with it. This is
  // the one route that uses the worker's store, because a plan is not a member's to change.
  app.post("/stripe/webhook", async (c) => {
    const payments = paymentsFor(c.env);
    if (!payments) {
      throw new ApiError(503, "billing_unavailable", "No payment provider is set up here.");
    }
    let subscriptionId: string | null;
    try {
      subscriptionId = await payments.readEvent(
        await c.req.text(),
        c.req.header("Stripe-Signature") ?? null,
      );
    } catch (error) {
      if (!(error instanceof SignatureError)) throw error;
      throw new ApiError(400, "invalid_signature", "The signature did not verify.");
    }
    const subscription = subscriptionId ? await payments.getSubscription(subscriptionId) : null;
    if (subscription) {
      const store = (deps.workerStore ?? ((env) => createSupabaseStore(createAdminClient(env))))(
        c.env,
      );
      const outcome = await syncSubscription(subscription, store);
      console.log(`Subscription ${subscription.id} ${outcome}`);
      if (outcome === "applied" && subscription.organization_id) {
        // The plan is already right, and the provider would only send the news again: an email
        // that cannot be sent is not a reason to tell it the webhook failed.
        try {
          const send = deps.sendEmail ?? sendEmail;
          await thankForSubscription(subscription.organization_id, subscription, {
            store,
            send: (to, email) => send(c.env, to, email),
            appUrl: c.env.APP_URL,
          });
        } catch (error) {
          console.error(`Thanking for subscription ${subscription.id} failed`, error);
        }
      }
    }
    return c.json({ received: true });
  });

  // Wait for the restricted write before acknowledging a signed report or link.
  const persist = async (env: Env, message: ReviewStop) => {
    if (env.REVIEW_STOP_KEY) {
      try {
        await publicStoreFor(env).recordReviewStop(env.REVIEW_STOP_KEY, message);
        return;
      } catch {
        // Never echo the capability, report or fingerprint.
      }
    }
    throw new ApiError(503, "stop_unavailable", "Please try again.");
  };
  // Pull only. No merchant-supplied URLs, mailbox data or reusable link tokens.
  app.post("/marketing-stops", async (c) => {
    c.header("Cache-Control", "no-store");
    const key = c.env.REVIEW_STOP_KEY;
    if (c.env.PROVIDER_MODE !== "mock" || !key) return noSuchRoute(c);
    const secret = c.req.header("Authorization")?.match(/^Bearer (\S{32,128})$/)?.[1];
    const denied = new ApiError(403, "forbidden", "Access denied.");
    if (!secret) throw denied;
    const change = MarketingUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!change.success) throw new ApiError(400, "invalid", "Invalid update.");
    const result = await publicStoreFor(c.env)
      .marketingRelay(key, secret, change.data)
      .catch(() => {
        throw new ApiError(503, "marketing_unavailable", "Please try again.");
      });
    if (!result) throw denied;
    return c.json(result);
  });

  app.on(["GET", "POST"], "/opt-out/:token/marketing", async (c) => {
    c.header("Cache-Control", "no-store");
    const keys = await askingKeys(c.env.CONNECTIONS_KEY, c.env.REVIEW_LINK_KEYS?.split(","));
    const receipt = await keys?.readChoiceToken(c.req.param("token"));
    if (!receipt) return noSuchRoute(c);
    const submit = c.req.method === "POST";
    // Commit the local stop independently. A failed relay must never roll it back.
    if (submit) await persist(c.env, { choice: receipt, scope: "business" });
    const key = c.env.REVIEW_STOP_KEY;
    if (!key || c.env.PROVIDER_MODE !== "mock") return c.json({ marketing: "unavailable" });
    try {
      return c.json(await publicStoreFor(c.env).marketingChoice(key, receipt, submit));
    } catch {
      throw new ApiError(503, "marketing_unavailable", "Please try again.");
    }
  });

  app.post("/opt-out/:token/cancel", async (c) => {
    const keys = await askingKeys(c.env.CONNECTIONS_KEY, c.env.REVIEW_LINK_KEYS?.split(","));
    const choice = await keys?.readChoiceToken(c.req.param("token"));
    if (!choice) throw new ApiError(404, "not_found", "This link does not work.");
    await persist(c.env, { choice, scope: "cancel" });
    c.header("Cache-Control", "no-store");
    return c.body(null, 204);
  });
  app.post("/opt-out/:token", async (c) => {
    const keys = await askingKeys(c.env.CONNECTIONS_KEY, c.env.REVIEW_LINK_KEYS?.split(","));
    const token = c.req.param("token");
    const choice = await keys?.readChoiceToken(token);
    if (choice) await persist(c.env, { choice, scope: "business" });
    else {
      const carried = await keys?.readOptOutToken(token);
      if (!carried) throw new ApiError(404, "not_found", "This link does not work.");
      await persist(c.env, { opt_out: carried });
    }
    c.header("Cache-Control", "no-store");
    return c.json({ opted_out: true } satisfies OptOutAnswer);
  });

  // The same link opened in a browser, by a mail client that does not post the one click: it goes
  // to the page, where the click is made. Opening it records nothing, as a mail scanner may.
  app.get("/opt-out/:token", (c) =>
    c.redirect(`/opt-out/${encodeURIComponent(c.req.param("token"))}`, 303),
  );

  // The email provider reporting delivery, a hard bounce or a complaint. No
  // sign-in: the signature is what says it came from the provider. It is checked, each address is
  // made its keyed fingerprint and the stop recorded before answering.
  app.post("/resend/webhook", async (c) => {
    const secret = c.env.RESEND_WEBHOOK_SECRET;
    const keys = await askingKeys(c.env.CONNECTIONS_KEY);
    if (!secret || !keys) {
      throw new ApiError(
        503,
        "reports_unavailable",
        "Reports from the email provider are off here.",
      );
    }
    let report: Awaited<ReturnType<typeof readDeliveryReport>>;
    try {
      report = await readDeliveryReport(
        await c.req.text(),
        {
          id: c.req.header("svix-id") ?? null,
          timestamp: c.req.header("svix-timestamp") ?? null,
          signature: c.req.header("svix-signature") ?? null,
        },
        secret,
      );
    } catch (error) {
      if (!(error instanceof DeliveryReportSignatureError)) throw error;
      throw new ApiError(400, "invalid_signature", "The signature did not verify.");
    }
    if (report?.reason) {
      for (const address of report.addresses) {
        const fingerprint = await keys.fingerprint(address);
        await persist(c.env, { stopped: { fingerprint, reason: report.reason } });
      }
    }
    if (report?.delivery) await persist(c.env, { delivery: report.delivery });
    return c.json({ received: true });
  });

  // Everything below requires a signed-in user.
  app.use("*", async (c, next) => {
    const identity = await deps.authenticate(c.req.raw, c.env);
    if (!identity) throw new ApiError(401, "unauthenticated", "Sign in to continue.");
    c.set("user", identity.user);
    c.set("store", identity.store);
    c.set("deployment", deps.deployment ?? { models: {} });
    c.set("payments", () => paymentsFor(c.env));
    c.set("send", (to, email) => (deps.sendEmail ?? sendEmail)(c.env, to, email));
    await next();
  });

  app.route("/", organizationRoutes);
  app.route("/", memberRoutes);
  app.route("/", operatorRoutes);
  app.route("/", locationRoutes);
  app.route("/", scanRoutes);
  app.route("/", billingRoutes);
  app.route("/", connectionRoutes);
  app.route("/", googleRoutes);
  app.route("/", actionRoutes);
  app.route("/", alertRoutes);
  app.route("/", draftRoutes);
  app.route("/", listingRoutes);
  app.route("/", pageRoutes);
  app.route("/", wordpressRoutes);
  app.route("/", hostedPagesRoutes);
  app.route("/", reviewRequestRoutes);
  app.route("/", receiptRoutes);
  app.route("/", visitRoutes);
  app.route("/", fetchRoutes);

  app.notFound(noSuchRoute);

  app.onError((error, c) => {
    if (error instanceof SubscriptionEndingError) {
      error = new ApiError(409, "subscription_ending", error.message);
    }
    if (error instanceof ApiError) {
      return c.json({ error: { code: error.code, message: error.message } }, error.status);
    }
    if (error instanceof StoreError) {
      if (error.kind === "limit") {
        // The message names the limit and its value. It is written in the database trigger.
        return c.json({ error: { code: "limit_reached", message: error.message } }, 409);
      }
      if (error.kind !== "unexpected") {
        const { status, message } = STORE_ERRORS[error.kind];
        return c.json({ error: { code: error.kind, message } }, status);
      }
    }
    console.error(`${c.req.method} ${c.req.path} failed`, error);
    return c.json({ error: { code: "internal", message: "Something went wrong." } }, 500);
  });

  // The API, and beside it the question a review request's link opens on the way to the review
  // form, which a customer opens with no sign-in and which uses no store (`found.ts`).
  const root = new Hono<AppEnv>();
  root.route("/r", foundRoutes);
  root.route("/", app);
  root.notFound(noSuchRoute);
  return root;
}
