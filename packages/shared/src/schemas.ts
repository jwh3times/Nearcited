import { z } from "zod";
import { allowanceErrors } from "./allowances";
import { CUSTOMER_WORDING_VERSION } from "./customer-wording";
import { PAGE_FETCHER_KEYS, type PageFetcher } from "./hosted-pages";
import {
  isCountry,
  normalizePhone,
  normalizePostalCode,
  normalizeTimeZone,
  normalizeWebsite,
} from "./inputs";
import { STANDING_PERMISSION_AFTER } from "./standing-permission";

/**
 * Wire types shared by the API and the web app. Field names stay snake_case end to end so
 * rows from Postgres, API payloads, and client state are the same shape.
 */

export const QUERY_KINDS = ["ai_prompt", "search_keyword"] as const;
export const QueryKindSchema = z.enum(QUERY_KINDS);
export type QueryKind = z.infer<typeof QueryKindSchema>;

export const SURFACES = [
  "chatgpt",
  "gemini",
  "perplexity",
  "claude",
  "google_ai_overview",
  "google_local_pack",
  "google_organic",
  "google_ai_mode",
] as const;
export const SurfaceSchema = z.enum(SURFACES);
export type Surface = z.infer<typeof SurfaceSchema>;

/** The assistants a plan's scans can ask. A plan with fewer lets the owner choose which. */
export const PLAN_ASSISTANTS = ["chatgpt", "claude"] as const satisfies readonly Surface[];
export const PlanAssistantSchema = z.enum(PLAN_ASSISTANTS);
export type PlanAssistant = z.infer<typeof PlanAssistantSchema>;

/**
 * How an assistant is asked: with the model the deployment checks everyone with, or a stronger
 * one its organization pays for. See `docs/adr/0021-a-stronger-model-is-a-line-of-the-plans-price.md`.
 */
export const TIERS = ["standard", "stronger"] as const;
export const TierSchema = z.enum(TIERS);
export type Tier = z.infer<typeof TierSchema>;

/** A prompt is asked of assistants; a keyword is searched on Google. */
export const SURFACES_BY_KIND: Record<QueryKind, readonly Surface[]> = {
  ai_prompt: ["chatgpt", "gemini", "perplexity", "claude"],
  search_keyword: ["google_local_pack", "google_organic", "google_ai_overview", "google_ai_mode"],
};

/** The surfaces whose answers list the pages they were built from. */
export const CITING_SURFACES: readonly Surface[] = [
  ...SURFACES_BY_KIND.ai_prompt,
  "google_ai_overview",
  "google_ai_mode",
];

export const SURFACE_LABELS: Record<Surface, string> = {
  chatgpt: "ChatGPT",
  gemini: "Gemini",
  perplexity: "Perplexity",
  claude: "Claude",
  google_ai_overview: "AI Overview",
  google_local_pack: "Map pack",
  google_organic: "Organic",
  google_ai_mode: "AI Mode",
};

/** How a surface is named inside a sentence: a Google surface takes its article, an assistant its label. */
export const SURFACE_IN_SENTENCE: Record<Surface, string> = {
  ...SURFACE_LABELS,
  google_ai_overview: "the AI Overview",
  google_local_pack: "the map pack",
  google_organic: "the organic results",
  google_ai_mode: "AI Mode",
};

export const QUERY_KIND_LABELS: Record<QueryKind, string> = {
  ai_prompt: "Assistant prompt",
  search_keyword: "Google keyword",
};

export const SCAN_STATUSES = ["queued", "running", "succeeded", "failed"] as const;
export const ScanStatusSchema = z.enum(SCAN_STATUSES);
export type ScanStatus = z.infer<typeof ScanStatusSchema>;

export const ScanTriggerSchema = z.enum(["manual", "scheduled"]);
export type ScanTrigger = z.infer<typeof ScanTriggerSchema>;

export const RecommendationStatusSchema = z.enum(["open", "done", "dismissed"]);
export type RecommendationStatus = z.infer<typeof RecommendationStatusSchema>;

const Id = z.uuid();
/** A moment as the database writes it, with its offset. */
const Instant = z.iso.datetime({ offset: true });
const Count = z.number().int().nonnegative();
const Timestamp = z.string();

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

/**
 * What a plan allows of one kind of work: true when it is included, or how many a month for
 * each location the plan covers. See `docs/adr/0012-a-plans-allowances-are-one-set.md`.
 */
export const AllowanceSchema = z.union([z.literal(true), z.number().int().positive()]);
export type Allowance = z.infer<typeof AllowanceSchema>;

/**
 * Allowances by kind (`ALLOWANCE_KINDS`). A kind that is absent is not included. A kind this
 * build does not know is kept as it came, so that saving a plan cannot drop it.
 */
export const AllowancesSchema = z.record(z.string(), AllowanceSchema);
export type Allowances = z.infer<typeof AllowancesSchema>;

/** How much of each counted allowance is used in a calendar month (UTC), by kind. */
export const AllowanceUseSchema = z.record(z.string(), z.number().int().nonnegative());
export type AllowanceUse = z.infer<typeof AllowanceUseSchema>;

/** What became of taking some of an allowance for a piece of work. */
export const AllowanceClaimSchema = z.object({
  /** False when the kind is not included, or the month's number would be passed. */
  claimed: z.boolean(),
  /**
   * The month's number, across the locations the plan covers. Null for a kind that is included
   * without a number, 0 for one that is not included.
   */
  allowed: z.number().int().nonnegative().nullable(),
  /** How much of the month is used, after this. */
  used: z.number().int().nonnegative(),
});
export type AllowanceClaim = z.infer<typeof AllowanceClaimSchema>;

export const OrganizationSchema = z.object({
  id: Id,
  name: z.string(),
  /** How many locations the organization may have. */
  max_locations: z.number().int().nonnegative(),
  /** How many active prompts and keywords each location may have. Retired ones do not count. */
  max_queries_per_location: z.number().int().nonnegative(),
  /**
   * How many scans members may start by hand, across the organization, in a calendar month
   * (UTC). The first scan it ever runs is not counted.
   */
  max_manual_scans_per_month: z.number().int().nonnegative(),
  /** How many days apart its locations are scanned. 1 is daily. */
  scan_every_days: z.number().int().positive(),
  /** The surfaces its scans check. Null means every surface that is set up. */
  surfaces: z.array(SurfaceSchema).nullable(),
  /**
   * The assistants it pays to have checked on a stronger model. Set from its subscription by the
   * worker alone; an assistant here that it is not checked on is not asked at all.
   */
  stronger_surfaces: z.array(PlanAssistantSchema),
  /**
   * True for an organization made by a test account. Its scans run on generated sample data and
   * the interface says so. See `docs/adr/0003-platform-roles-and-test-accounts.md`.
   */
  is_test: z.boolean(),
  /** Whether its owners are emailed a report after each scheduled scan. */
  emails_report: z.boolean(),
  /** The kinds of work it may have done, copied from its plan or set by the operator. */
  allowances: AllowancesSchema,
  /** The plan it is on. Null when its limits were set by hand, which no plan then changes. */
  plan_key: z.string().nullable(),
  created_at: Timestamp,
});
export type Organization = z.infer<typeof OrganizationSchema>;

/**
 * Something on sale: a price, and what an organization on it may do. Prices are US cents a month.
 * See `docs/adr/0006-plans-are-rows.md`.
 */
export const PlanSchema = z.object({
  key: z.string(),
  name: z.string(),
  /** The order plans are shown in, cheapest first. */
  position: z.number().int(),
  /** False for a plan no longer sold, which the organizations on it keep. */
  on_sale: z.boolean(),
  /** For the locations the plan includes. */
  price_cents: z.number().int().nonnegative(),
  included_locations: z.number().int().positive(),
  /** For each location beyond those. Null when no more can be added. */
  extra_location_price_cents: z.number().int().positive().nullable(),
  max_queries_per_location: z.number().int().nonnegative(),
  /** How many assistants its scans ask. Fewer than there are means the owner chooses which. */
  assistants: z.number().int().positive(),
  scan_every_days: z.number().int().positive(),
  /** Scans started by hand, across the organization, in a calendar month (UTC). */
  max_manual_scans_per_month: z.number().int().nonnegative(),
  /** Whether owners are emailed a report after each scan. */
  emails_report: z.boolean(),
  /**
   * For each location paid for, on each assistant on Stronger, a month, in US cents. Null where
   * the plan sells no stronger model at its current prices. Whether the plan includes one is its
   * `stronger_models` allowance.
   */
  stronger_price_cents: z.number().int().positive().nullable(),
  /** The kinds of work it includes. */
  allowances: AllowancesSchema,
});
export type Plan = z.infer<typeof PlanSchema>;

export const LocationSchema = z.object({
  id: Id,
  organization_id: Id,
  name: z.string(),
  website: z.string().nullable(),
  phone: z.string().nullable(),
  address_line: z.string().nullable(),
  city: z.string(),
  region: z.string().nullable(),
  postal_code: z.string().nullable(),
  country_code: z.string(),
  google_place_id: z.string().nullable(),
  /**
   * The point its Google results are checked from, found by the worker from its address
   * (`docs/adr/0023-google-results-are-bought-and-checked-from-one-point.md`). Null until found,
   * and when nothing could be.
   */
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  /** Whether the point is its street address or the middle of its city. */
  point_source: z.enum(["address", "city"]).nullable(),
  /**
   * What was looked up to find the point (`pointQuery`). When it is no longer what the location
   * holds, the address has changed and the point is found again before its next Google check.
   */
  geocoded_from: z.string().nullable(),
  primary_category: z.string().nullable(),
  /** What the business does, in its owner's words. A draft states nothing about it but this. */
  what_we_do: z.string().nullable(),
  /**
   * The IANA name of its time zone, such as `America/Chicago`, so a morning can be worked out
   * where the business is. Null until someone sets it.
   */
  time_zone: z.string().nullable(),
  /**
   * True while the organization has more locations than its plan covers and this is one of those
   * not being scanned. Everything measured so far stays readable.
   */
  paused_by_plan: z.boolean(),
  last_scanned_at: Timestamp.nullable(),
  /**
   * When the daily run that will scan it next starts: the first run still to come at which it is
   * due, worked out by `next_scan_at()` from the rule the schedule picks locations by. From the
   * run's time on, today's run counts as past. Null when no run would scan it: paused by its plan,
   * no active prompt, or its organization closing. It assumes each run takes every location due.
   */
  next_scan_at: Timestamp.nullable(),
  created_at: Timestamp,
});
export type Location = z.infer<typeof LocationSchema>;

/** Only an operator receives the revision used to submit a manual decision. */
export const BusinessReviewSchema = z.object({
  status: z.enum(["needs_review", "verified", "denied"]),
  revision: z.string().optional(),
  category: z.enum(["allowed", "uncertain", "sensitive"]).optional(),
});
export type BusinessReview = z.infer<typeof BusinessReviewSchema>;

const decisionBase = z.object({
  revision: z.string().min(1).max(128),
  business_ref: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9-]{3,79}$/),
});
export const BusinessDecisionSchema = z.discriminatedUnion("outcome", [
  decisionBase.extend({ outcome: z.enum(["deny", "hold"]) }).strict(),
  decisionBase
    .extend({
      outcome: z.literal("verify"),
      legal_name: z.string().trim().min(2).max(160),
      postal_address: z.string().trim().min(8).max(300),
      business_email: z.email().max(254),
      reply_email: z.email().max(254),
      control: z.enum(["website", "listing"]),
      identity_confirmed: z.literal(true),
      authority_confirmed: z.literal(true),
      all_owners_confirmed: z.literal(true).optional(),
      address_authorized: z.literal(true),
      mailboxes_confirmed: z.literal(true),
    })
    .strict(),
]);
export type BusinessDecision = z.infer<typeof BusinessDecisionSchema>;

export const MERCHANT_SAMPLE_CODE = "482615";
/** Change this and the database version together for a material edit to the agreement. An edit to
 * what customers read takes a new `CUSTOMER_WORDING_VERSION` instead. */
export const MERCHANT_VERSION = "2026-12-17";
const merchantBase = z.object({ review_id: z.uuid(), version: z.literal(MERCHANT_VERSION) });
export const MerchantChangeSchema = z.discriminatedUnion("step", [
  merchantBase
    .extend({
      step: z.literal("contacts"),
      reply_email: z.email().max(254),
      postal_address: z.string().trim().min(8).max(300),
    })
    .strict(),
  merchantBase.extend({ step: z.literal("destination"), url: z.url().max(2048) }).strict(),
  merchantBase.extend({ step: z.literal("agreement"), accepted: z.literal(true) }).strict(),
  merchantBase
    .extend({
      step: z.literal("preview"),
      approved: z.literal(true),
      wording: z.literal(CUSTOMER_WORDING_VERSION),
    })
    .strict(),
  merchantBase.extend({ step: z.literal("test"), code: z.string().regex(/^\d{6}$/) }).strict(),
]);
export type MerchantChange = z.infer<typeof MerchantChangeSchema>;
export const MerchantSetupSchema = merchantBase.extend({
  step: z.enum(["renew", "contacts", "destination", "agreement", "preview", "test", "pending"]),
  business: z.string(),
  zone: z.string().nullable(),
  reply_email: z.string().nullable(),
  postal_address: z.string().nullable(),
  destination: z.string().nullable(),
  accepted_at: z.string().nullable(),
  tested_at: z.string().nullable(),
});
export type MerchantSetup = z.infer<typeof MerchantSetupSchema>;

export const ReviewLinkInputSchema = z.strictObject({
  transaction_id: Id,
  completed: z.literal(true),
});
export const ReviewLinkSchema = z.object({ token: Id });
export const ReviewCapacitySchema = z.object({
  waiting: z.array(
    z.object({
      scheduled_at: z.iso.datetime({ offset: true }),
      remaining: z.number().int().nonnegative(),
    }),
  ),
  scheduled_at: z.iso.datetime({ offset: true }),
  month: z.iso.date(),
  remaining: z.number().int().nonnegative(),
  owner_notice: z.boolean(),
});
export type ReviewCapacity = z.infer<typeof ReviewCapacitySchema>;
export const ReviewApprovalSchema = z.strictObject({});
export const ReviewApprovalResultSchema = z.strictObject({
  approved: z.number().int().nonnegative(),
});
export const REVIEW_EXCLUSIONS = [
  "Cancelled transaction",
  "Refund",
  "Duplicate",
  "Incorrect recipient",
] as const;
export const ReviewExclusionSchema = z.enum(REVIEW_EXCLUSIONS);
export const ReviewPlaceSchema = z.discriminatedUnion("step", [
  z.strictObject({
    step: z.literal("prepare"),
    receipt: z.uuid(),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    /** Kept only until its code can no longer be entered, or the verified request ends. */
    address: z.email().max(254).toLowerCase().endsWith("@example.test"),
  }),
  /** Deletes an unverified address whose last attempt was used. */
  z.strictObject({ step: z.literal("forget"), receipt: z.uuid() }),
  z.strictObject({ step: z.literal("available") }),
  z.strictObject({
    step: z.literal("reserve"),
    receipt: z.uuid(),
    address_key: z.string().regex(/^[a-f0-9]{64}$/),
    requested_at: z.iso.datetime(),
    consent_version: z.iso.date(),
  }),
  z.strictObject({ step: z.literal("cancel"), receipt: z.uuid() }),
  z.strictObject({ step: z.enum(["decline", "expire", "fail"]) }),
]);
export type ReviewPlace = z.infer<typeof ReviewPlaceSchema>;
/** A synthetic provider script supplied only by a Worker test. */
export const SampleHandoffSchema = z.strictObject({
  provider_id: z.uuid().optional(),
  attempt: z.number().int().min(1).max(3),
  checked_at: z.iso.datetime(),
  activated: z.boolean(),
  sender: z.boolean(),
  unsubscribe: z.boolean(),
  complaints: z.boolean(),
  bounces: z.boolean(),
  response: z.enum(["accepted", "temporary", "failed", "unknown"]),
});
export type SampleHandoff = z.infer<typeof SampleHandoffSchema>;
/** Verified fields released to the synthetic sender by the winning claim only. */
export const SampleInvitationSchema = z.object({
  /** Given once, with an acceptance, as the stored copy is deleted. */
  address: z.email().nullable(),
  business: z.string(),
  reply_email: z.email(),
  postal_address: z.string(),
  form: z.url(),
  receipt: Id,
  wording: z.literal(CUSTOMER_WORDING_VERSION),
});
export type SampleInvitation = z.infer<typeof SampleInvitationSchema>;
/** What a customer can say is wrong. A choice, so nobody types personal details here. */
export const CORRECTION_SUBJECTS = ["visit", "declarations", "choice"] as const;
/** Worker-only, scoped to a single supplied invitation and mailbox. */
export const ReviewConsentSchema = z.strictObject({
  invitation: Id,
  business_key: z.string().regex(/^[a-f0-9]{64}$/),
  location_id: Id,
  transaction_id: Id,
  consent_at: z.iso.datetime({ offset: true }),
  // Spelled out, so moving `CUSTOMER_WORDING_VERSION` on cannot drop one a customer agreed to.
  consent_version: z.enum(["2026-12-18", "2026-12-22", "2026-12-26"]),
  zone: z.string(),
  adult: z.literal(true),
  nc_resident: z.literal(true),
  verified_at: z.iso.datetime({ offset: true }),
  withdrawn_at: z.iso.datetime({ offset: true }).nullable(),
  outcome: z.enum([
    "sample_unsent",
    "sample_accepted",
    "sample_unknown",
    "sample_delivered",
    "sample_failed",
    "sample_expired",
    "sample_late",
    "cancel",
    "decline",
    "expire",
    "fail",
  ]),
  expires_at: z.iso.datetime({ offset: true }),
  /** What the customer had corrected. Absent from a record nobody disputed. */
  corrections: z.array(z.enum(CORRECTION_SUBJECTS)).optional(),
});
export type ReviewConsent = z.infer<typeof ReviewConsentSchema>;
const SampleOfferSchema = z.object({
  business: z.string().min(1),
  location_id: Id,
  zone: z.string(),
  transaction_day: z.iso.date(),
});
export type SampleOffer = z.infer<typeof SampleOfferSchema>;
export const ReviewChoiceSchema = z.object({
  form: z.string(),
  expired: z.boolean(),
  sample_offer: SampleOfferSchema.optional(),
});
export const ReviewVerificationSchema = z.discriminatedUnion("step", [
  z.strictObject({
    step: z.literal("request"),
    address: z.email().max(254).toLowerCase().endsWith("@example.test"),
    consent: z.literal("yes"),
    eligible: z.literal("yes"),
    challenge: z.string().max(120).optional(),
    previous: Id.optional(),
  }),
  z.strictObject({ step: z.literal("verify"), code: z.string().regex(/^\d{6}$/), attempt: Id }),
  z.strictObject({ step: z.literal("cancel"), attempt: Id }),
]);
export type ReviewChoice = z.infer<typeof ReviewChoiceSchema>;

/** The one business a customer named, by a link from an email or by its website's host. */
export const PrivacyPlaceSchema = z.union([
  z.strictObject({ receipt: Id }),
  z.strictObject({ website: z.string().min(1).max(253) }),
]);
export type PrivacyPlace = z.infer<typeof PrivacyPlaceSchema>;
/** The wording a customer confirms to lift an opt-out. A new wording takes a new version. */
export const RESUBSCRIBE_VERSION = "2026-12-22";
export const PrivacyChangeSchema = z.discriminatedUnion("step", [
  z.strictObject({ step: z.literal("cancel"), receipt: Id }),
  z.strictObject({ step: z.literal("stop") }),
  z.strictObject({ step: z.literal("resubscribe"), version: z.literal(RESUBSCRIBE_VERSION) }),
  z.strictObject({ step: z.literal("access") }),
  z.strictObject({
    step: z.literal("correction"),
    subject: z.enum(CORRECTION_SUBJECTS),
    /** The one review request it is about. Left out, it is about every one. */
    receipt: Id.optional(),
  }),
  z.strictObject({ step: z.literal("deletion") }),
  z.strictObject({ step: z.literal("appeal"), request: Id }),
]);
export type PrivacyChange = z.infer<typeof PrivacyChangeSchema>;
/** What is still held once a request is answered, each for a purpose of its own. */
export const PRIVACY_KEPT = [
  "address",
  "evidence",
  "repeat",
  "stop",
  "links",
  "marketing",
] as const;
/** Why a request is turned down. A choice, so no answer carries words nobody checked. */
export const PRIVACY_REASONS = ["nothing_held", "accurate"] as const;
/** Where one request stands, as the customer who filed it reads it. */
export const PrivacyAnswerSchema = z.strictObject({
  state: z.enum(["received", "acknowledged", "closed"]),
  ack_due_at: Instant,
  due_at: Instant,
  closed_at: Instant.nullable(),
  outcome: z.enum(["done", "declined"]).nullable(),
  reason: z.enum(PRIVACY_REASONS).nullable(),
  kept: z.array(z.enum(PRIVACY_KEPT)),
  appealed_at: Instant.nullable(),
  /** Null once it cannot be appealed. */
  appeal_until: Instant.nullable(),
  /** The last moment `consents` is shown. Null for any other kind of request. */
  consents_until: Instant.nullable(),
  /** The answer to an access request, once it is released. */
  consents: z
    .array(
      z.strictObject({
        consent_at: Instant,
        verified_at: Instant,
        consent_version: ReviewConsentSchema.shape.consent_version,
        adult: z.boolean(),
        nc_resident: z.boolean(),
        withdrawn_at: Instant.nullable(),
        outcome: ReviewConsentSchema.shape.outcome,
        corrections: z.array(z.enum(CORRECTION_SUBJECTS)),
        expires_at: Instant,
        /** Null where nobody verified runs that location now. */
        location: z.string().nullable(),
        transaction_id: Id,
        sent_at: Instant.nullable(),
      }),
    )
    .nullable(),
});
export type PrivacyAnswer = z.infer<typeof PrivacyAnswerSchema>;
/** Worker only: what one verified mailbox may see of the one business it named. */
export const PrivacyRecordSchema = z.strictObject({
  business: z.string().nullable(),
  stopped: z.boolean(),
  requests: z.array(
    z.strictObject({
      receipt: Id,
      consent_at: z.iso.datetime({ offset: true }).nullable(),
      status: z.enum([...ReviewConsentSchema.shape.outcome.options, "unverified", "ended"]),
      cancellable: z.boolean(),
    }),
  ),
  filed: z.array(
    z.strictObject({
      id: Id,
      kind: z.enum(["access", "correction", "deletion", "resubscribe"]),
      subject: z.enum(CORRECTION_SUBJECTS).nullable(),
      received_at: z.iso.datetime({ offset: true }),
      /** Null for an opt-out the customer lifted, which asks nothing of anyone. */
      answer: PrivacyAnswerSchema.nullable(),
    }),
  ),
});
export type PrivacyRecord = z.infer<typeof PrivacyRecordSchema>;
/** The privacy center's own form. A session follows a verified code and names no mailbox. */
export const PrivacyFormSchema = z.discriminatedUnion("step", [
  z.strictObject({
    step: z.literal("request"),
    address: z.email().max(254).toLowerCase().endsWith("@example.test"),
    website: z.string().max(2048).optional(),
    link: z.string().max(200).optional(),
    challenge: z.string().max(120).optional(),
  }),
  z.strictObject({ step: z.literal("verify"), code: z.string().regex(/^\d{6}$/), attempt: Id }),
  z.strictObject({ step: z.literal("cancel"), session: Id, receipt: Id }),
  z.strictObject({ step: z.literal("stop"), session: Id }),
  z.strictObject({
    step: z.literal("resubscribe"),
    session: Id,
    version: z.literal(RESUBSCRIBE_VERSION),
    confirm: z.literal("yes"),
  }),
  z.strictObject({ step: z.literal("access"), session: Id }),
  z.strictObject({
    step: z.literal("correction"),
    session: Id,
    subject: z.enum(CORRECTION_SUBJECTS),
    receipt: Id.or(z.literal("").transform(() => undefined)).optional(),
  }),
  z.strictObject({ step: z.literal("deletion"), session: Id }),
  z.strictObject({ step: z.literal("appeal"), session: Id, request: Id }),
]);

/** Whose help a privacy request can need: the business, or a company that processes data for us. */
export const PRIVACY_PARTIES = ["merchant", "supabase", "cloudflare", "resend"] as const;
/** One privacy request as the operator works it. It never says whose it is. */
export const PrivacyCaseSchema = z.strictObject({
  id: Id,
  business: z.string().nullable(),
  kind: z.enum(["access", "correction", "deletion"]),
  subject: z.enum(CORRECTION_SUBJECTS).nullable(),
  received_at: Instant,
  ack_due_at: Instant,
  acknowledged_at: Instant.nullable(),
  /** Where the customer said they live when they gave a consent this is about. */
  declared: z.string().nullable(),
  jurisdiction: z.string().nullable(),
  complex: z.boolean(),
  legal_due_on: z.iso.date().nullable(),
  due_at: Instant,
  overdue: z.boolean(),
  looked_at: Instant.nullable(),
  carried_out_at: Instant.nullable(),
  help: z.array(
    z.strictObject({
      party: z.enum(PRIVACY_PARTIES),
      asked_at: Instant,
      confirmed_at: Instant.nullable(),
    }),
  ),
  breach_at: Instant.nullable(),
  breach_assessed_at: Instant.nullable(),
  closed_at: Instant.nullable(),
  outcome: z.enum(["done", "declined"]).nullable(),
  reason: z.enum(PRIVACY_REASONS).nullable(),
  kept: z.array(z.enum(PRIVACY_KEPT)),
  appealed_at: Instant.nullable(),
});
export type PrivacyCase = z.infer<typeof PrivacyCaseSchema>;
export const PrivacyCasesSchema = z.strictObject({ cases: z.array(PrivacyCaseSchema) });

/** A state or country as a code, such as US-NC, or "unknown". Never an address. */
export const JurisdictionSchema = z
  .string()
  .regex(/^(unknown|[A-Z]{2}(-[A-Z0-9]{1,3})?)$/, "Use a code such as US-NC, or unknown.");
export const PrivacyStepSchema = z.union([
  z.strictObject({
    step: z.literal("acknowledge"),
    jurisdiction: JurisdictionSchema,
    legal_due_on: z.iso.date().nullable(),
  }),
  z.strictObject({
    step: z.literal("deadline"),
    complex: z.boolean(),
    legal_due_on: z.iso.date().nullable(),
  }),
  z.strictObject({ step: z.enum(["ask", "confirm"]), party: z.enum(PRIVACY_PARTIES) }),
  z.strictObject({ step: z.enum(["look", "carry_out", "breach"]) }),
  z.strictObject({ step: z.literal("assess"), breach_case: Id }),
  z.strictObject({
    step: z.literal("close"),
    outcome: z.literal("done"),
    reason: z.null(),
  }),
  z.strictObject({
    step: z.literal("close"),
    outcome: z.literal("declined"),
    reason: z.enum(PRIVACY_REASONS),
  }),
]);
export type PrivacyStep = z.infer<typeof PrivacyStepSchema>;
/** How much is held for one mailbox at one business. Counts, so nothing here names anyone. */
export const PrivacyHeldSchema = z.strictObject({
  unsent: Count,
  addresses: Count,
  links: Count,
  consents: Count,
  repeat: z.boolean(),
  opted_out: z.boolean(),
  marketing: z.boolean(),
});
export type PrivacyHeld = z.infer<typeof PrivacyHeldSchema>;
/** Why a step changed nothing. */
export const PRIVACY_REFUSALS = [
  "acknowledged",
  "not_acknowledged",
  "too_late",
  "no_owner",
  "not_asked",
  "not_looked",
  "nothing_to_do",
  "not_carried_out",
  "waiting_on_help",
  "nothing_held",
  "still_held",
  "breach_open",
  "no_breach",
  "closed",
] as const;
export const PrivacySteppedSchema = z.strictObject({
  case: PrivacyCaseSchema,
  held: PrivacyHeldSchema.nullable(),
  refused: z.enum(PRIVACY_REFUSALS).nullable(),
});
export type PrivacyStepped = z.infer<typeof PrivacySteppedSchema>;
/** What is late or urgent, for the scheduled run's log. */
export const PrivacyAttentionSchema = z.strictObject({
  breaches: Count,
  unacknowledged: Count,
  overdue: Count,
});
export type PrivacyAttention = z.infer<typeof PrivacyAttentionSchema>;
/** What an owner is asked to help with. It names a visit's day only where the visit is disputed. */
export const PrivacyHelpSchema = z.strictObject({
  requests: z.array(
    z.strictObject({
      id: Id,
      business: z.string().nullable(),
      kind: PrivacyCaseSchema.shape.kind,
      subject: z.enum(CORRECTION_SUBJECTS).nullable(),
      days: z.array(z.iso.date()),
      asked_at: Instant,
      due_at: Instant,
    }),
  ),
});
export type PrivacyHelp = z.infer<typeof PrivacyHelpSchema>["requests"];

/** Why the operator may suspend review requests. A choice, so no record carries words. */
export const SUSPENSION_REASONS = [
  "consent",
  "manipulation",
  "abuse",
  "volume",
  "exclusions",
  "complaints",
  "opt_outs",
  "incident",
] as const;
/** Why a suspension was lifted. */
export const LIFT_REASONS = ["corrected", "in_error", "resolved"] as const;
/** Why an appeal was turned down. */
export const REJECT_REASONS = ["not_corrected", "unsupported"] as const;
/** An owner's answer to a suspension, and the operator's dated decision on it. */
export const ReviewAppealSchema = z.strictObject({
  statement: z.string(),
  submitted_at: Instant,
  due_at: Instant,
  overdue: z.boolean(),
  decided_at: Instant.nullable(),
  outcome: z.enum(["reinstated", "rejected"]).nullable(),
  reason: z.enum([...LIFT_REASONS, ...REJECT_REASONS]).nullable(),
});
export type ReviewAppeal = z.infer<typeof ReviewAppealSchema>;
/** `recovery` is a restored database's own: the operator lifts it and never chooses it. */
const SuspensionReasonSchema = z.enum([...SUSPENSION_REASONS, "recovery"]);
/** One suspension as the operator reads it. */
export const ReviewSuspensionSchema = z.strictObject({
  id: Id,
  scope: z.enum(["location", "organization", "service"]),
  organization_id: Id.nullable(),
  organization: z.string().nullable(),
  /** Null once the location was removed. */
  location_id: Id.nullable(),
  location: z.string().nullable(),
  reason: SuspensionReasonSchema,
  suspended_at: Instant,
  lifted_at: Instant.nullable(),
  lift_reason: z.enum(LIFT_REASONS).nullable(),
  appeals: z.array(ReviewAppealSchema),
});
export type ReviewSuspension = z.infer<typeof ReviewSuspensionSchema>;
export const ReviewSuspensionsSchema = z.strictObject({
  suspensions: z.array(ReviewSuspensionSchema),
});
export const ReviewSuspensionStepSchema = z.union([
  z.strictObject({
    step: z.literal("suspend"),
    scope: z.literal("location"),
    location_id: Id,
    reason: z.enum(SUSPENSION_REASONS),
  }),
  z.strictObject({
    step: z.literal("suspend"),
    scope: z.literal("organization"),
    organization_id: Id,
    reason: z.enum(SUSPENSION_REASONS),
  }),
  z.strictObject({
    step: z.literal("suspend"),
    scope: z.literal("service"),
    reason: z.literal("incident"),
  }),
  z.strictObject({ step: z.literal("reinstate"), id: Id, reason: z.enum(LIFT_REASONS) }),
  z.strictObject({ step: z.literal("reject"), id: Id, reason: z.enum(REJECT_REASONS) }),
]);
export type ReviewSuspensionStep = z.infer<typeof ReviewSuspensionStepSchema>;
export const ReviewSuspensionSteppedSchema = z.strictObject({
  suspension: ReviewSuspensionSchema,
  /** Why the step changed nothing. */
  refused: z.enum(["suspended", "lifted", "no_appeal", "incident", "final"]).nullable(),
});
export type ReviewSuspensionStepped = z.infer<typeof ReviewSuspensionSteppedSchema>;
/** Failures that suspend review requests for every business (ADR 0043). */
export const CRITICAL_INCIDENTS = [
  "unauthorized",
  "duplicate",
  "misdirected",
  "post_stop",
  "suppression",
  "breach",
] as const;
/** Failures that pause them where they happened. */
export const HIGH_INCIDENTS = [
  "complaints",
  "overdue_deletion",
  "delivery_failures",
  "sensitive_intake",
  "eligibility",
  "rates",
] as const;
const IncidentKindSchema = z.enum([...CRITICAL_INCIDENTS, ...HIGH_INCIDENTS]);
/** What the operator has not been told of yet. It names no business. */
export const ReviewAlertSchema = z.strictObject({
  id: Id,
  kind: IncidentKindSchema,
  severity: z.enum(["critical", "high"]),
  scope: z.enum(["location", "organization", "service"]),
});
export type ReviewAlert = z.infer<typeof ReviewAlertSchema>;
/** One incident and the date of each step taken on it. It names no customer. */
export const ReviewIncidentSchema = z.strictObject({
  ...ReviewAlertSchema.shape,
  /** Null for the whole service, and once the account or location is gone. */
  organization: z.string().nullable(),
  location: z.string().nullable(),
  /** How many requests it is about. A recorded look shows which. */
  references: Count,
  suspension_id: Id.nullable(),
  opened_at: Instant,
  alerted_at: Instant.nullable(),
  contained_at: Instant.nullable(),
  owner_at: Instant.nullable(),
  counsel_at: Instant.nullable(),
  assessed_at: Instant.nullable(),
  notify: z.enum(["required", "not_required"]).nullable(),
  notified_at: Instant.nullable(),
  fixed_at: Instant.nullable(),
  retested_at: Instant.nullable(),
  closed_at: Instant.nullable(),
});
export type ReviewIncident = z.infer<typeof ReviewIncidentSchema>;
/** What deserves a look and stops nothing. */
export const REVIEW_ADVISORIES = [
  "volume",
  "exclusions",
  "rates",
  "uncertain",
  "capacity",
  "renewal",
  "stops",
  "quarter",
] as const;
export const ReviewAdvisorySchema = z.strictObject({
  kind: z.enum(REVIEW_ADVISORIES),
  organization: z.string().nullable(),
  location_id: Id.nullable(),
  location: z.string().nullable(),
});
export type ReviewAdvisory = z.infer<typeof ReviewAdvisorySchema>;
/** Review requests over the last thirty days, in counts, and what is wrong with them. */
export const ReviewMonitorSchema = z.strictObject({
  businesses: z.strictObject({ active: Count, paused: Count, suspended: Count }),
  requests: z.strictObject({
    invitations: Count,
    code_requests: Count,
    verified: Count,
    abandoned: Count,
    retries: Count,
    handed_over: Count,
    delivered: Count,
    unresolved: Count,
    failed: Count,
    expired: Count,
    cancelled: Count,
    excluded: Count,
    duplicates_prevented: Count,
  }),
  rates: z.strictObject({ sent: Count, bounces: Count, complaints: Count }),
  failed_stops: Count,
  overdue_deletions: Count,
  privacy: z.strictObject({
    ...PrivacyAttentionSchema.shape,
    open: Count,
    next_due_at: Instant.nullable(),
  }),
  incidents: z.array(ReviewIncidentSchema),
  advisories: z.array(ReviewAdvisorySchema),
  /** The suspensions that ended access: only an error lifts one. */
  ended: z.array(Id),
  /** The first day of a quarter that ended and nobody has reviewed. */
  quarter: z.iso.date().nullable(),
});
export type ReviewMonitor = z.infer<typeof ReviewMonitorSchema>;
export const ReviewIncidentStepSchema = z.union([
  z.strictObject({
    step: z.literal("report"),
    kind: IncidentKindSchema,
    /** Where it happened. Left out for the whole service, which a critical one always reaches. */
    location_id: Id.optional(),
    /** The request or privacy request it is about, where one is known. */
    reference: Id.optional(),
  }),
  z.strictObject({
    step: z.enum(["look", "owner", "counsel", "notified", "fixed", "retested", "close"]),
    id: Id,
  }),
  z.strictObject({
    step: z.literal("assess"),
    id: Id,
    notify: z.enum(["required", "not_required"]),
  }),
  z.strictObject({ step: z.literal("quarter") }),
]);
export type ReviewIncidentStep = z.infer<typeof ReviewIncidentStepSchema>;
export const ReviewIncidentSteppedSchema = z.strictObject({
  incident: ReviewIncidentSchema.nullable(),
  /** The requests it is about, after a `look` alone. */
  references: z.array(Id).nullable(),
  refused: z
    .enum([
      "no_reference",
      "closed",
      "reviewed",
      "no_counsel",
      "nobody_to_notify",
      "not_contained",
      "not_escalated",
      "not_assessed",
      "not_notified",
      "not_fixed",
      "not_retested",
      "still_wrong",
    ])
    .nullable(),
});
export type ReviewIncidentStepped = z.infer<typeof ReviewIncidentSteppedSchema>;
/** What an owner is told beside a suspension. */
export const ReviewNoticesSchema = z.strictObject({
  paused: z.boolean(),
  /** A repeated breach ended access. */
  ended: z.boolean(),
  watch: z.array(z.enum(["volume", "rates"])),
});
export type ReviewNotices = z.infer<typeof ReviewNoticesSchema>;
/**
 * One suspension as an owner reads it. `business` is one made against another account of the same
 * business: that account's details are not theirs to see, so everything else is null.
 */
export const OwnReviewSuspensionSchema = z.strictObject({
  id: Id.nullable(),
  scope: z.enum(["location", "organization", "service", "business"]),
  location_id: Id.nullable(),
  reason: SuspensionReasonSchema.nullable(),
  suspended_at: Instant.nullable(),
  lifted_at: Instant.nullable(),
  lift_reason: z.enum(LIFT_REASONS).nullable(),
  can_appeal: z.boolean(),
  appeals: z.array(ReviewAppealSchema),
});
export type OwnReviewSuspension = z.infer<typeof OwnReviewSuspensionSchema>;
export const OwnReviewSuspensionsSchema = z.strictObject({
  suspensions: z.array(OwnReviewSuspensionSchema),
});
export const APPEAL_LENGTH = { min: 20, max: 2000 } as const;
export const ReviewAppealInputSchema = z.strictObject({
  statement: z
    .string()
    .trim()
    .min(APPEAL_LENGTH.min, "Say what happened and what you changed, in a sentence or two.")
    .max(APPEAL_LENGTH.max, `Keep this to ${APPEAL_LENGTH.max.toLocaleString("en-US")} characters.`)
    .refine((text) => !/[^@\s]+@[^@\s]+\.[^@\s]+/.test(text), {
      message: "Leave email addresses out. We never need a customer’s details here.",
    })
    // The database refuses a NUL, and could quote the words around it in its log.
    .refine((text) => !/[^\P{Cc}\t\n\r]/u.test(text), {
      message: "Remove the hidden characters. Typing the text again does it.",
    }),
});
export const ReviewAppealedSchema = z.strictObject({
  outcome: z.enum(["received", "open", "lifted", "unusable"]),
});
export type ReviewAppealed = z.infer<typeof ReviewAppealedSchema>["outcome"];

/** Currency of review prerequisites only. Never an authorization to send. */
export const MerchantRenewalSchema = z.object({
  state: z.enum(["unstarted", "review", "restricted", "expired", "agreement", "setup", "current"]),
  reviewed_at: z.string().nullable(),
  accepted_at: z.string().nullable(),
  tested_at: z.string().nullable(),
  due_at: z.string().nullable(),
  notice: z.boolean(),
});
export type MerchantRenewal = z.infer<typeof MerchantRenewalSchema>;

export const TrackedQuerySchema = z.object({
  id: Id,
  location_id: Id,
  kind: QueryKindSchema,
  text: z.string(),
  is_active: z.boolean(),
  /** True for a prompt made inactive because the plan covers fewer, not retired by its owner. */
  set_aside_by_plan: z.boolean(),
  created_at: Timestamp,
});
export type TrackedQuery = z.infer<typeof TrackedQuerySchema>;

/** Bringing a paused location back into use, and which location in use gives up its place. */
export const ActivateLocationSchema = z.object({
  instead_of: Id.nullish(),
});
export type ActivateLocation = z.infer<typeof ActivateLocationSchema>;

export const ScanSchema = z.object({
  id: Id,
  location_id: Id,
  status: ScanStatusSchema,
  trigger: ScanTriggerSchema,
  /** Scored over the window of recent scans this one closed, not from this scan alone. */
  visibility_score: z.number().nullable(),
  error: z.string().nullable(),
  /** True when the scan ran on generated sample data. Set by the worker when it starts. */
  sample_data: z.boolean(),
  /**
   * The tier it asked each surface on, by surface. Empty until it has finished, and for a scan
   * from before tiers.
   */
  tiers: z.partialRecord(SurfaceSchema, TierSchema),
  created_at: Timestamp,
  started_at: Timestamp.nullable(),
  finished_at: Timestamp.nullable(),
});
export type Scan = z.infer<typeof ScanSchema>;

/** What one check found: the business named, left out, or nothing shown at all (ADR 0024). */
export const CHECK_OUTCOMES = ["named", "not_named", "not_shown"] as const;
export const CheckOutcomeSchema = z.enum(CHECK_OUTCOMES);
export type CheckOutcome = z.infer<typeof CheckOutcomeSchema>;

export const ScanResultSchema = z.object({
  id: Id,
  scan_id: Id,
  tracked_query_id: Id,
  surface: SurfaceSchema,
  /**
   * False when Google showed nothing for the search on this surface: no AI Overview, no AI Mode
   * answer, no map or organic results. Such a result is kept and counted nowhere (ADR 0024).
   */
  shown: z.boolean(),
  mentioned: z.boolean(),
  position: z.number().int().positive().nullable(),
  competitors: z.array(z.string()),
  cited_urls: z.array(z.string()),
  answer_excerpt: z.string().nullable(),
  /** The phone numbers a written answer gave for the business, in international form. */
  phones: z.array(z.string()),
  /** The model it was asked with: the deployment's, or a stronger one the organization paid for. */
  tier: TierSchema,
  sampled_at: Timestamp,
});
export type ScanResult = z.infer<typeof ScanResultSchema>;

export const RecommendationSchema = z.object({
  id: Id,
  location_id: Id,
  scan_id: Id.nullable(),
  rule: z.string(),
  title: z.string(),
  detail: z.string(),
  status: RecommendationStatusSchema,
  /** When a member said they did the work, or an action did it. A scan never changes it. */
  acted_at: Timestamp.nullable(),
  /** The action that did the work. A member cannot take back a mark that has one. */
  acted_by_action: Id.nullable(),
  created_at: Timestamp,
});
export type Recommendation = z.infer<typeof RecommendationSchema>;

/**
 * What one scan or one prompt of an audit used on one surface with one model, added up over its
 * calls. Counts as the provider reported them. It holds no price: a count is turned into money
 * only on the server, from rates kept outside this repository.
 */
export const ProviderUsageSchema = z.object({
  /** The surface a check was of. Null for use that was not a check: a draft. */
  surface: SurfaceSchema.nullable(),
  /** The model that answered. */
  model: z.string(),
  /** How many calls the counts below are added up over. */
  calls: z.number().int().positive(),
  /** Input tokens charged at the full rate. */
  input_tokens: z.number().int().nonnegative(),
  /** Input tokens read from the provider's cache, charged at a lower rate. */
  cached_input_tokens: z.number().int().nonnegative(),
  output_tokens: z.number().int().nonnegative(),
  /** Web searches the provider ran and charges for. */
  searches: z.number().int().nonnegative(),
});
export type ProviderUsage = z.infer<typeof ProviderUsageSchema>;

// ---------------------------------------------------------------------------
// The operator's view (docs/adr/0004-the-operator-reads-through-policies.md)
// ---------------------------------------------------------------------------

/** What an account is to the product itself. Most accounts have none. */
export const PLATFORM_ROLES = ["operator", "test"] as const;
export const PlatformRoleSchema = z.enum(PLATFORM_ROLES);
export type PlatformRole = z.infer<typeof PlatformRoleSchema>;

/**
 * The things worth the operator's attention, in the order they are shown: what is broken in the
 * product first, then what a customer is stuck on and may not know.
 */
export const ATTENTION_KINDS = [
  "organization_failing",
  "scan_failed",
  "scan_stuck",
  "scan_missed",
  "site_unloaded",
  "site_blocked",
  "audit_failed",
  // An action carried out more than 36 hours ago whose owners have not been told.
  "action_untold",
  "no_prompts",
  // An organization paying for a stronger model on an assistant the tuning has none for, which
  // is checked on Standard meanwhile.
  "stronger_unavailable",
  // A location with every prompt its plan allows. Having every location allowed is not listed.
] as const;
export type AttentionKind = (typeof ATTENTION_KINDS)[number];

export const AttentionItemSchema = z.object({
  kind: z.enum(ATTENTION_KINDS),
  organization_id: Id.nullable(),
  organization_name: z.string().nullable(),
  location_id: Id.nullable(),
  location_name: z.string().nullable(),
  audit_id: Id.nullable(),
  /** What happened, in a sentence. */
  detail: z.string(),
  /** When it happened, or null for a standing condition such as having no prompts. */
  at: Timestamp.nullable(),
});
export type AttentionItem = z.infer<typeof AttentionItemSchema>;

const ScanCountSchema = z.object({
  total: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
});

export const OperatorOrganizationSchema = z.object({
  id: Id,
  name: z.string(),
  is_test: z.boolean(),
  /** True for an organization the operator is a member of. */
  is_yours: z.boolean(),
  created_at: Timestamp,
  locations: z.number().int().nonnegative(),
  max_locations: z.number().int().nonnegative(),
  /**
   * Its most recent scan of any location in the last week, whatever became of it; with none that
   * recent, the last that succeeded. Null when none ever has.
   */
  last_scan: z.object({ status: ScanStatusSchema, at: Timestamp }).nullable(),
  failed_7d: z.number().int().nonnegative(),
  scan_every_days: z.number().int().positive(),
  surfaces: z.array(SurfaceSchema).nullable(),
  /** The assistants it pays a stronger model on and is checked on. */
  stronger_surfaces: z.array(PlanAssistantSchema),
  /** The plan it is on. Null when its limits were set by hand. */
  plan_key: z.string().nullable(),
  /**
   * How many of its locations in use have every prompt their plan allows. A sign it may want a
   * larger plan; nothing is wrong, so it is not among the things needing attention.
   */
  locations_at_prompt_limit: z.number().int().nonnegative(),
});
export type OperatorOrganization = z.infer<typeof OperatorOrganizationSchema>;

/** What the operator's first screen shows. Test organizations are listed apart and never counted. */
export const OperatorOverviewSchema = z.object({
  totals: z.object({
    organizations: z.number().int().nonnegative(),
    locations: z.number().int().nonnegative(),
    scans_24h: ScanCountSchema,
    scans_7d: ScanCountSchema,
  }),
  attention: z.array(AttentionItemSchema),
  organizations: z.array(OperatorOrganizationSchema),
  test_organizations: z.array(OperatorOrganizationSchema),
  deployment: z.object({
    /** True when every scan in this deployment is generated. */
    sample_data: z.boolean(),
    /** The model each assistant is asked with, by surface. */
    models: z.record(z.string(), z.string()),
    /** The commit that was deployed, when the deploy recorded it. */
    commit: z.string().nullable(),
  }),
});
export type OperatorOverview = z.infer<typeof OperatorOverviewSchema>;

/**
 * How far an account has got, each stage including the ones before it: signed up, made an
 * organization, added a location, had a scan succeed, and had one succeed in the last week.
 */
export const ACCOUNT_STAGES = [
  "signed_up",
  "organization",
  "location",
  "scanned",
  "active",
] as const;
export type AccountStage = (typeof ACCOUNT_STAGES)[number];

export const OperatorAccountSchema = z.object({
  user_id: Id,
  email: z.string().nullable(),
  created_at: Timestamp,
  last_sign_in_at: Timestamp.nullable(),
  platform_role: PlatformRoleSchema.nullable(),
  /** The organization the account belongs to, when it has made or joined one. */
  organization_id: Id.nullable(),
  organization_name: z.string().nullable(),
  stage: z.enum(ACCOUNT_STAGES),
});
export type OperatorAccount = z.infer<typeof OperatorAccountSchema>;

/** Who has signed up and how far they got. Test accounts are listed and not counted. */
export const OperatorAccountsSchema = z.object({
  funnel: z.array(
    z.object({ stage: z.enum(ACCOUNT_STAGES), count: z.number().int().nonnegative() }),
  ),
  accounts: z.array(OperatorAccountSchema),
});
export type OperatorAccounts = z.infer<typeof OperatorAccountsSchema>;

/** A shareable audit as the operator lists it. The link is the permission to read it. */
export const OperatorAuditSchema = z.object({
  id: Id,
  business_name: z.string(),
  city: z.string(),
  region: z.string().nullable(),
  status: z.enum(["queued", "ready", "failed"]),
  error: z.string().nullable(),
  created_at: Timestamp,
  expires_at: Timestamp,
  revoked_at: Timestamp.nullable(),
  /** Where the audit is read. Null once it is revoked or expired, when the link leads nowhere. */
  link: z.string().nullable(),
});
export type OperatorAudit = z.infer<typeof OperatorAuditSchema>;

/**
 * What was used at the providers in one calendar month (UTC), by one organization or by audits,
 * on one model. Counts only: `usageCost` turns them into money.
 */
export const UsageByMonthSchema = ProviderUsageSchema.omit({ surface: true, calls: true }).extend({
  /** "2026-10". */
  month: z.string().regex(/^\d{4}-\d{2}$/),
  /** Null for an audit, and for an organization that has since been deleted. */
  organization_id: Id.nullable(),
  is_audit: z.boolean(),
  calls: z.number().int().nonnegative(),
});
export type UsageByMonth = z.infer<typeof UsageByMonthSchema>;

/** US dollars. Worked out on the server; the rates never leave it. */
const Dollars = z.number().nonnegative();

export const OperatorSpendMonthSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  /** Everything below, added up. Usage on a model with no known rate is not in it. */
  total: Dollars,
  /** Most spent first. An organization that used nothing is left out. */
  organizations: z.array(
    z.object({ organization_id: Id, name: z.string(), is_yours: z.boolean(), cost: Dollars }),
  ),
  /** Shareable audits, which belong to no organization. */
  audits: Dollars,
  /** Organizations deleted since. What their scans cost was still spent. */
  deleted: Dollars,
  /** Models that answered but have no rate, so their cost is unknown and missing from the total. */
  unpriced: z.array(z.object({ model: z.string(), calls: z.number().int().positive() })),
});
export type OperatorSpendMonth = z.infer<typeof OperatorSpendMonthSchema>;

/** Spend by calendar month in UTC, this month first. */
export const OperatorSpendSchema = z.object({ months: z.array(OperatorSpendMonthSchema) });
export type OperatorSpend = z.infer<typeof OperatorSpendSchema>;

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

/** Optional free text: trimmed, and blank collapses to null so the database never stores "". */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null));

/** Required text that has to say something: a name is not a row of digits or punctuation. */
const named = (max: number, missing: string, empty: string) =>
  z
    .string()
    .trim()
    .min(1, missing)
    .max(max, `Use at most ${max} characters`)
    .refine((value) => /\p{L}/u.test(value), empty);

export const OrganizationInputSchema = z.object({
  name: named(120, "Name is required", "Enter the organization's name"),
});
export type OrganizationInput = z.output<typeof OrganizationInputSchema>;

/** The dated wording bundled with this client. Never accept a version we cannot show. */
export const TERMS_VERSION = "2026-12-17";
export const AcceptTermsSchema = z.strictObject({ version: z.iso.date() });
export const OwnerTermsSchema = z.object({
  current_version: z.iso.date(),
  history: z.array(z.object({ actor_id: Id, version: z.iso.date(), accepted_at: z.string() })),
});
export type OwnerTerms = z.infer<typeof OwnerTermsSchema>;

/** An owner's ask to close the account: the organization's name, typed out to say they mean it. */
export const CloseAccountInputSchema = z.object({
  name: z.string().max(200),
});
export type CloseAccountInput = z.output<typeof CloseAccountInputSchema>;

/**
 * The limits the operator may set on an organization. Which surfaces it is checked on is not
 * among them. Lowering a limit removes nothing: it only stops more being added.
 */
const limit = (least: number, most: number) =>
  z
    .number({ error: "Enter a whole number" })
    .int("Enter a whole number")
    .min(least, `Enter ${least} or more`)
    .max(most, `Enter ${most.toLocaleString("en-US")} or fewer`);

/**
 * Allowances as the operator sets them: only kinds that exist, each with a value its kind takes.
 * The first thing wrong is the message, since the fields share one place to show it.
 */
const allowancesInput = z
  .record(z.string(), z.union([z.literal(true), z.number()]))
  .superRefine((allowances, ctx) => {
    const [message] = Object.values(allowanceErrors(allowances));
    if (message) ctx.addIssue({ code: "custom", message });
  });

export const OrganizationLimitsSchema = z.object({
  max_locations: limit(0, 1000),
  max_queries_per_location: limit(0, 200),
  max_manual_scans_per_month: limit(0, 100_000),
  /** 1 is daily. */
  scan_every_days: limit(1, 30),
  allowances: allowancesInput,
});
export type OrganizationLimits = z.infer<typeof OrganizationLimitsSchema>;

/**
 * What the operator may change on a plan. A change to a limit reaches every organization on the
 * plan at once. Prices and the locations a plan includes are changed elsewhere.
 */
export const PlanSettingsSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(40, "Use 40 characters or fewer"),
  on_sale: z.boolean(),
  max_queries_per_location: limit(0, 200),
  /** How many assistants its scans ask. */
  assistants: limit(1, 2),
  /** 1 is daily. */
  scan_every_days: limit(1, 30),
  max_manual_scans_per_month: limit(0, 100_000),
  emails_report: z.boolean(),
  allowances: allowancesInput,
});
export type PlanSettings = z.infer<typeof PlanSettingsSchema>;

/** A price in US cents a month: at least a dollar, and not so much that it is surely a slip. */
const monthlyPrice = z
  .number({ error: "Enter a price" })
  .int("Enter a price in dollars and cents")
  .min(100, "Enter $1 or more")
  .max(1_000_000, "Enter $10,000 or less");

/**
 * What a plan is sold at from now: to new subscribers at once. Current subscribers keep the
 * price they pay until a change is announced to them.
 */
export const PlanPricesInputSchema = z.object({
  /** A month, in US cents, for the locations the plan includes. */
  price_cents: monthlyPrice,
  /** A month, in US cents, for each location beyond those. Null sells no more than it includes. */
  extra_location_price_cents: monthlyPrice.nullable(),
  /**
   * A month, in US cents, for each location paid for, on each assistant on Stronger. Null sells
   * no stronger model. Left out, as a form from before stronger models leaves it, it stays what it
   * is.
   */
  stronger_price_cents: monthlyPrice.nullable().optional(),
});
export type PlanPricesInput = z.infer<typeof PlanPricesInputSchema>;

/**
 * An announcement that a plan's current subscribers move to its present prices: each at their
 * first renewal on or after `effective_at`.
 */
export const PriceChangeSchema = z.object({
  id: Id,
  plan_key: z.string(),
  /** The provider's name for the plan's price they are moved to, which names the version. */
  stripe_price_id: z.string(),
  effective_at: Timestamp,
  announced_at: Timestamp,
  reminded_at: Timestamp.nullable(),
  called_off_at: Timestamp.nullable(),
  completed_at: Timestamp.nullable(),
});
export type PriceChange = z.infer<typeof PriceChangeSchema>;

/** The day an announced price change takes effect, as the operator picks it. */
export const PriceChangeInputSchema = z.object({
  effective_on: z.iso.date("Choose a day"),
});
export type PriceChangeInput = z.infer<typeof PriceChangeInputSchema>;

/** What a price change does for one organization, one step at a time. */
export const PRICE_CHANGE_STEPS = ["announce", "remind", "call_off", "move"] as const;
export type PriceChangeStep = (typeof PRICE_CHANGE_STEPS)[number];

/** A message asking the worker to take one step of a price change for one organization. */
export const PriceChangeMessageSchema = z.object({
  price_change_id: Id,
  organization_id: Id,
  step: z.enum(PRICE_CHANGE_STEPS),
});
export type PriceChangeMessage = z.infer<typeof PriceChangeMessageSchema>;

/**
 * Allowances that go down, by kind, each with what it was and what it becomes. A kind taken away
 * becomes false.
 */
export const LoweredAllowancesSchema = z.record(
  z.string(),
  z.object({
    from: AllowanceSchema,
    to: z.union([z.literal(false), z.number().int().positive()]),
  }),
);
export type LoweredAllowances = z.infer<typeof LoweredAllowancesSchema>;

/** The limits of a plan that can go down, each with what it was and what it becomes. */
export const LoweredLimitsSchema = z
  .object({
    max_queries_per_location: z.object({ from: z.number().int(), to: z.number().int() }),
    assistants: z.object({ from: z.number().int(), to: z.number().int() }),
    scan_every_days: z.object({ from: z.number().int(), to: z.number().int() }),
    max_manual_scans_per_month: z.object({ from: z.number().int(), to: z.number().int() }),
    emails_report: z.object({ from: z.boolean(), to: z.boolean() }),
    allowances: LoweredAllowancesSchema,
  })
  .partial();
export type LoweredLimits = z.infer<typeof LoweredLimitsSchema>;

/**
 * A reduction in what a plan allows, announced for a day: made for everyone on the plan on
 * `effective_at`. The free plan's are made at once and arrive already completed.
 */
export const LimitChangeSchema = z.object({
  id: Id,
  plan_key: z.string(),
  lowered: LoweredLimitsSchema,
  effective_at: Timestamp,
  announced_at: Timestamp,
  reminded_at: Timestamp.nullable(),
  called_off_at: Timestamp.nullable(),
  completed_at: Timestamp.nullable(),
});
export type LimitChange = z.infer<typeof LimitChangeSchema>;

/** What telling an organization of a reduction comes to, one step at a time. */
export const LIMIT_CHANGE_STEPS = ["announce", "remind", "call_off"] as const;
export type LimitChangeStep = (typeof LIMIT_CHANGE_STEPS)[number];

/** A message asking the worker to tell one organization one thing about a reduction. */
export const LimitChangeMessageSchema = z.object({
  limit_change_id: Id,
  organization_id: Id,
  step: z.enum(LIMIT_CHANGE_STEPS),
});
export type LimitChangeMessage = z.infer<typeof LimitChangeMessageSchema>;

/**
 * A message asking the worker to take off an organization's subscription what its plan no longer
 * sells: the stronger lines, on the day a reduction took stronger models off the plan.
 */
export const SubscriptionFitMessageSchema = z.object({ fit_subscription: Id });
export type SubscriptionFitMessage = z.infer<typeof SubscriptionFitMessageSchema>;

/**
 * What the operator sends to change a plan. `reduce_on` is the day any reductions take effect,
 * needed when subscribers pay for the plan: whatever goes down waits for it, and the rest is
 * saved at once.
 */
export const PlanChangeInputSchema = PlanSettingsSchema.extend({
  reduce_on: z.iso.date("Choose a day").optional(),
});
export type PlanChangeInput = z.infer<typeof PlanChangeInputSchema>;

/** A plan as the operator sees it: what is on sale, and who is on it. Test organizations are left out. */
export const OperatorPlanSchema = PlanSchema.extend({
  /** How many organizations are on it. */
  organizations: z.number().int().nonnegative(),
  /** How many of those have a subscription in force. */
  subscribers: z.number().int().nonnegative(),
  /** What those subscribers pay a month between them, in US cents and before tax. */
  monthly_cents: z.number().int().nonnegative(),
  /**
   * True when the plan has a price at the payment provider, so it can be bought. A paid plan
   * without one is listed and cannot be subscribed to until its prices are saved.
   */
  at_provider: z.boolean(),
  /** The change announced to its current subscribers and not yet finished or called off. */
  price_change: PriceChangeSchema.extend({
    /** How many organizations' owners have been sent the announcement. */
    told: z.number().int().nonnegative(),
    /** How many subscriptions have been moved to the new prices. */
    moved: z.number().int().nonnegative(),
  }).nullable(),
  /** The reduction announced to everyone on it and not yet made or called off. */
  limit_change: LimitChangeSchema.extend({
    /** How many organizations' owners have been sent the announcement. */
    told: z.number().int().nonnegative(),
    /** The organizations on the plan whose owners have not been, by name. */
    not_told: z.array(z.string()),
  }).nullable(),
});
export type OperatorPlan = z.infer<typeof OperatorPlanSchema>;

/** Who a change to a plan's limits would reach, shown to the operator before a limit is lowered. */
export const PlanImpactSchema = z.object({
  /** How many organizations are on the plan. */
  organizations: z.number().int().nonnegative(),
  /** How many of them have a location with more active prompts than the plan would allow. */
  prompts_set_aside: z.number().int().nonnegative(),
});
export type PlanImpact = z.infer<typeof PlanImpactSchema>;

/** Whether the fields a cross-field check reads came through their own checks. */
const sound =
  (...fields: string[]) =>
  (payload: { issues: readonly { path?: readonly PropertyKey[] }[] }) =>
    payload.issues.every((issue) => !fields.includes(String(issue.path?.[0])));

/** A web address as typed, given its scheme. Blank is none. */
const Website = optionalText(200).transform((typed, context) => {
  if (typed === null) return null;
  const website = normalizeWebsite(typed);
  if (website === null) {
    context.addIssue({ code: "custom", message: "Enter a web address, like joespizza.com" });
    return z.NEVER;
  }
  return website;
});

/** A time zone's IANA name as typed or chosen. Blank is none; left out, what is on file stays. */
const TimeZone = z
  .string()
  .trim()
  .nullable()
  .transform((typed, context) => {
    if (!typed) return null;
    const zone = normalizeTimeZone(typed);
    if (zone === null) {
      context.addIssue({
        code: "custom",
        message: "Choose a time zone from the list, like America/Chicago",
      });
      return z.NEVER;
    }
    return zone;
  })
  .optional();

const CountryCode = z
  .string()
  .trim()
  .toUpperCase()
  .refine(isCountry, "Use a two-letter country code, like US")
  .default("US");

/** How much an owner may say about what the business does: a few sentences. */
export const WHAT_WE_DO_MAX = 600;

export const LocationInputSchema = z
  .object({
    name: named(120, "Name is required", "Enter the business's name"),
    website: Website,
    phone: optionalText(40),
    address_line: optionalText(200),
    city: named(80, "City is required", "Enter the city's name"),
    region: optionalText(80),
    postal_code: optionalText(20),
    country_code: CountryCode,
    google_place_id: optionalText(200).refine(
      (value) => value === null || /^[A-Za-z0-9_-]{20,}$/.test(value),
      "Paste the place ID as Google gives it: letters, digits, - and _",
    ),
    primary_category: optionalText(120),
    /**
     * Blank is none, as for the other details. Left out is different here: what is on file stays.
     * A page opened before this field existed sends the whole form without it, and so do the forms
     * that add a location, and none of them should wipe what an owner wrote.
     */
    what_we_do: z
      .string()
      .trim()
      .max(WHAT_WE_DO_MAX, `Use at most ${WHAT_WE_DO_MAX} characters`)
      .nullable()
      .transform((value) => value || null)
      .optional(),
    /** As `what_we_do`: blank is none, and left out, what is on file stays. */
    time_zone: TimeZone,
  })
  // The phone number and the postal code are read in the location's own country. These run even
  // when another field is wrong, so a form can show every problem at once.
  .refine(({ phone, country_code }) => !phone || normalizePhone(phone, country_code) !== null, {
    path: ["phone"],
    message: "Enter a full phone number, with the area code",
    when: sound("phone", "country_code"),
  })
  .refine(
    ({ postal_code, country_code }) =>
      !postal_code || "code" in normalizePostalCode(postal_code, country_code),
    {
      path: ["postal_code"],
      error: (issue) => {
        const { postal_code, country_code } = issue.input as Record<string, string>;
        const result = normalizePostalCode(postal_code ?? "", country_code ?? "");
        return "error" in result ? result.error : "Enter a postal code";
      },
      when: sound("postal_code", "country_code"),
    },
  )
  // Once everything is sound, both are put in the form they are stored in.
  .transform((location) => {
    const postal = location.postal_code
      ? normalizePostalCode(location.postal_code, location.country_code)
      : null;
    return {
      ...location,
      phone: location.phone ? normalizePhone(location.phone, location.country_code) : null,
      postal_code: postal && "code" in postal ? postal.code : null,
    };
  });
export type LocationInput = z.output<typeof LocationInputSchema>;
export type LocationFormValues = z.input<typeof LocationInputSchema>;

export const TrackedQueryInputSchema = z.object({
  kind: QueryKindSchema,
  text: z
    .string()
    .trim()
    .min(1, "Enter a prompt or keyword")
    .max(300, "Use at most 300 characters")
    .refine((value) => (value.match(/\p{L}/gu)?.length ?? 0) >= 3, "Use at least three letters"),
});
export type TrackedQueryInput = z.output<typeof TrackedQueryInputSchema>;

/** An owner's choice of assistants. How many it must name is the plan's to say. */
export const AssistantChoiceSchema = z.object({
  surfaces: z.array(z.enum(PLAN_ASSISTANTS)).min(1, "Choose an assistant"),
});
export type AssistantChoice = z.infer<typeof AssistantChoiceSchema>;

/** The plan an owner is subscribing to, and how many locations they are paying for. */
export const CheckoutInputSchema = z.object({
  plan_key: z.string().min(1).max(31),
  /** Left out, it is what the plan includes. More than that is paid for one at a time. */
  locations: limit(1, 1000).optional(),
  /**
   * The assistants to have checked on a stronger model. Left out, a change keeps the ones paid
   * for now, where the plan sells them; a checkout starts with none.
   */
  stronger: z.array(PlanAssistantSchema).max(PLAN_ASSISTANTS.length).optional(),
});
export type CheckoutInput = z.infer<typeof CheckoutInputSchema>;

/** Only the initial purchase needs a checkout confirmation. Plan changes have a separate preview. */
export const StartCheckoutSchema = CheckoutInputSchema.extend({
  confirmation: z
    .strictObject({
      terms_version: z.iso.date(),
      monthly_cents: z.number().int().positive(),
    })
    .optional(),
});
export type StartCheckout = z.infer<typeof StartCheckoutSchema>;

/**
 * What Account settings shows beyond the organization itself: how much of the month's allowance
 * is used, and, for the organization's owner alone, where it stands with the payment provider.
 */
export const OrganizationAccountSchema = z.object({
  /** Scans started by hand this calendar month (UTC) that count against the plan. */
  manual_scans_used: z.number().int().nonnegative(),
  /** What it has used of its counted allowances this calendar month. None used is absent. */
  allowance_use: AllowanceUseSchema,
  /**
   * A reduction announced for the organization's plan and not made yet: what goes down, and the
   * day. Anyone in the organization is shown it.
   */
  limit_change: z.object({ lowered: LoweredLimitsSchema, at: Timestamp }).nullable(),
  /** Null for everyone but the organization's owner, who alone manages billing. */
  billing: z
    .object({
      /** False where this deployment has no payment provider set up: nobody can subscribe. */
      available: z.boolean(),
      /** True while it has a subscription, whether paid up or being retried. */
      subscribed: z.boolean(),
      /** The provider's own word for the subscription: active, past_due, canceled and so on. */
      status: z.string().nullable(),
      /** True once it has been through checkout, so the provider has account pages to open. */
      has_customer: z.boolean(),
      /** How many locations the subscription pays for. Null when there is none, or not known. */
      locations: z.number().int().positive().nullable(),
      /** When the period paid for ends and the next begins. Null when there is none. */
      renews_at: Timestamp.nullable(),
      /** Scheduled end at the provider. No next renewal when the paid period ends here. */
      cancels_at: Timestamp.optional(),
      /**
       * The prices the subscription is billed at, in US cents a month before tax, which may be
       * older than what the plan is sold at now. Null when there is none, or not known.
       */
      paying: z
        .object({
          price_cents: z.number().int().nonnegative(),
          extra_location_price_cents: z.number().int().positive().nullable(),
          /**
           * For each location paid for, on each assistant on Stronger. Null where the prices paid
           * sell no stronger model.
           */
          stronger_price_cents: z.number().int().positive().nullable(),
          monthly_cents: z.number().int().nonnegative(),
        })
        .nullable(),
      /**
       * The assistants Stronger can be had on now: it is on the plan and priced at what the
       * subscription pays, the deployment has a stronger model for the assistant, and nothing is
       * owed. One already paid for is listed too, so it can be put back on Standard. It is paid
       * for only on an assistant the organization is checked on.
       */
      stronger_offered: z.array(PlanAssistantSchema),
      /**
       * A price change announced for the plan that this subscription has not been moved to yet:
       * what it will come to a month, in US cents before tax, from its first renewal on or
       * after `at`.
       */
      price_change: z
        .object({ monthly_cents: z.number().int().nonnegative(), at: Timestamp })
        .nullable(),
      /** A smaller plan or fewer locations chosen, waiting for the period paid for to end. */
      pending: z
        .object({
          plan_key: z.string(),
          locations: z.number().int().positive(),
          /** The assistants it will pay for a stronger model on. */
          stronger: z.array(PlanAssistantSchema),
          /** What it will cost a month, in US cents, before tax. */
          monthly_cents: z.number().int().nonnegative(),
          at: Timestamp,
        })
        .nullable(),
    })
    .nullable(),
});
export type OrganizationAccount = z.infer<typeof OrganizationAccountSchema>;

/**
 * A change to a subscription, as the owner is shown it before confirming and as it was made.
 * Paying more a month is an upgrade and happens at once; paying less is a downgrade and waits
 * for the period already paid for to end.
 */
export const SubscriptionChangeSchema = z.object({
  kind: z.enum(["upgrade", "downgrade"]),
  plan_key: z.string(),
  locations: z.number().int().positive(),
  /** The assistants it pays for a stronger model on. */
  stronger: z.array(PlanAssistantSchema),
  /** The new price a month, in US cents, before tax. */
  monthly_cents: z.number().int().nonnegative(),
  /** An upgrade: what is charged now for the rest of the period, with tax. Otherwise null. */
  due_now_cents: z.number().int().nullable(),
  /** A downgrade: when it takes effect. Otherwise null. */
  effective_at: Timestamp.nullable(),
});
export type SubscriptionChange = z.infer<typeof SubscriptionChangeSchema>;

/** Where to send the owner next: the payment provider's checkout, or its account pages. */
export const BillingRedirectSchema = z.object({ url: z.url() });
export type BillingRedirect = z.infer<typeof BillingRedirectSchema>;

export const AUDIT_MAX_PROMPTS = 5;
export const AUDIT_MAX_SAMPLES = 5;

/**
 * A shareable audit to make: a business that has not signed up, and what to ask about it. Every
 * prompt is asked `samples` times on every assistant, so each one costs real money.
 */
export const AuditInputSchema = z.object({
  business_name: named(120, "Name is required", "Enter the business's name"),
  website: Website,
  city: named(80, "City is required", "Enter the city's name"),
  region: optionalText(80),
  country_code: CountryCode,
  prompts: z
    .array(
      z
        .string()
        .trim()
        .min(1, "Enter a prompt")
        .max(200, "Use at most 200 characters")
        .refine(
          (value) => (value.match(/\p{L}/gu)?.length ?? 0) >= 3,
          "Use at least three letters",
        ),
    )
    .min(1, "Give at least one prompt")
    .max(AUDIT_MAX_PROMPTS, `Give at most ${AUDIT_MAX_PROMPTS} prompts`)
    .refine(
      (prompts) => new Set(prompts.map((prompt) => prompt.toLowerCase())).size === prompts.length,
      "Two prompts are the same",
    ),
  samples: z
    .number({ error: "Enter a whole number" })
    .int("Enter a whole number")
    .min(1, "Enter 1 or more")
    .max(AUDIT_MAX_SAMPLES, `Enter ${AUDIT_MAX_SAMPLES} or fewer`)
    .default(AUDIT_MAX_SAMPLES),
});
export type AuditInput = z.output<typeof AuditInputSchema>;
export type AuditFormValues = z.input<typeof AuditInputSchema>;

/** Retires a prompt (false) or restores it (true). A retired prompt keeps its results. */
export const TrackedQueryUpdateSchema = z.object({
  is_active: z.boolean(),
});
export type TrackedQueryUpdate = z.output<typeof TrackedQueryUpdateSchema>;

/** One or both: the status, and whether the member has done the work. */
export const RecommendationUpdateSchema = z
  .object({
    status: RecommendationStatusSchema.optional(),
    acted: z.boolean().optional(),
  })
  .refine((update) => update.status !== undefined || update.acted !== undefined, {
    message: "Give a status, or say whether the work was done.",
  });
export type RecommendationUpdate = z.output<typeof RecommendationUpdateSchema>;

// ---------------------------------------------------------------------------
// API responses
// ---------------------------------------------------------------------------

/**
 * The kinds of outside account that can be connected. `sample` stands in for a real one where
 * the data is generated. `wordpress` is a business's own WordPress site (`wordpress.ts`).
 * `hosted_pages` is an answer subdomain of the business's own domain, which the product serves
 * pages on (`hosted-pages.ts`); it has no sign-in. `cloudflare` is a token that reads the
 * request counts of the zones a business's site is served through (`fetches.ts`).
 * `review_requests` is a location's review requests and its receipt address, which has no
 * sign-in either (`review-requests.ts`). See `docs/adr/0013-a-sign-in-is-sealed-by-the-worker.md`.
 */
export const CONNECTION_KINDS = [
  "sample",
  "wordpress",
  "hosted_pages",
  "cloudflare",
  "google_analytics",
  "review_requests",
] as const;
export const ConnectionKindSchema = z.enum(CONNECTION_KINDS);
export type ConnectionKind = z.infer<typeof ConnectionKindSchema>;

export const CONNECTION_KIND_LABELS: Record<ConnectionKind, string> = {
  sample: "Sample account",
  wordpress: "WordPress site",
  hosted_pages: "Answer subdomain",
  cloudflare: "Cloudflare account",
  google_analytics: "Google Analytics account",
  review_requests: "Review requests",
};

/**
 * The allowance an organization needs to have a kind of connection, or null for a kind that
 * needs none. The database holds the same in `connection_kind_allowances`.
 */
export const CONNECTION_KIND_ALLOWANCES: Record<ConnectionKind, string | null> = {
  sample: null,
  wordpress: "wordpress",
  hosted_pages: "hosted_pages",
  cloudflare: "fetches",
  google_analytics: "visits",
  review_requests: "review_requests",
};

/**
 * Why a connection is broken: the outside service refused the sign-in, which waits for its
 * owner, or reading from it failed three days in a row, which is still tried once a day.
 */
export const BROKEN_REASONS = ["refused", "failing"] as const;
export type BrokenReason = (typeof BROKEN_REASONS)[number];

/**
 * Where a connection stands. `broken` cannot be read from. `paused` is one the organization's
 * plan no longer includes: nothing is read or done, and its sign-in is kept for thirty days.
 * `removing` is asked to be removed and waiting for the worker to withdraw access and delete the
 * sign-in; `removed` is done, and kept as a record.
 */
export const CONNECTION_STATUSES = ["working", "broken", "paused", "removing", "removed"] as const;
export const ConnectionStatusSchema = z.enum(CONNECTION_STATUSES);
export type ConnectionStatus = z.infer<typeof ConnectionStatusSchema>;

/** One thing a connection's sign-in reaches: a profile, a site, a property. */
export const ConnectionChoiceSchema = z.object({
  /** What the outside service calls it. */
  id: z.string().min(1),
  label: z.string(),
});
export type ConnectionChoice = z.infer<typeof ConnectionChoiceSchema>;

/** Which of a connection's choices is a location's. */
export const ConnectionMatchSchema = z.object({
  location_id: Id,
  external_id: z.string(),
  /** What the choice was called when it was chosen, or at the last sync since. */
  external_label: z.string(),
  matched_at: Timestamp,
});
export type ConnectionMatch = z.infer<typeof ConnectionMatchSchema>;

/**
 * An organization's standing sign-in to an outside account, as its members see it. The sign-in
 * itself is never part of this: only the worker reads it.
 */
export const ConnectionSchema = z.object({
  id: Id,
  organization_id: Id,
  kind: ConnectionKindSchema,
  /** What its owner knows the account by at the outside service. */
  label: z.string(),
  status: ConnectionStatusSchema,
  /** Who connected it, as the address they had then. */
  connected_by_email: z.string().nullable(),
  connected_at: Timestamp,
  /** Who asked for it to be removed. */
  removed_by_email: z.string().nullable(),
  removal_requested_at: Timestamp.nullable(),
  /** When the worker had withdrawn access and deleted the sign-in. */
  removed_at: Timestamp.nullable(),
  /** Why it is broken, while it is. */
  broken_reason: z.enum(BROKEN_REASONS).nullable(),
  broken_at: Timestamp.nullable(),
  /** When its plan stopped including it. Thirty days on, its sign-in is removed. */
  paused_at: Timestamp.nullable(),
  /**
   * Why it was removed: someone asked, its plan had stopped including it, or, for an answer
   * subdomain, it never started working, or its location was removed.
   */
  removal_reason: z.enum(["asked", "plan", "unclaimed", "location", "closing"]).nullable(),
  /** When the worker last read from it. Null until the first sync, moments after connecting. */
  last_synced_at: Timestamp.nullable(),
  /** What the sign-in reaches, as the last sync found it. */
  choices: z.array(ConnectionChoiceSchema),
  /** Which of those is each location's. A location with none is not matched. */
  matches: z.array(ConnectionMatchSchema),
});
export type Connection = z.infer<typeof ConnectionSchema>;

/** What is sent to say which of a connection's choices is a location's. */
export const ConnectionMatchInputSchema = z.object({
  external_id: z.string().trim().min(1, "Choose one").max(300),
});
export type ConnectionMatchInput = z.infer<typeof ConnectionMatchInputSchema>;

/** An account a location is matched to, as the location's own page shows it. */
export const LocationConnectionSchema = z.object({
  connection_id: Id,
  kind: ConnectionKindSchema,
  /** The account. */
  label: z.string(),
  /** Which of the things it reaches is this location's. */
  external_label: z.string(),
});
export type LocationConnection = z.infer<typeof LocationConnectionSchema>;

/** What the Connections page shows for an organization. */
export const OrganizationConnectionsSchema = z.object({
  /**
   * The kinds that can be connected here now. Empty where this deployment holds no key to seal
   * a sign-in with.
   */
  available: z.array(ConnectionKindSchema),
  /** True for the organization's owner or an admin, who alone may connect and remove. */
  can_manage: z.boolean(),
  /** Every connection it has or had, newest first. */
  connections: z.array(ConnectionSchema),
});
export type OrganizationConnections = z.infer<typeof OrganizationConnectionsSchema>;

/**
 * A Cloudflare API token as Cloudflare shows it once, when it is made: letters, digits, `-` and
 * `_`, forty of them as Cloudflare makes them now.
 */
export const CloudflareTokenSchema = z
  .string()
  .trim()
  .regex(
    /^[A-Za-z0-9_-]{30,200}$/,
    "That is not a Cloudflare API token. Copy the whole token Cloudflare showed you.",
  );

/**
 * What is sent to connect an account. A Cloudflare account is connected with a token its owner
 * made; the rest with nothing, or not from here at all: a Google Analytics account only through
 * Google's sign-in (`GoogleReturnSchema`).
 */
export const ConnectionInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("cloudflare"), token: CloudflareTokenSchema }),
  z.object({
    kind: ConnectionKindSchema.exclude(["cloudflare", "google_analytics", "review_requests"]),
  }),
]);
export type ConnectionInput = z.infer<typeof ConnectionInputSchema>;

/** Where an owner is sent to sign in with Google. */
export const GoogleStartSchema = z.object({ url: z.string() });
export type GoogleStart = z.infer<typeof GoogleStartSchema>;

/**
 * What Google handed back to the app once its owner agreed: the code to swap for the sign-in, and
 * the `state` the start of the sign-in made. Sent once, to be sealed, and never returned.
 */
export const GoogleReturnSchema = z.object({
  code: z.string().trim().min(1).max(2000),
  state: z.string().trim().min(1).max(2000),
});
export type GoogleReturn = z.infer<typeof GoogleReturnSchema>;

/**
 * What checking a location's website for WordPress found (`wordpress.ts`): `ready` to send its
 * owner to approve, `not_wordpress`, `passwords_off` (WordPress, with application passwords
 * switched off), `unreachable`, or `no_website` on file.
 */
export const WORDPRESS_CHECKS = [
  "ready",
  "not_wordpress",
  "passwords_off",
  "unreachable",
  "no_website",
] as const;
export const WordPressCheckSchema = z.object({
  verdict: z.enum(WORDPRESS_CHECKS),
  /** Where the site asks its owner to approve the connection. Only when `ready`. */
  authorize_url: z.string().nullable(),
  /** What the site calls itself, when it said. */
  site_name: z.string().nullable(),
});
export type WordPressCheck = z.infer<typeof WordPressCheckSchema>;

/**
 * What WordPress hands back once its owner approves: the site, their user name and the
 * application password it made. Sent once, to be sealed, and never returned.
 */
export const WordPressApprovedSchema = z.object({
  site_url: z.string().trim().min(1).max(500),
  user_login: z.string().trim().min(1).max(200),
  password: z.string().trim().min(1).max(200),
});
export type WordPressApproved = z.infer<typeof WordPressApprovedSchema>;

/**
 * What the worker last found an answer subdomain's name pointing at: nothing, the connection's own
 * target, a Cloudflare proxy that hides where it points, or something else.
 */
export const ANSWER_RECORDS = ["missing", "ours", "proxied", "elsewhere"] as const;
export type AnswerRecord = (typeof ANSWER_RECORDS)[number];

/**
 * A location's answer subdomain, as its Website tab shows it (`hosted-pages.ts`): the name, the
 * one record its owner adds, and how far it has got.
 */
export const AnswerSubdomainSchema = z.object({
  connection_id: Id,
  location_id: Id,
  hostname: z.string(),
  /** The name the owner's record points at, which is this connection's alone. */
  target: z.string(),
  /** What the name pointed at when it was last looked up. Null before the first look. */
  record: z.enum(ANSWER_RECORDS).nullable(),
  checked_at: Timestamp.nullable(),
  /** When it was registered to be served, once its record pointed at its own target. */
  registered_at: Timestamp.nullable(),
  /** When it was first served with its certificate. */
  live_at: Timestamp.nullable(),
  /** Whether the business's home page links to it, as the worker last read it. */
  home_links: z.boolean().nullable(),
  /** False once the location's website is no longer the domain it sits under. */
  website_matches: z.boolean(),
  /** The day the worker stops waiting for it to start working, while it is waiting. */
  waits_until: Timestamp.nullable(),
  status: ConnectionStatusSchema,
  paused_at: Timestamp.nullable(),
});
export type AnswerSubdomain = z.infer<typeof AnswerSubdomainSchema>;

/**
 * Why a location cannot have hosted pages now, where it cannot: its plan does not include them,
 * this deployment cannot serve them, its website is not on file or is at a site builder's own
 * address, or its WordPress site is connected and pages go there.
 */
export const HOSTED_PAGES_BARS = [
  "not_included",
  "unavailable",
  "no_website",
  "no_own_domain",
  "wordpress",
] as const;

/** A location's hosted pages, as its Website tab shows them. */
export const LocationHostedPagesSchema = z.object({
  /** What stands in the way of connecting one. Null where one can be. */
  barred: z.enum(HOSTED_PAGES_BARS).nullable(),
  /** True for the organization's owner or an admin, who alone may connect and remove. */
  can_manage: z.boolean(),
  /** The location's answer subdomain, while it has one. */
  subdomain: AnswerSubdomainSchema.nullable(),
  /** The last one it had, once removed, until another is set up: what it was and why it went. */
  removed: z
    .object({
      hostname: z.string(),
      removal_reason: ConnectionSchema.shape.removal_reason,
      removed_at: Timestamp.nullable(),
    })
    .nullable(),
});
export type LocationHostedPages = z.infer<typeof LocationHostedPagesSchema>;

/** What is sent to make an answer subdomain: the one word in front of the website's domain. */
export const AnswerSubdomainInputSchema = z.object({
  label: z.string().trim().min(1, "Enter a name").max(63),
});
export type AnswerSubdomainInput = z.infer<typeof AnswerSubdomainInputSchema>;

/** A site a location's review requests may ask for (`qualifyingSites`). */
export const ReviewSiteSchema = z.object({
  /** The site, as the list of known sites names it. */
  site: z.string(),
  /** What a customer calls it. */
  name: z.string(),
  /** The review form a customer is sent to, made from the location's listing there. */
  link: z.string(),
  /** How many answers in the scan window cited it. */
  cited: z.number().int().nonnegative(),
});
export type ReviewSite = z.infer<typeof ReviewSiteSchema>;

/** A location's review requests while they are on: its receipt address and what they ask for. */
export const ReviewRequestSettingsSchema = z.object({
  connection_id: Id,
  location_id: Id,
  /** The address its owner copies receipts to, `receipts+<name>@nearcited.com` (`receiptAddress`). */
  receipt_address: z.string(),
  /** When the receipt address was made: when they were turned on, or it was last replaced. */
  address_made_at: Timestamp,
  /** The site a customer is asked to review the business on. */
  site: z.string(),
  /** Where a customer's reply goes. */
  reply_to: z.string(),
  /** Who turned them on, approving the wording, as the address they had then. */
  turned_on_by_email: z.string().nullable(),
  turned_on_at: Timestamp,
  status: ConnectionStatusSchema,
  paused_at: Timestamp.nullable(),
});
export type ReviewRequestSettings = z.infer<typeof ReviewRequestSettingsSchema>;

/**
 * Why a location's review requests cannot be turned on, where they cannot: its plan does not
 * include them, it has no time zone, its category is one whose customers are confidential, or it
 * has no listing on a site that may be asked for.
 */
export const REVIEW_REQUESTS_BARS = [
  "disabled",
  "not_included",
  "no_time_zone",
  "confidential",
  "no_site",
] as const;
export type ReviewRequestsBar = (typeof REVIEW_REQUESTS_BARS)[number];

/** A location's review requests, as its Settings tab shows them. */
export const LocationReviewRequestsSchema = z.object({
  /** What stands in the way of turning them on. Null where they can be. */
  barred: z.enum(REVIEW_REQUESTS_BARS).nullable(),
  /** True for the organization's owner or an admin, who alone turn them on and off. */
  can_manage: z.boolean(),
  /** Their settings, while they are on. */
  settings: ReviewRequestSettingsSchema.nullable(),
  /** The sites that may be asked for, the one cited most first. */
  sites: z.array(ReviewSiteSchema),
  /** The address of whoever is reading, which replies go to unless they give another. */
  reply_to: z.string().nullable(),
});
export type LocationReviewRequests = z.infer<typeof LocationReviewRequestsSchema>;

/**
 * What is sent to turn a location's review requests on: the site, where replies go, and the
 * owner's word that the list of customers is not confidential. Sending it approves the wording.
 */
export const ReviewRequestsInputSchema = z.object({
  site: z.string().trim().min(1, "Choose a site").max(253),
  reply_to: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Enter an email address").max(254, "Enter an email address")),
  confirmed: z.literal(true, {
    error: "Confirm that your customer list is not confidential",
  }),
});
export type ReviewRequestsInput = z.output<typeof ReviewRequestsInputSchema>;

/** Why a receipt copied to a receipt address was dropped and counted, and kept nothing. */
export const RECEIPT_DROPS = [
  /** It passed neither DKIM nor SPF. */
  "unauthenticated",
  /** Its location's review requests are off, paused or being turned off. */
  "not_on",
  /** An owner or admin declined its sender. */
  "declined_sender",
  /** `To:` names nobody but the business and the product, or cannot be read with certainty. */
  "no_customer",
  /** `To:` names more than one customer. */
  "several_customers",
  /** Its customer was not asked: the month's allowance of review requests was spoken for. */
  "allowance_used",
] as const;
export type ReceiptDrop = (typeof RECEIPT_DROPS)[number];

/**
 * An address that sends receipts to a location's receipt address: the business's own tool once an
 * owner or admin confirms it. A receipt from a sender still `waiting` is held; one from a
 * `declined` sender is dropped. A sender is not a customer, and its address is shown whole.
 */
export const ReceiptSenderSchema = z.object({
  id: Id,
  location_id: Id,
  address: z.string(),
  status: z.enum(["waiting", "confirmed", "declined"]),
  first_seen_at: Timestamp,
  /** Who confirmed or declined it, as the address they had then, and when. */
  decided_by_email: z.string().nullable(),
  decided_at: Timestamp.nullable(),
});
export type ReceiptSender = z.infer<typeof ReceiptSenderSchema>;

/**
 * A customer contact as anyone but the worker reads it: masked, as `j•••@gmail.com`, and the day
 * of the job (`docs/adr/0031-a-customer-contact-is-read-only-by-the-worker.md`). No wire type
 * carries the full address.
 */
export const CustomerContactSchema = z.object({
  id: Id,
  sender_id: Id,
  masked: z.string(),
  /** The day of the job, as `YYYY-MM-DD` in the location's time zone. */
  job_day: z.string(),
  /** `held` until its sender is confirmed. */
  status: z.enum(["held", "ready"]),
  sample_data: z.boolean(),
  received_at: Timestamp,
});
export type CustomerContact = z.infer<typeof CustomerContactSchema>;

/** A location's receipts, as its Settings tab shows them. */
export const LocationReceiptsSchema = z.object({
  /** True for an owner or admin, who alone confirm or decline a sender. */
  can_manage: z.boolean(),
  senders: z.array(ReceiptSenderSchema),
  /** The latest contacts, newest first, at most `RECEIPTS_LISTED`. */
  contacts: z.array(CustomerContactSchema),
  /** How many receipts were dropped in the last `RECEIPT_DROPS_DAYS` days, by reason. */
  dropped: z.partialRecord(z.enum(RECEIPT_DROPS), z.number().int().positive()),
});
export type LocationReceipts = z.infer<typeof LocationReceiptsSchema>;

/** How many of a location's senders, and of its contacts, its list shows, newest first. */
export const RECEIPTS_LISTED = 200;
/** How many days of dropped receipts a location's page counts. */
export const RECEIPT_DROPS_DAYS = 30;

/**
 * A business as its hosted pages show it: what its location holds of who and where it is, which
 * the page states anyway. Nothing else about the location is answered to anyone.
 */
export const HostedBusinessSchema = z.object({
  name: z.string(),
  website: z.string().nullable(),
  address_line: z.string().nullable(),
  city: z.string(),
  region: z.string().nullable(),
  postal_code: z.string().nullable(),
  country_code: z.string(),
  phone: z.string().nullable(),
});
export type HostedBusiness = z.infer<typeof HostedBusinessSchema>;

/** A page that is live on an answer subdomain, as its list and its sitemap name it. */
export const HostedPageEntrySchema = z.object({
  slug: z.string(),
  title: z.string(),
  published_at: Timestamp,
});
export type HostedPageEntry = z.infer<typeof HostedPageEntrySchema>;

/**
 * What `hosted_page()` answers anyone for one address on an answer subdomain that is served: the
 * list of its pages at `/`, a live page, a page that was taken back, or nothing there. A host that
 * is not served is answered with null, before any of these.
 */
export const HostedAnswerSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("list"),
    business: HostedBusinessSchema,
    pages: z.array(HostedPageEntrySchema),
  }),
  z.object({
    kind: z.literal("page"),
    business: HostedBusinessSchema,
    title: z.string(),
    copy: z.string(),
    published_at: Timestamp,
  }),
  z.object({ kind: z.literal("gone"), business: HostedBusinessSchema }),
  z.object({ kind: z.literal("missing"), business: HostedBusinessSchema }),
  // Thirty days into a pause, every address sends a visitor on to the business's own site.
  z.object({ kind: z.literal("redirect"), business: HostedBusinessSchema, to: z.string() }),
]);
export type HostedAnswer = z.infer<typeof HostedAnswerSchema>;

/** What the worker is asked to do for one connection. */
export const CONNECTION_STEPS = ["remove", "sync"] as const;
export type ConnectionStep = (typeof CONNECTION_STEPS)[number];

/** A message asking the worker to take one step for one connection. */
export const ConnectionMessageSchema = z.object({
  connection_id: Id,
  step: z.enum(CONNECTION_STEPS),
});
export type ConnectionMessage = z.infer<typeof ConnectionMessageSchema>;

/** A message asking the worker to close an account an owner asked to close. */
export const ClosingMessageSchema = z.object({
  closing_id: Id,
  step: z.literal("close"),
});
export type ClosingMessage = z.infer<typeof ClosingMessageSchema>;

/**
 * The kinds of action: what the product can do outside itself for a business. `sample` changes
 * a made-up line on a sample listing, where the data is generated. `wordpress_details` puts the
 * business details block at the end of a WordPress home page (`wordpress.ts`), and
 * `wordpress_page` publishes a page task's copy as a new page of the site (`pages.ts`), and
 * `hosted_page` serves it on the location's answer subdomain (`hosted-pages.ts`).
 * `review_request` asks one customer for a review by email (`review-requests.ts`). See
 * `docs/adr/0014-only-the-worker-carries-out-an-action.md`.
 */
export const ACTION_KINDS = [
  "sample",
  "wordpress_details",
  "wordpress_page",
  "hosted_page",
  "review_request",
] as const;
export const ActionKindSchema = z.enum(ACTION_KINDS);
export type ActionKind = z.infer<typeof ActionKindSchema>;

/**
 * The kinds of action whose text a member may change before saying yes. The details block is
 * composed by rule from what the location holds and goes onto a business's site as it is, so it
 * is approved as proposed or declined. A page's copy is prose, written onto the page as text.
 */
export const EDITABLE_ACTION_KINDS: readonly ActionKind[] = [
  "sample",
  "wordpress_page",
  "hosted_page",
];

/**
 * The kinds of action that cannot be taken back once done, so no take-back is offered: an email
 * that was sent stays sent. The database holds the same in `action_kind_terms.can_take_back`.
 */
export const KINDS_NOT_TAKEN_BACK: readonly ActionKind[] = ["review_request"];

/**
 * Where an action stands. `proposed` waits for a member's yes. `approved` is on its way to
 * being carried out by the worker, and ends `done` or `failed`. `declined` is a member's no.
 * `lapsed` waited fourteen days, or the thing changed before it was carried out.
 */
export const ACTION_STATUSES = [
  "proposed",
  "approved",
  "done",
  "failed",
  "declined",
  "lapsed",
] as const;
export const ActionStatusSchema = z.enum(ACTION_STATUSES);
export type ActionStatus = z.infer<typeof ActionStatusSchema>;

/**
 * One thing the product does outside itself for a location, once a member said yes: what it
 * would do, what it replaces, who answered and what became of it. See the glossary's "Action".
 */
export const ActionSchema = z.object({
  review_delivery: z
    .enum(["accepted", "unknown", "delivered", "failed", "expired", "late"])
    .nullish(),
  id: Id,
  location_id: Id,
  kind: ActionKindSchema,
  /** The connection it goes through. */
  connection_id: Id.nullable(),
  /** What it would do, in a sentence composed by rule. */
  summary: z.string(),
  /** What was there when it was proposed, which is what it replaces. */
  seen: z.object({ text: z.string().nullable() }).nullable(),
  /**
   * When what it replaced was dropped, because where it was read from limits how long it may
   * be held. `seen` is null from then on.
   */
  seen_dropped_at: Timestamp.nullable(),
  /** The text it would put there, and whether a rule or a model wrote it. */
  proposed_text: z.string().nullable(),
  written_by: z.enum(["rule", "model"]),
  status: ActionStatusSchema,
  proposed_at: Timestamp,
  /** When it stops waiting, if nobody has answered. */
  lapses_at: Timestamp,
  /**
   * When it is carried out, for a kind sent at a set time of day once it is approved: a review
   * request goes at 10:00 in the location's time zone. Null for the rest, and while it waits.
   */
  due_at: Timestamp.nullable(),
  approved_by_email: z.string().nullable(),
  approved_at: Timestamp.nullable(),
  /** What was approved, when a member changed the text first. Null when it went as proposed. */
  approved_text: z.string().nullable(),
  /**
   * The standing permission that approved it as it was proposed, with who gave that permission and
   * when. Null when a member approved it, or nobody has yet.
   */
  approved_under: Id.nullable(),
  approved_under_by_email: z.string().nullable(),
  approved_under_at: Timestamp.nullable(),
  /** Always waits for a member's yes, whatever permission is standing. */
  always_asks: z.boolean(),
  declined_by_email: z.string().nullable(),
  declined_at: Timestamp.nullable(),
  decline_reason: z.string().nullable(),
  done_at: Timestamp.nullable(),
  failed_at: Timestamp.nullable(),
  /** Why it failed, or why the last try did not work. */
  failure: z.string().nullable(),
  lapsed_at: Timestamp.nullable(),
  lapse_reason: z.enum(["expired", "out_of_date", "turned_off", "suspended"]).nullable(),
  /** The failed action this one was asked for again from. */
  retry_of: Id.nullable(),
  /** The action this one takes back, where a member asked to have it taken back. */
  takes_back: Id.nullable(),
});
export type Action = z.infer<typeof ActionSchema>;

/**
 * How long an action may go without its owners being told before nothing more is carried out
 * for the organization. The owners are told within 48 hours; this leaves twelve to do it by hand.
 */
export const NOTICE_HOLD_HOURS = 36;

/**
 * Why a standing permission ended: an owner or admin switched it off, a member asked to take back
 * an action done under it, or the organization's plan stopped including it.
 */
export const STANDING_PERMISSION_ENDS = ["switched_off", "taken_back", "plan"] as const;
export const StandingPermissionEndSchema = z.enum(STANDING_PERMISSION_ENDS);
export type StandingPermissionEnd = z.infer<typeof StandingPermissionEndSchema>;

/**
 * An owner's or admin's yes in advance to every action of one kind, for the organization. See the
 * glossary's "Standing permission".
 */
export const StandingPermissionSchema = z.object({
  id: Id,
  kind: ActionKindSchema,
  given_by_email: z.string().nullable(),
  given_at: Timestamp,
  ended_at: Timestamp.nullable(),
  /** Who switched it off or asked for the take-back. Null when the plan ended it. */
  ended_by_email: z.string().nullable(),
  end_reason: StandingPermissionEndSchema.nullable(),
  /** The action whose take-back ended it. */
  ended_by_action: Id.nullable(),
});
export type StandingPermission = z.infer<typeof StandingPermissionSchema>;

/** Where standing permission stands for one kind of action, as a location's Actions tab shows it. */
export const KindPermissionSchema = z.object({
  kind: ActionKindSchema,
  /** How many of the kind count toward it, up to the three it is offered after. */
  counted: z.number().int().min(0).max(STANDING_PERMISSION_AFTER),
  /** The permission standing for the kind, or null. */
  standing: StandingPermissionSchema.nullable(),
});
export type KindPermission = z.infer<typeof KindPermissionSchema>;

/** A location's actions: what is waiting for a yes, and the record of the rest, newest first. */
export const LocationActionsSchema = z.object({
  waiting: z.array(ActionSchema),
  record: z.array(ActionSchema),
  /**
   * True while nothing more is carried out for the organization: something was done more than
   * 36 hours ago and its owners have not been told yet.
   */
  held: z.boolean(),
  /**
   * Standing permission, for each kind with any counting toward it or a permission standing. It
   * is the organization's, so it covers every location.
   */
  permissions: z.array(KindPermissionSchema),
  /** Whether the organization's plan includes standing permission. */
  permission_included: z.boolean(),
  /** Whether the caller may give or end standing permission: an owner or admin. */
  may_change_permission: z.boolean(),
});
export type LocationActions = z.infer<typeof LocationActionsSchema>;

/** A member's yes. `text` is sent when they changed what would be published. */
export const ActionApprovalSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Write something, or decline it")
    .max(5000, "Use 5,000 characters or fewer")
    .optional(),
});
export type ActionApproval = z.infer<typeof ActionApprovalSchema>;

/** An owner's or admin's ask to give standing permission for one kind of action. */
export const StandingPermissionAskSchema = z.object({ kind: ActionKindSchema });
export type StandingPermissionAsk = z.infer<typeof StandingPermissionAskSchema>;

/** A member's no, with a reason or without. */
export const ActionDeclineSchema = z.object({
  reason: z.string().trim().max(200, "Use 200 characters or fewer").optional(),
});
export type ActionDecline = z.infer<typeof ActionDeclineSchema>;

/** How many actions are waiting for a yes, by location. A location with none is absent. */
export const WaitingActionsSchema = z.record(Id, z.number().int().positive());
export type WaitingActions = z.infer<typeof WaitingActionsSchema>;

/** A message asking the worker to carry out one approved action. */
export const ActionMessageSchema = z.object({
  action_id: Id,
  step: z.enum(["carry_out"]),
});
export type ActionMessage = z.infer<typeof ActionMessageSchema>;

/** The keyed fingerprint of an address, as review requests keep it: 64 hex characters. */
const Fingerprint = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * A message asking the worker to record that an address opted out of an organization's review
 * requests, from the link in one or its one-click unsubscribe. Carries the fingerprint the link
 * was signed with, never the address.
 */
export const OptOutMessageSchema = z.object({
  opt_out: z.object({ organization_id: Id, fingerprint: Fingerprint }),
});
export type OptOutMessage = z.infer<typeof OptOutMessageSchema>;

/** Why no organization asks an address again: it bounced hard, or its owner complained. */
export const STOP_REASONS = ["bounce", "complaint"] as const;
export type StopReason = (typeof STOP_REASONS)[number];

/**
 * A message asking the worker to record that an address bounced hard or complained about a review
 * request, from a report the email provider signed. Carries its fingerprint, never the address.
 */
export const StoppedAddressMessageSchema = z.object({
  stopped: z.object({ fingerprint: Fingerprint, reason: z.enum(STOP_REASONS) }),
});
export type StoppedAddressMessage = z.infer<typeof StoppedAddressMessageSchema>;
export const ReviewDeliveryEventSchema = z.strictObject({
  action_id: Id,
  provider_id: Id,
  event: z.enum(["accepted", "delivered", "failed"]),
});
export type ReviewDeliveryEvent = z.infer<typeof ReviewDeliveryEventSchema>;
export const ReviewStopSchema = z.union([
  z.strictObject({ delivery: ReviewDeliveryEventSchema }),
  OptOutMessageSchema,
  StoppedAddressMessageSchema,
  z.strictObject({
    choice: Id,
    scope: z.enum(["cancel", "business"]),
    sender: Fingerprint.optional(),
  }),
]);
export type ReviewStop = z.infer<typeof ReviewStopSchema>;

/** The answer to a click on a link to opt out: the same for every address, on file or not. */
export const OptOutAnswerSchema = z.object({ opted_out: z.literal(true) });
export type OptOutAnswer = z.infer<typeof OptOutAnswerSchema>;
export const MarketingChoiceSchema = z.object({
  marketing: z.enum(["unavailable", "available", "pending", "completed"]),
});
export type MarketingChoice = z.infer<typeof MarketingChoiceSchema>;
export const MarketingUpdateSchema = z.union([
  z.strictObject({ step: z.literal("pickup") }),
  z.strictObject({ step: z.enum(["received", "completed", "failed"]), id: z.uuid() }),
]);
export type MarketingUpdate = z.infer<typeof MarketingUpdateSchema>;
export const MarketingPickupSchema = z.object({
  stop: z.object({ id: z.uuid(), customer: z.uuid() }).nullable(),
});
export type MarketingPickup = z.infer<typeof MarketingPickupSchema>;

/**
 * What a customer may tap for "How did you find us?" on the way from a review request to the
 * review form (issue #148, `docs/adr/0033-a-found-answer-is-counted-on-the-way-to-the-review-form.md`),
 * and `skipped` for one who went on without answering.
 */
export const FOUND_ANSWERS = [
  "assistant",
  "search",
  "someone_they_know",
  "been_before",
  "something_else",
  "skipped",
] as const;
export const FoundAnswerSchema = z.enum(FOUND_ANSWERS);
export type FoundAnswer = z.infer<typeof FoundAnswerSchema>;

/**
 * Which assistant a customer said, for an `assistant` answer: one of the visit assistants, or
 * `other` for another one. The database names them too (`found_answers.assistant`).
 */
export const FOUND_ASSISTANTS = [
  "chatgpt",
  "gemini",
  "perplexity",
  "copilot",
  "claude",
  "other",
] as const;
export const FoundAssistantSchema = z.enum(FOUND_ASSISTANTS);
export type FoundAssistant = z.infer<typeof FoundAssistantSchema>;

const onlyAnAssistantNamesOne = (given: { answer: FoundAnswer; assistant: unknown }) =>
  given.answer === "assistant" || given.assistant === null;

/** One found answer as it is counted: an answer, and for an assistant which, or none if not said. */
export const FoundGivenSchema = z
  .object({ answer: FoundAnswerSchema, assistant: FoundAssistantSchema.nullable() })
  .refine(onlyAnAssistantNamesOne, { message: "Only an assistant answer names an assistant" });
export type FoundGiven = z.infer<typeof FoundGivenSchema>;

/**
 * A message asking the worker to count what a customer did on the question's page: opened it, or
 * tapped an answer or the way past it for a review request, by its action. Carries nothing about
 * the customer.
 */
export const FoundMessageSchema = z.union([
  z.object({ found_opened: z.literal(true) }),
  z.object({
    found: z
      .object({
        action_id: Id,
        sample_data: z.literal(true).optional(),
        answer: FoundAnswerSchema,
        assistant: FoundAssistantSchema.nullable(),
      })
      .refine(onlyAnAssistantNamesOne),
  }),
]);
export type FoundMessage = z.infer<typeof FoundMessageSchema>;

/**
 * What became of a found answer the worker was asked to count: `counted`; `already`, where the
 * request was answered before; or `gone`, where there is no such review request.
 */
export const FOUND_OUTCOMES = ["counted", "already", "gone"] as const;
export type FoundOutcome = (typeof FOUND_OUTCOMES)[number];

/** A month as found answers are counted by: `YYYY-MM`. */
const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

/**
 * A location's found answers over the months shown (`FOUND_MONTHS_SHOWN`, this one included): how
 * many gave each answer in a month, of sample data or not. Months and answers with none are absent.
 */
const MentionTotals = z.object({
  checks: z.number().int().nonnegative(),
  named: z.number().int().nonnegative(),
});
export const LocationFoundAnswersSchema = z.object({
  mentions: z.object({ before: MentionTotals, since: MentionTotals }).optional(),
  months: z.array(
    z.object({
      month: Month,
      answer: FoundAnswerSchema,
      assistant: FoundAssistantSchema.nullable(),
      count: z.number().int().positive(),
    }),
  ),
  sample_data: z.boolean(),
});
export type LocationFoundAnswers = z.infer<typeof LocationFoundAnswersSchema>;

export const ALERT_KINDS = ["drop", "competitor", "site", "phone"] as const;
export const AlertKindSchema = z.enum(ALERT_KINDS);
export type AlertKind = z.infer<typeof AlertKindSchema>;

/**
 * Why the worker cleared an alert: the thing ended, what it was about is no longer checked, it
 * was a first sighting and is no longer news, or it was a phone number the answers no longer
 * give or that is now the one on file.
 */
export const ALERT_CLEAR_REASONS = [
  "named_again",
  "not_tracked",
  "old_news",
  "no_longer_given",
  "now_on_file",
] as const;
export const AlertClearReasonSchema = z.enum(ALERT_CLEAR_REASONS);
export type AlertClearReason = z.infer<typeof AlertClearReasonSchema>;

/** What a drop rests on, as it was counted when the alert was raised. */
export const DropFactsSchema = z.object({
  /** The prompt or keyword, as it is asked. */
  prompt: z.string(),
  /** How many checks in a row, up to the newest, did not name the business. */
  missed: z.number().int().positive(),
  /** How many checks the window held before those, and how many of them named the business. */
  checks_before: z.number().int().positive(),
  named_before: z.number().int().nonnegative(),
});
export type DropFacts = z.infer<typeof DropFactsSchema>;

/** What a sighting was counted over: how many answers, in how many of the scans looked at. */
const SightingCounts = {
  answers: z.number().int().positive(),
  scans: z.number().int().positive(),
  /** How many scans were looked at: the latest few for a first sighting, the window for a number. */
  of_scans: z.number().int().positive(),
};

/** What "a business is named for the first time" rests on. */
export const CompetitorFactsSchema = z.object({
  /** The business, as the answers most often wrote it. */
  name: z.string(),
  ...SightingCounts,
  /** Where it was named, the prompt with the most answers first. A few, not all. */
  places: z.array(z.object({ prompt: z.string(), surfaces: z.array(SurfaceSchema) })),
  /** How many prompts it was named for in all. */
  prompts: z.number().int().positive(),
});
export type CompetitorFacts = z.infer<typeof CompetitorFactsSchema>;

/** What "a site is read for the first time" rests on. */
export const SiteFactsSchema = z.object({
  host: z.string(),
  ...SightingCounts,
  /** How many of those answers named the business. */
  named: z.number().int().nonnegative(),
  /** True for the business's own website. */
  own: z.boolean(),
  /** The page of the site those answers cited most. */
  url: z.string().nullable(),
});
export type SiteFacts = z.infer<typeof SiteFactsSchema>;

/** What "the answers give a phone number that is not the location's" rests on. */
export const PhoneFactsSchema = z.object({
  /** The number the answers gave, and the one on file it differs from, in international form. */
  number: z.string(),
  on_file: z.string(),
  /** The location's country, which is how both are written out. */
  country_code: z.string(),
  ...SightingCounts,
  /** Where it was given, the prompt with the most answers first. A few, not all. */
  places: z.array(z.object({ prompt: z.string(), surfaces: z.array(SurfaceSchema) })),
  /** How many prompts it was given for in all. */
  prompts: z.number().int().positive(),
});
export type PhoneFacts = z.infer<typeof PhoneFactsSchema>;

const AlertRow = z.object({
  id: Id,
  location_id: Id,
  /**
   * When what it says began: the first check that did not name the business, or the first scan
   * that saw the newcomer.
   */
  since: Timestamp,
  /** The scan that raised it. Drops from one scan are shown together. */
  scan_id: Id.nullable(),
  raised_at: Timestamp,
  cleared_at: Timestamp.nullable(),
  clear_reason: AlertClearReasonSchema.nullable(),
  dismissed_at: Timestamp.nullable(),
  dismissed_by_email: z.string().nullable(),
});

/**
 * Something measured that changed at a location, and that its owner would want to know. The
 * worker raises it when a scan finishes and clears it when a later scan shows it has ended. See
 * the glossary's "Alert".
 *
 * - `drop`: a prompt on one surface that named the business and stopped.
 * - `competitor`: a business the written answers name for the first time.
 * - `site`: a site the written answers cite for the first time.
 * - `phone`: a phone number the written answers give for the business that is not the one on
 *   file.
 */
export const AlertSchema = z.discriminatedUnion("kind", [
  AlertRow.extend({
    kind: z.literal("drop"),
    /** The prompt, the surface and the tier it is about. */
    tracked_query_id: Id,
    surface: SurfaceSchema,
    tier: TierSchema,
    facts: DropFactsSchema,
  }),
  AlertRow.extend({ kind: z.literal("competitor"), facts: CompetitorFactsSchema }),
  AlertRow.extend({ kind: z.literal("site"), facts: SiteFactsSchema }),
  AlertRow.extend({ kind: z.literal("phone"), facts: PhoneFactsSchema }),
]);
export type Alert = z.infer<typeof AlertSchema>;
export type DropAlert = Extract<Alert, { kind: "drop" }>;

/** What someone is in an organization. An owner manages its people, billing and closing. */
export const MemberRoleSchema = z.enum(["owner", "admin", "member"]);
export type MemberRole = z.infer<typeof MemberRoleSchema>;

/** What an invitation makes someone. An owner is made only of someone who has joined. */
export const InvitedRoleSchema = z.enum(["admin", "member"]);
export type InvitedRole = z.infer<typeof InvitedRoleSchema>;

/** How long an invitation waits after it was last sent. */
export const INVITATION_DAYS = 14;
/** How many invitations may wait at once in an organization. */
export const MOST_INVITATIONS_WAITING = 20;
/** How many an owner is shown: the waiting ones, and the newest declined and expired. */
export const MOST_INVITATIONS_LISTED = 100;

/** Someone in an organization, as every member sees them. */
export const MemberSchema = z.object({
  user_id: Id,
  email: z.string().nullable(),
  role: MemberRoleSchema,
  joined_at: Timestamp,
});
export type Member = z.infer<typeof MemberSchema>;

/** How an invitation ended: accepted or declined by the person, or cancelled by an owner. */
export const INVITATION_OUTCOMES = ["accepted", "declined", "cancelled"] as const;

/** An owner's invitation of an address into the organization. Owners see these. */
export const InvitationSchema = z.object({
  id: Id,
  organization_id: Id,
  /** Trimmed and lower-cased. */
  email: z.string(),
  role: InvitedRoleSchema,
  /** Who sent it last. */
  invited_by_email: z.string().nullable(),
  created_at: Timestamp,
  sent_at: Timestamp,
  /** Fourteen days after it was last sent. */
  expires_at: Timestamp,
  ended_at: Timestamp.nullable(),
  outcome: z.enum(INVITATION_OUTCOMES).nullable(),
});
export type Invitation = z.infer<typeof InvitationSchema>;

/** Where an invitation an owner still sees stands. Null for one no longer listed. */
export function invitationState(
  invitation: Pick<Invitation, "ended_at" | "outcome" | "expires_at">,
  now: Date = new Date(),
): "waiting" | "expired" | "declined" | null {
  if (invitation.outcome === "declined") return "declined";
  if (invitation.ended_at !== null) return null;
  return Date.parse(invitation.expires_at) > now.getTime() ? "waiting" : "expired";
}

/** Who is in an organization, and for an owner the invitations it has out. */
export const MembersSchema = z.object({
  members: z.array(MemberSchema),
  /** Waiting, declined and expired invitations. Null for anyone but an owner and the operator. */
  invitations: z.array(InvitationSchema).nullable(),
});
export type Members = z.infer<typeof MembersSchema>;

/** An invitation waiting for the signed-in person. */
export const MyInvitationSchema = z.object({
  id: Id,
  organization_id: Id,
  organization_name: z.string(),
  role: InvitedRoleSchema,
  invited_by_email: z.string().nullable(),
  expires_at: Timestamp,
});
export type MyInvitation = z.infer<typeof MyInvitationSchema>;

/** An owner's invitation, as it is asked for. */
export const InviteInputSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(320)),
  role: InvitedRoleSchema,
});
export type InviteInput = z.output<typeof InviteInputSchema>;

/** An invitation made or sent again, and whether the email reached the mail service. */
export const InvitedSchema = z.object({
  invitation: InvitationSchema,
  emailed: z.boolean(),
});
export type Invited = z.infer<typeof InvitedSchema>;

/** What each role may do, as the product says it wherever it names one. */
export const ROLE_MEANS: Record<MemberRole, string> = {
  owner: "do everything an admin can, and also manage people, the plan, billing and closing",
  admin: "do everything a member can, and also connect accounts and give standing permission",
  member: "see everything, run scans, and approve or decline actions",
};

/** An owner's change of someone's role. */
export const RoleChangeSchema = z.object({ role: MemberRoleSchema });

export const MeSchema = z.object({
  user_id: Id,
  email: z.string().nullable(),
  organizations: z.array(OrganizationSchema),
  /** The signed-in person's role in each of their organizations, by its ID. */
  roles: z.record(Id, MemberRoleSchema),
  /** Invitations waiting for the signed-in person's address. */
  invitations: z.array(MyInvitationSchema),
  /** True when scans return generated data instead of real measurements. */
  sample_data: z.boolean(),
  /** What the account is to the product itself. Null for nearly everyone. */
  platform_role: PlatformRoleSchema.nullable(),
});
export type Me = z.infer<typeof MeSchema>;

export const ScanWithResultsSchema = ScanSchema.extend({
  results: z.array(ScanResultSchema),
});
export type ScanWithResults = z.infer<typeof ScanWithResultsSchema>;

/** One site the answers cited, counted over a set of answers. */
export const SourceSummarySchema = z.object({
  host: z.string(),
  /** How many answers cited the site. */
  answers: z.number().int().positive(),
  /** How many of those answers named the business. */
  named: z.number().int().nonnegative(),
  /** True for the business's own website. */
  own: z.boolean(),
  /** The site's most cited pages. */
  urls: z.array(z.string()),
});
export type SourceSummary = z.infer<typeof SourceSummarySchema>;

/** A business named, and how many checks named it. */
export const NameCountSchema = z.object({ name: z.string(), count: z.number().int().positive() });
export type NameCount = z.infer<typeof NameCountSchema>;

export const SITE_CHECK_IDS = [
  "reachable",
  "crawlers_allowed",
  "indexable",
  "text_content",
  "names_business",
  "names_city",
  "structured_data",
] as const;
export type SiteCheckId = (typeof SITE_CHECK_IDS)[number];

/**
 * Why NearcitedBot read no page of a site: robots.txt shut it out, or robots.txt could not be read,
 * which RFC 9309 says to take as everything shut (docs/adr/0027).
 */
export const ROBOTS_NOT_READ = ["shut_out", "robots_unreadable"] as const;
export type RobotsNotRead = (typeof ROBOTS_NOT_READ)[number];

/** What the on-page check found on a business's own home page. */
export const SiteCheckSchema = z.object({
  /** The address that was read, after redirects. */
  url: z.string(),
  status: z.number().int().nullable(),
  /**
   * In a fixed order. Only `reachable` is present when the address leads nowhere. Empty when the
   * page could not be loaded and that proves nothing about the site: no claim is made.
   */
  checks: z.array(z.object({ id: z.enum(SITE_CHECK_IDS), passed: z.boolean() })),
  /** The assistants' crawlers the site's robots.txt shuts out. */
  blocked_crawlers: z.array(z.string()),
  /** How many words the page has before any script runs. */
  words: z.number().int().nonnegative(),
  /**
   * Set when robots.txt kept NearcitedBot from the page. Shut out, only `crawlers_allowed` is
   * checked; with robots.txt unreadable, nothing is. Absent from checks kept before it was.
   */
  not_read: z.enum(ROBOTS_NOT_READ).optional(),
});
export type SiteCheck = z.infer<typeof SiteCheckSchema>;

/**
 * Why the cited-page check read no page: robots.txt kept NearcitedBot out, the page did not answer
 * 200, answered with something that is not a web page, redirected off the site that was cited, or
 * came after the scan's requests for the check were spent.
 */
export const CITED_PAGE_NOT_READ = [
  ...ROBOTS_NOT_READ,
  "unreachable",
  "not_html",
  "left_site",
  "over_budget",
] as const;
export type CitedPageNotRead = (typeof CITED_PAGE_NOT_READ)[number];

/**
 * What a cited page shows for the business's phone. `shown` is the page's number, in international
 * form, kept only where it is news: when it differs, or when there is no phone on file.
 */
export const CitedPhoneSchema = z.object({
  found: z.enum(["matches", "differs", "not_found", "none_on_file"]),
  shown: z.string().nullable(),
});
export type CitedPhone = z.infer<typeof CitedPhoneSchema>;

/**
 * What the cited-page check found on the page an answer cited most for a directory task's site.
 * Kept with the scan that read it, and never the page itself (docs/adr/0027).
 */
export const CitedPageSchema = z.object({
  /** The site, as its task names it. */
  host: z.string(),
  /** The address read, after redirects, or the one asked for when nothing was read. */
  url: z.string(),
  /** Null when the page was read. */
  not_read: z.enum(CITED_PAGE_NOT_READ).nullable(),
  /** The page's HTTP status, or null when nothing answered or nothing was asked. */
  status: z.number().int().nullable(),
  /** Null when the page was not read. Nothing else is compared on a page that does not. */
  names_business: z.boolean().nullable(),
  phone: CitedPhoneSchema.nullable(),
  /** Never "differs": an address is not read reliably enough to call it wrong. */
  address: z.enum(["matches", "not_found", "none_on_file"]).nullable(),
});
export type CitedPage = z.infer<typeof CitedPageSchema>;

/** How often the business was named, counted over a location's most recent successful scans. */
export const ScanWindowSchema = z.object({
  /** The most scans a rate is counted over. */
  size: z.number().int().positive(),
  /**
   * How many scans it is counted over so far. Fewer than `size` for a new location, and a scan
   * that asked only prompts since retired is not counted.
   */
  scans: z.number().int().nonnegative(),
  cells: z.array(
    z.object({
      tracked_query_id: Id,
      surface: SurfaceSchema,
      /** The checks that showed something, which a rate is out of. None when no check did. */
      checks: z.number().int().nonnegative(),
      mentions: z.number().int().nonnegative(),
      /** The checks where Google showed nothing, which count neither way. */
      not_shown: z.number().int().nonnegative(),
      /** What each check found, oldest first, every check in the window included. */
      history: z.array(CheckOutcomeSchema),
      /** Where each check that named the business and gave a place listed it, oldest first. */
      positions: z.array(z.number().int().positive()),
    }),
  ),
  /**
   * The window the scan `scans_back` back closed (seven, or the oldest scan when there are fewer
   * than eight), counted per surface over the cells its own newest scan made. A surface whose
   * model changed between the two windows' newest scans is left out. Null with only one scan.
   */
  earlier: z
    .object({
      scans_back: z.number().int().positive(),
      surfaces: z.array(
        z.object({
          surface: SurfaceSchema,
          /** The checks that showed something. */
          checks: z.number().int().nonnegative(),
          mentions: z.number().int().nonnegative(),
        }),
      ),
    })
    .nullable(),
  /** How many answers in the window could cite pages, which is what `sources` is counted over. */
  answers: z.number().int().nonnegative(),
  /** The sites those answers cited, most cited first. */
  sources: z.array(SourceSummarySchema),
  /**
   * Who else the checks that showed something named, with how many named each, spellings added
   * up and most named first. The cells' checks are what each is out of. The six most named.
   */
  competitors: z.array(NameCountSchema),
});
export type ScanWindow = z.infer<typeof ScanWindowSchema>;

export const ACTION_PLAN_STEP_IDS = [
  "fix_website",
  "get_listed",
  "keep_listings",
  "competitors",
] as const;

/** One step of the action plan: what to do, why, and the evidence for it. */
export const ActionPlanStepSchema = z.object({
  id: z.enum(ACTION_PLAN_STEP_IDS),
  title: z.string(),
  /** The observation the action rests on, with its counts. */
  summary: z.string(),
  /** The sites, checks or businesses the action is about. `url` is a page an answer cited. */
  items: z.array(z.object({ label: z.string(), detail: z.string(), url: z.string().nullable() })),
});
export type ActionPlanStep = z.infer<typeof ActionPlanStepSchema>;

/**
 * What sort of site a source is, which decides what an owner can usefully do about it. `reviews`
 * lets a business ask its customers for reviews and `reviews_unasked` forbids it. `unknown` is a
 * site on no list, which is most of them.
 */
export const SOURCE_KINDS = [
  "reviews",
  "reviews_unasked",
  "directory",
  "editorial",
  "unknown",
] as const;
export const SourceKindSchema = z.enum(SOURCE_KINDS);
export type SourceKind = z.infer<typeof SourceKindSchema>;

/** Of the answers that cited a site, how many named the business. */
export const NamedCountSchema = z.object({
  answers: z.number().int().nonnegative(),
  named: z.number().int().nonnegative(),
});
export type NamedCount = z.infer<typeof NamedCountSchema>;

/** One piece of work for an owner, because of one source. Composed by rule, never by a model. */
/**
 * The kinds of draft: wording written for a task. `note` is a note to the author of a page,
 * `listing` the description a directory or review site asks a business for, and `page` the copy
 * for a page on the business's own site that answers one of its prompts. See
 * `docs/adr/0016-the-worker-writes-a-draft.md`.
 */
export const DRAFT_KINDS = ["note", "listing", "page"] as const;
export const DraftKindSchema = z.enum(DRAFT_KINDS);
export type DraftKind = z.infer<typeof DraftKindSchema>;

/**
 * `asked` while the worker has yet to write it, `written` once it has, `failed` when the last
 * ask wrote nothing.
 */
export const DraftStatusSchema = z.enum(["asked", "written", "failed"]);
export type DraftStatus = z.infer<typeof DraftStatusSchema>;

/**
 * The draft for one task. A member asks for it and the worker writes it. `text` is the draft
 * that was last written: it stays while another is being written, and when that one fails.
 */
export const DraftSchema = z.object({
  id: Id,
  location_id: Id,
  /** The task it is for. */
  recommendation_id: Id,
  status: DraftStatusSchema,
  asked_by_email: z.string().nullable(),
  asked_at: Timestamp,
  /** Why the last ask wrote nothing, as a sentence for the page. */
  failure: z.string().nullable(),
  kind: DraftKindSchema.nullable(),
  text: z.string().nullable(),
  written_at: Timestamp.nullable(),
  /** True for generated sample text, which no model wrote. */
  sample_data: z.boolean(),
});
export type Draft = z.infer<typeof DraftSchema>;

/** A message asking the worker to write one draft. */
export const DraftMessageSchema = z.object({
  draft_id: Id,
  step: z.enum(["write"]),
});
export type DraftMessage = z.infer<typeof DraftMessageSchema>;

/** Where an organization's month of drafts stands. */
export const DraftsStandingSchema = z.object({
  /** How many it may have this month, across its locations. Null when its plan includes none. */
  allowed: z.number().int().nonnegative().nullable(),
  used: z.number().int().nonnegative(),
  /** The day the count starts again: the first of next month (UTC), as YYYY-MM-DD. */
  resets_on: z.string(),
});
export type DraftsStanding = z.infer<typeof DraftsStandingSchema>;

/**
 * The address of a location's own page on a site, as a member gave it. One for a location on a
 * site. See `listings.ts`.
 */
export const ListingSchema = z.object({
  location_id: Id,
  /** The site, as the list of known sites names it. */
  site: z.string(),
  url: z.string(),
  set_by_email: z.string().nullable(),
  set_at: Timestamp,
});
export type Listing = z.infer<typeof ListingSchema>;

/** What a member pastes. Its shape is checked against the site by `readListing`. */
export const ListingInputSchema = z.object({
  url: z.string().trim().min(1, "Paste the address of your listing").max(2000),
});
export type ListingInput = z.infer<typeof ListingInputSchema>;

/** What a task holds of the business's listing on its site. */
export const TaskListingSchema = z.object({
  /** The site the listing is kept under, which is what setting it names. */
  site: z.string(),
  /** The listing's address. Null until a member gives it. */
  url: z.string().nullable(),
  /**
   * Where a customer writes a review, made from the listing. Null until there is a listing, and
   * for a site whose form address is not known: the listing is then what a customer is sent.
   */
  review_url: z.string().nullable(),
});
export type TaskListing = z.infer<typeof TaskListingSchema>;

export const TaskSchema = z.object({
  /** The recommendation the task stands on, which is what marking it done updates. */
  id: Id,
  host: z.string(),
  kind: SourceKindSchema,
  title: z.string(),
  /** The observation the task rests on, with its counts. */
  summary: z.string(),
  /** What to do, for a site of this kind. */
  detail: z.string(),
  /** The page of the site an answer cited most, when the window still has one. */
  url: z.string().nullable(),
  /** False once the rule stopped firing for the site. */
  open: z.boolean(),
  acted_at: Timestamp.nullable(),
  /** The action that did the work, when one did. The mark then stays. */
  acted_by_action: Id.nullable(),
  /** Counted over the scans before `acted_at` and over those since. Null until it is marked. */
  before: NamedCountSchema.nullable(),
  since: NamedCountSchema.nullable(),
  /** The kind of draft that can be written for it now. Null when none can. */
  draft_kind: DraftKindSchema.nullable(),
  /** Its draft, once one has been asked for. */
  draft: DraftSchema.nullable(),
  /**
   * The business's own page on the site, for a task that asks for it: one whose site lets a
   * business ask its customers for reviews. Null for every other task.
   */
  listing: TaskListingSchema.nullable(),
  /**
   * What the latest scan's cited-page check found on this site, for a directory task. Null for
   * every other task, and until a scan has read it.
   */
  cited_page: CitedPageSchema.nullable(),
});
export type Task = z.infer<typeof TaskSchema>;

/**
 * Of the answers to one prompt, how many named the business, and how many cited the page that
 * answers it. `cited` is null while nobody has said where the page is.
 */
export const PromptCountSchema = z.object({
  answers: z.number().int().nonnegative(),
  named: z.number().int().nonnegative(),
  cited: z.number().int().nonnegative().nullable(),
});
export type PromptCount = z.infer<typeof PromptCountSchema>;

/** Where the page for a page task is, as a member gave it. */
export const PromptPageSchema = z.object({
  /** The task it is the page for. */
  recommendation_id: Id,
  url: z.string(),
  set_by_email: z.string().nullable(),
  set_at: Timestamp,
  /** The action that published it, where Nearcited did. Null for an address a member gave. */
  action_id: Id.nullable(),
});
export type PromptPage = z.infer<typeof PromptPageSchema>;

/** What a member gives for where a page is. Its form is checked by `readPageAddress`. */
export const PromptPageInputSchema = z.object({
  url: z.string().trim().min(1, "Paste the address of the page").max(2000),
});
export type PromptPageInput = z.infer<typeof PromptPageInputSchema>;

/** How often one fetcher read a hosted page over a stretch of days, and the last day it did. */
export const PageFetchesSchema = z.object({
  fetcher: z.enum(PAGE_FETCHER_KEYS as [PageFetcher, ...PageFetcher[]]),
  count: z.number().int().nonnegative(),
  last_on: z.string(),
});
export type PageFetches = z.infer<typeof PageFetchesSchema>;
/** A hosted page's fetches, with the page task the page does the work of. */
export type TaskPageFetches = PageFetches & { recommendation_id: string };

/**
 * A page on the business's own site that would answer one of its prompts, because no answer to
 * that prompt named the business. Composed by rule; only the copy for the page, its draft, is
 * written by a model.
 */

export const PageTaskSchema = z.object({
  /** The recommendation the task stands on, which is what marking it done updates. */
  id: Id,
  tracked_query_id: Id,
  /** The prompt, as the location tracks it. */
  prompt: z.string(),
  title: z.string(),
  /** The observation the task rests on, with its counts. */
  summary: z.string(),
  /** False once an answer to the prompt named the business. */
  open: z.boolean(),
  acted_at: Timestamp.nullable(),
  /** The action that did the work, when one did. The mark then stays. */
  acted_by_action: Id.nullable(),
  /** Counted over the scans before `acted_at` and over those since. Null until it is marked. */
  before: PromptCountSchema.nullable(),
  since: PromptCountSchema.nullable(),
  /** `page` while the copy can be written for it now, else null. */
  draft_kind: DraftKindSchema.nullable(),
  /** Its draft, once one has been asked for. */
  draft: DraftSchema.nullable(),
  /** Where the page is, once a member said. */
  page: PromptPageSchema.nullable(),
  /**
   * How often each counted fetcher read the task's hosted page over the last thirty days, where
   * it has one and was read. Anyone can claim to be one of these, so this is never proof.
   */
  fetches: z.array(PageFetchesSchema),
});
export type PageTask = z.infer<typeof PageTaskSchema>;

/** Of a set of answers, how many cited the business's own website. */
export const CitedCountSchema = z.object({
  answers: z.number().int().nonnegative(),
  cited: z.number().int().nonnegative(),
});
export type CitedCount = z.infer<typeof CitedCountSchema>;

/**
 * Where the fix for a page with no structured business details stands: whether an owner has
 * said the block is on the page, whether a scan has looked since, and what the answers did
 * before and since. Whether the page has the details now is the on-page check's to say.
 */
export const DetailsFixSchema = z.object({
  /** The recommendation the fix stands on, which is what marking it done updates. */
  id: Id,
  /** When a member said the block was on the page, or an action put it there. */
  acted_at: Timestamp.nullable(),
  /** The action that put it there, when one did. The mark then stays. */
  acted_by_action: Id.nullable(),
  /** Whether a scan has finished since then, so that the check on the page is newer than the mark. */
  checked_since: z.boolean(),
  /** Counted over the scans before `acted_at` and over those since. Null until it is marked. */
  before: CitedCountSchema.nullable(),
  since: CitedCountSchema.nullable(),
});
export type DetailsFix = z.infer<typeof DetailsFixSchema>;

export const LocationDetailSchema = z.object({
  location: LocationSchema,
  queries: z.array(TrackedQuerySchema),
  latest_scan: ScanWithResultsSchema.nullable(),
  window: ScanWindowSchema,
  /** The surfaces a scan checks right now. The rest have no provider set up. */
  surfaces: z.array(SurfaceSchema),
  recommendations: z.array(RecommendationSchema),
  /** The on-page check from the latest successful scan. Null when that scan made none. */
  site: SiteCheckSchema.nullable(),
  /** What the evidence in the window says to do next, most direct first. */
  action_plan: z.array(ActionPlanStepSchema),
  /** The work that follows from the sources, with whether it has been done and what moved. */
  tasks: z.array(TaskSchema),
  /** A page to publish for each prompt no answer named the business for, and those done. */
  page_tasks: z.array(PageTaskSchema),
  /** Where the organization's month of drafts stands. */
  drafts: DraftsStandingSchema,
  /** The connected accounts this location is matched to. */
  connections: z.array(LocationConnectionSchema),
  /** What got worse and has neither ended nor been dismissed, newest first. */
  alerts: z.array(AlertSchema),
  /**
   * The fix for a page with no structured business details, once the on-page check has found
   * them missing. Null until then.
   */
  details_fix: DetailsFixSchema.nullable(),
});
export type LocationDetail = z.infer<typeof LocationDetailSchema>;

/** An assistant a visit to a business's own site can be told to come from. See `visits.ts`. */
export const VISIT_ASSISTANTS = ["chatgpt", "gemini", "perplexity", "copilot", "claude"] as const;
export const VisitAssistantSchema = z.enum(VISIT_ASSISTANTS);
export type VisitAssistant = z.infer<typeof VisitAssistantSchema>;

/** A location's site key, as the line on its site carries it. */
const SiteKey = z.string().regex(/^[0-9a-f]{32}$/);

/** A location's line: the key the line on its own site carries, and whether it was seen there. */
export const VisitLineSchema = z.object({
  location_id: Id,
  key: SiteKey,
  /** When the key was made: with the location, or when an owner or admin last replaced it. */
  key_made_at: Timestamp,
  /** The last day (UTC) the line answered a check from the location's own site. Null until one. */
  checked_on: z.string().nullable(),
});
export type VisitLine = z.infer<typeof VisitLineSchema>;

/** A location's line as its page is sent it. */
export const LocationLineSchema = z.object({
  line: VisitLineSchema,
  /** The line itself, as an owner pastes it into their site. */
  html: z.string(),
  /** Whether the caller may replace the key: an owner or an admin. */
  can_replace: z.boolean(),
});
export type LocationLine = z.infer<typeof LocationLineSchema>;

/**
 * A location's visits from assistants over a run of days, added up: what its own site reported,
 * and no more than that. No part of it is a visit, and none says anything of a visitor.
 */
export const LocationVisitsSchema = z.object({
  /** The first day (UTC) added up. The last is today. */
  since: z.string(),
  /**
   * How many visits arrived on a day from an assistant, for each day and assistant that had any.
   * The assistant is a name this build may not know yet, so it is not held to the list.
   */
  days: z.array(
    z.object({ day: z.string(), assistant: z.string(), count: z.number().int().positive() }),
  ),
  /** The pages landed on most, with how many visits each had. At most ten. */
  pages: z.array(z.object({ path: z.string(), count: z.number().int().positive() })),
  /** The visits to pages past the fiftieth of their day, which are counted together. */
  other_pages: z.number().int().nonnegative(),
});
export type LocationVisits = z.infer<typeof LocationVisitsSchema>;

/**
 * Where a location's fetches come from, as its page says it. `counted`: from the Cloudflare zone
 * matched to it, which may be `broken`. `elsewhere`: the zone holding its website is matched to
 * another location, whose page shows them where it has the `same_website`, and which counts them
 * nowhere where it does not. Otherwise why none are counted: the plan does not include it, there
 * is no website on file, nothing is connected, the connection is broken, no zone the token reaches
 * holds the website, or the worker matches one at its next read. `sample` is made up, never read.
 */
export const FetchSourceSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("counted"),
    zone: z.string(),
    connection_id: Id,
    broken: z.boolean(),
  }),
  z.object({
    state: z.literal("elsewhere"),
    zone: z.string(),
    location_id: Id,
    location_name: z.string(),
    same_website: z.boolean(),
  }),
  z.object({
    state: z.enum([
      "sample",
      "not_on_plan",
      "no_website",
      "not_connected",
      "broken",
      "not_in_zone",
      "waiting",
    ]),
  }),
]);
export type FetchSource = z.infer<typeof FetchSourceSchema>;

/**
 * A location's fetches by known fetchers over a run of finished days, added up: what Cloudflare
 * estimated, and nothing about any request. The fetcher is a name this build may not know yet,
 * so it is not held to the list.
 */
export const LocationFetchesSchema = z.object({
  source: FetchSourceSchema,
  /** The first day (UTC) added up, and the last, which is yesterday. */
  since: z.string(),
  through: z.string(),
  /** The last day the zone was read through for this location. Null until its first read. */
  read_through: z.string().nullable(),
  /** How many requests a fetcher made on a day, for each that made any. */
  days: z.array(
    z.object({ day: z.string(), fetcher: z.string(), count: z.number().int().positive() }),
  ),
  /** The pages each fetcher fetched most, at most five for each. */
  pages: z.array(
    z.object({ fetcher: z.string(), path: z.string(), count: z.number().int().positive() }),
  ),
  /** For each fetcher, its fetches of pages past the fiftieth of their day, counted together. */
  other_pages: z.array(z.object({ fetcher: z.string(), count: z.number().int().positive() })),
});
export type LocationFetches = z.infer<typeof LocationFetchesSchema>;

/**
 * Where a location's sessions from assistants come from, as its page says it. `counted`: from the
 * Google Analytics property matched to it, which may be `broken`. `elsewhere`: the property
 * measuring its website is matched to another location with that website, whose page shows them.
 * Otherwise why none are counted: the plan does not include visits, there is no website on file,
 * nothing is connected, the connection is broken, no property the sign-in reaches measures the
 * website, or the worker has not read it yet. `sample` is made up, never read.
 */
export const AnalyticsSourceSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("counted"),
    property: z.string(),
    connection_id: Id,
    broken: z.boolean(),
  }),
  z.object({
    state: z.literal("elsewhere"),
    property: z.string(),
    location_id: Id,
    location_name: z.string(),
  }),
  z.object({
    state: z.enum([
      "sample",
      "not_on_plan",
      "no_website",
      "not_connected",
      "broken",
      "not_matched",
      "waiting",
    ]),
  }),
]);
export type AnalyticsSource = z.infer<typeof AnalyticsSourceSchema>;

/**
 * A location's sessions from assistants over a run of finished days, as its Google Analytics
 * property reported them, added up in the shape of `LocationVisitsSchema`. Kept apart from what
 * the line reported and never added to it.
 */
export const LocationAnalyticsVisitsSchema = LocationVisitsSchema.extend({
  source: AnalyticsSourceSchema,
  /** The last day added up, which is yesterday. */
  through: z.string(),
});
export type LocationAnalyticsVisits = z.infer<typeof LocationAnalyticsVisitsSchema>;

/**
 * What the line on a business's site sends, with no sign-in. One of two things: its owner
 * checking that the line is there, or a visit that arrived from an assistant. Nothing in either
 * is about the visitor, and which assistant it was is worked out from this, never sent.
 */
export const VisitSentSchema = z.union([
  z.object({ key: SiteKey, check: z.literal(true) }),
  z.object({
    key: SiteKey,
    /** The host name the visitor came from. Never the address, which can hold what they asked. */
    referrer: z.string().max(253).nullable(),
    /** The assistant's own tag on the address landed on, when it carries one. */
    tag: z.string().max(100).nullable(),
    /** The page landed on, from its first slash, without what follows a question mark. */
    path: z.string().startsWith("/").max(2000),
  }),
]);
export type VisitSent = z.infer<typeof VisitSentSchema>;

/** A person in an organization, as the export lists them. */
export const ExportMemberSchema = z.object({
  email: z.string().nullable(),
  role: MemberRoleSchema,
  joined_at: Timestamp,
});

/** The visits counted for a location on a day, from one assistant to one page. */
export const ExportVisitSchema = z.object({
  location_id: Id,
  day: z.string(),
  assistant: VisitAssistantSchema,
  path: z.string(),
  count: z.number().int(),
});

/** A page served on an answer subdomain, or taken back from it. */
export const ExportHostedPageSchema = z.object({
  id: Id,
  location_id: Id,
  hostname: z.string().nullable(),
  slug: z.string(),
  title: z.string(),
  copy: z.string(),
  published_at: Timestamp,
  taken_back_at: Timestamp.nullable(),
});

/** The fetches counted of a hosted page on a day, by one fetcher. */
export const ExportPageFetchSchema = z.object({
  hosted_page_id: Id,
  location_id: Id,
  day: z.string(),
  fetcher: PageFetchesSchema.shape.fetcher,
  count: z.number().int(),
});

/** How often a fetcher read a page of a location's own site on a day, in an export. */
export const ExportSiteFetchSchema = z.object({
  location_id: Id,
  day: z.string(),
  fetcher: PageFetchesSchema.shape.fetcher,
  path: z.string(),
  count: z.number().int(),
  sample_data: z.boolean(),
});

/** How many sessions from an assistant landed on a page on a day, in an export. */
export const ExportAnalyticsVisitSchema = z.object({
  location_id: Id,
  day: z.string(),
  assistant: VisitAssistantSchema,
  path: z.string(),
  count: z.number().int(),
  sample_data: z.boolean(),
});

/** A location's review requests, on or turned off, as the export holds them. */
export const ExportReviewRequestsSchema = z.object({
  connection_id: Id,
  /** Null once its location was removed. */
  location_id: Id.nullable(),
  receipt_address: z.string(),
  address_made_at: Timestamp,
  site: z.string(),
  reply_to: z.string(),
  /** When they were turned off and the receipt address let go. */
  released_at: Timestamp.nullable(),
});

/** How many customers gave one found answer at a location in a month, as the export lists it. */
export const ExportFoundAnswerSchema = LocationFoundAnswersSchema.shape.months.element.extend({
  location_id: Id,
  sample_data: z.boolean(),
});

/** A suspension of the organization's own review requests, with its owners' appeals. */
export const ExportReviewSuspensionSchema = ReviewSuspensionSchema.omit({
  organization_id: true,
  organization: true,
  location: true,
});

/**
 * Everything an organization holds, as its owner downloads it. Each list's rows are the same
 * wire types the app is sent. Never a sign-in, the operator's record of changes or what the
 * providers were paid. `version` changes when the shape does.
 */
export const AccountExportSchema = z.object({
  version: z.literal(1),
  exported_at: Timestamp,
  organization: OrganizationSchema,
  subscription_status: z.string().nullable(),
  members: z.array(ExportMemberSchema),
  /** What each location holds: not its next scan, which is worked out when it is read. */
  locations: z.array(LocationSchema.omit({ next_scan_at: true })),
  prompts: z.array(TrackedQuerySchema),
  scans: z.array(ScanSchema),
  answers: z.array(ScanResultSchema),
  tasks: z.array(RecommendationSchema),
  alerts: z.array(AlertSchema),
  drafts: z.array(DraftSchema),
  /** Version 1 predates simulated delivery reports, which appear in action history. */
  actions: z.array(ActionSchema.omit({ review_delivery: true })),
  standing_permissions: z.array(StandingPermissionSchema),
  invitations: z.array(InvitationSchema),
  connections: z.array(ConnectionSchema),
  listings: z.array(ListingSchema),
  page_addresses: z.array(PromptPageSchema.extend({ location_id: Id })),
  visits: z.array(ExportVisitSchema),
  hosted_pages: z.array(ExportHostedPageSchema),
  page_fetches: z.array(ExportPageFetchSchema),
  site_fetches: z.array(ExportSiteFetchSchema),
  analytics_visits: z.array(ExportAnalyticsVisitSchema),
  review_requests: z.array(ExportReviewRequestsSchema),
  found_answers: z.array(ExportFoundAnswerSchema),
  review_suspensions: z.array(ExportReviewSuspensionSchema),
});
export type AccountExport = z.infer<typeof AccountExportSchema>;

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

/** Body of a message on the scan queue. */
export const ScanMessageSchema = z.object({ scan_id: Id });
export type ScanMessage = z.infer<typeof ScanMessageSchema>;

/** A message asking the worker to check one prompt of an audit. One message per prompt. */
export const AuditMessageSchema = z.object({
  audit_id: Id,
  prompt_index: z.number().int().nonnegative(),
});
export type AuditMessage = z.infer<typeof AuditMessageSchema>;
