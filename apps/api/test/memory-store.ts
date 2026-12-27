import type {
  Action,
  Alert,
  Allowances,
  AuditJob,
  AuditPart,
  CitedPage,
  Connection,
  CustomerContact,
  Draft,
  FetchCount,
  Invitation,
  LimitChange,
  LimitChangeNotice,
  Listing,
  Location,
  LocationFoundAnswers,
  Organization,
  PageFetcher,
  Plan,
  PlanAssistant,
  PriceChange,
  PriceChangeNotice,
  PrivacyRecord,
  PromptPage,
  ProviderUsage,
  ReceiptDrop,
  ReceiptSender,
  Recommendation,
  ReviewAdvisory,
  ReviewConsent,
  ReviewPlace,
  Scan,
  ScanResult,
  SiteCheck,
  StandingPermission,
  StopReason,
  TaskPageFetches,
  TrackedQuery,
  UsageByMonth,
  VisitAssistant,
} from "@nearcited/shared";
import {
  ACTION_KINDS,
  AccountExportSchema,
  ALLOWANCE_KINDS,
  type AnalyticsVisitCount,
  addDays,
  allowanceErrors,
  allowedEachMonth,
  type BusinessDecision,
  type BusinessReview,
  boundedFetches,
  CITING_SURFACES,
  CONNECTION_KIND_ALLOWANCES,
  CUSTOMER_WORDING_VERSION,
  DRAFTS_ALLOWANCE,
  FETCHED_PAGES_SHOWN,
  FOUND_MONTHS_SHOWN,
  hostOf,
  INVITATION_DAYS,
  isConfidentialCategory,
  isGoogleReviewForm,
  LONGEST_PATH,
  MERCHANT_SAMPLE_CODE,
  MERCHANT_VERSION,
  type MerchantRenewal,
  type MerchantSetup,
  MOST_INVITATIONS_LISTED,
  MOST_INVITATIONS_WAITING,
  MOST_PAGES_A_DAY,
  MOST_VISITS_A_DAY,
  maskAddress,
  NOTICE_HOLD_HOURS,
  type OwnerTerms,
  PAGE_FETCHER_KEYS,
  PAGES_SHOWN,
  PLAN_ASSISTANTS,
  qualifyingSites,
  RECEIPTS_LISTED,
  REVIEW_REQUESTS_ALLOWANCE,
  ReviewConsentSchema,
  ReviewExclusionSchema,
  receiptAddress,
  reductions,
  STANDING_PERMISSION_AFTER,
  STANDING_PERMISSION_ALLOWANCE,
  STRONGER_MODELS_ALLOWANCE,
  TERMS_VERSION,
  VISIT_ASSISTANTS,
  VISITS_ALLOWANCE,
  websiteDomain,
  zoneHolds,
} from "@nearcited/shared";
import type { ReviewRequestMessage } from "../src/actions/review-requests";
import {
  type Closing,
  type HostedPage,
  type KeptAnswerSubdomain,
  type KeptReviewRequests,
  type NewAction,
  type PriceVersion,
  type PropertyMatch,
  type Store,
  StoreError,
  type SubscriptionRecord,
  type UsageSource,
  type ZoneMatch,
} from "../src/store/types";
import { openPrivacyCase, type PrivacyCaseRow, privacyCases } from "./privacy-cases";
import { type ReviewIncidentRow, reviewIncidents } from "./review-incidents";
import { type ReviewSuspensionRow, reviewSuspensions } from "./review-suspensions";
import { atLocalTime, nextSameTime, twelveMonthsBefore } from "./zoned-time";

export { openPrivacyCase };

/**
 * An in-memory Store for tests. It mimics the one property of the real database the API relies
 * on: a store made for a user cannot see rows outside that user's organizations. The policies
 * themselves are tested against Postgres in packages/db.
 */

/** The order of `member_role` in the database. */
const ROLE_ORDER = ["owner", "admin", "member"] as const;

/** A location as the database holds it: its next scan is worked out when it is read. */
export type StoredLocation = Omit<Location, "next_scan_at">;

type MailChoice = {
  token: string;
  org: string;
  business: string;
  fingerprint: string;
  cancelled: boolean;
};

/** Only the legacy in-memory exercise can hand off a review email. Read the
 * current rows and accept synchronously, without yielding to another write. */
export function reviewOutbox(db: MemoryDb, sent: ReviewRequestMessage[]) {
  return (actionId: string, fp: string, message: ReviewRequestMessage) => {
    const action = db.actions.find((a) => a.id === actionId);
    const contact = db.customerContacts.find((c) => c.id === action?.contact_id);
    if (
      action?.status !== "approved" ||
      !contact ||
      contact.address !== message.to ||
      db.stoppedAddresses.some((s) => s.fingerprint === fp) ||
      db.optedOutAddresses.some(
        (s) => s.organization_id === contact.organization_id && s.fingerprint === fp,
      )
    )
      return false;
    sent.push(message);
    return true;
  };
}

export interface MemoryDb {
  organizations: Organization[];
  memberships: { organization_id: string; user_id: string; role: "owner" | "admin" | "member" }[];
  terms: Map<string, OwnerTerms["history"]>;
  merchantSetups: Map<string, MerchantSetup>;
  verifiedContacts: Map<string, Extract<BusinessDecision, { outcome: "verify" }>>;
  businessReviews: Map<
    string,
    {
      facts: string;
      revision: string;
      key: string;
      businessKey: string;
      status: BusinessReview["status"];
      reviewed_at: string;
    }
  >;
  locations: StoredLocation[];
  queries: TrackedQuery[];
  scans: Scan[];
  results: ScanResult[];
  recommendations: Recommendation[];
  emails: Map<string, string>;
  /** IDs of scans a member asked for, which is what the manual-scan limit counts. */
  requestedBy: Set<string>;
  audits: MemoryAudit[];
  /** What is on sale, and anything taken off sale that an organization is still on. */
  plans: Plan[];
  /** What scans and audits used at the providers, as the worker recorded it. */
  usage: (UsageSource & ProviderUsage & { created_at: string })[];
  /** Sign-in accounts, as the one function that may read them returns them to the operator. */
  accounts: {
    user_id: string;
    email: string | null;
    created_at: string;
    last_sign_in_at: string | null;
  }[];
  /** Accounts with the `operator` platform role, which read every organization's rows. */
  operators: Set<string>;
  /** Accounts with the `test` platform role. Every organization one creates is a test one. */
  testAccounts: Set<string>;
  /** The on-page check each scan made, by scan ID. */
  siteChecks: Map<string, SiteCheck | null>;
  /** What each scan's cited-page check found, by scan, as the `cited_pages` column holds it. */
  citedPages: Map<string, CitedPage[] | null>;
  /** The payment provider's names for each plan's prices, by plan key. */
  planPrices: Map<
    string,
    {
      base: string | null;
      extra: string | null;
      /** Stronger on each assistant, priced at the plan's `stronger_price_cents`. */
      stronger?: Record<PlanAssistant, string> | null;
    }
  >;
  /** What the announcement functions take as the present moment, when a test sets one. */
  now?: string;
  limitChanges: LimitChange[];
  /** Use of a counted allowance in a month, keyed `organization:kind:month`. */
  allowanceUse: Map<string, number>;
  /** Every action, with the worker's own bookkeeping beside what a member is sent. */
  actions: (Action & {
    subject: string;
    basis: string;
    attempts: number;
    carrying_since: string | null;
    told_at: string | null;
    waiting_told_at: string | null;
    recommendation_id: string | null;
    seen_until: string | null;
    /** The month, as `YYYY-MM`, whose allowance this action holds one of. */
    allowance_month: string | null;
    /** The customer contact a review request asks. */
    contact_id: string | null;
    /** The earliest it may be carried out, for a kind sent at a set time of day. */
    not_before: string | null;
  })[];
  /** The `asked_addresses` table: whom each organization asked, by keyed fingerprint. */
  askedAddresses: {
    organization_id: string;
    fingerprint: string;
    asked_at: string;
    action_id: string | null;
  }[];
  /** The `opted_out_addresses` table: who opted out of each organization's review requests. */
  optedOutAddresses: { organization_id: string; fingerprint: string; opted_out_at: string }[];
  /** The `stopped_addresses` table: the addresses that bounced hard or complained, product-wide. */
  stoppedAddresses: { fingerprint: string; reason: StopReason; stopped_at: string }[];
  /** The `found_answers` table: how many gave each answer at a location in a month (`YYYY-MM`). */
  foundAnswers: (LocationFoundAnswers["months"][number] & {
    location_id: string;
    sample_data: boolean;
  })[];
  /** The `found_answered` table: the review requests whose found answer was counted. */
  foundAnswered: Set<string>;
  /** The `found_question_counts` table: the deployment's opens and go-ons, by month (UTC). */
  foundCounts: Map<string, { opened: number; went_on: number }>;
  /** Every standing permission given, with its organization and when its owners were told. */
  standingPermissions: (StandingPermission & {
    organization_id: string;
    given_told_at: string | null;
    ended_told_at: string | null;
  })[];
  /** Every invitation made, accepted and cancelled ones included. */
  invitations: Invitation[];
  /** When each person joined each organization, by `organization:user`. Else when it was made. */
  joinedAt: Map<string, string>;
  /** Every draft, with the worker's own bookkeeping beside what a member is sent. */
  drafts: (Draft & {
    attempts: number;
    writing_since: string | null;
    /** The month, as `YYYY-MM`, whose allowance this ask holds one of. */
    allowance_month: string | null;
    model: string | null;
  })[];
  /** Every listing: one for a location on a site. */
  listings: Listing[];
  businessReviewStops: Set<string>;
  reviewChoices: Map<string, MailChoice>;
  /** The `review_addresses` table, by receipt. */
  reviewAddresses: Map<string, { address: string; location: string; delete_at: string }>;
  marketingStops: Map<
    string,
    {
      id: string;
      business: string;
      customer: string;
      state: "pending" | "received" | "failed" | "completed";
      picked?: boolean;
      due: number;
    }
  >;
  marketingRoutes: Map<
    string,
    { verified: boolean; secret: string; customers: Map<string, string>; windowMs: number }
  >;
  reviewConsents: Map<string, { fingerprint: string; record: ReviewConsent }>;
  /** The `privacy_requests` table, each with its `privacy_cases` row. */
  privacyRequests: (Omit<PrivacyRecord["filed"][number], "answer"> & {
    business: string;
    fingerprint: string;
    expires_at: string;
    about?: string;
    case?: PrivacyCaseRow;
  })[];
  reviewSuspensions: ReviewSuspensionRow[];
  reviewIncidents: ReviewIncidentRow[];
  /** What the monitor says deserves a look. The rules are the database's. */
  reviewAdvisories: ReviewAdvisory[];
  reviewLinks: {
    issued_at: string;
    actionId?: string;
    approver?: string;
    /** A handoff was withheld because the customer was asked already. */
    duplicate?: boolean;
    handoff?: { business: string; fingerprint: string; at: string; provider?: string };
    reservation?: Pick<Extract<ReviewPlace, { step: "reserve" }>, "receipt"> & {
      scheduled_at: string;
      verified_at: string;
      released?: string;
    };
    approval: string | null;
    locationId: string;
    transactionId: string;
    token: string;
    form: string;
    zone: string | null;
    day: string | null;
  }[];
  /** Where each page task's page is, with the location it belongs to. */
  promptPages: (PromptPage & { location_id: string })[];
  /** Every location's line: the key its site carries, and the last day it answered a check. */
  visitLines: Map<string, { key: string; key_made_at: string; checked_on: string | null }>;
  /** The visits counted. No entry is a visit: each is how many, for a day, assistant and page. */
  visits: {
    location_id: string;
    day: string;
    assistant: VisitAssistant;
    path: string;
    count: number;
  }[];
  /** Every alert, with what keeps one thing from being raised twice beside what is sent. */
  alerts: (Alert & {
    subject: string;
    sample_data: boolean;
    /** When the owners were emailed that it was raised, and that it ended. */
    told_at: string | null;
    cleared_told_at: string | null;
  })[];
  /**
   * The `action_kind_terms` table: the allowance a kind of action takes from, and how many days
   * what it replaced may be kept. A test changes a kind's terms to stand for a real kind.
   */
  actionKindTerms: Map<
    string,
    { allowance: string | null; keeps_seen_days: number | null; can_take_back?: boolean }
  >;
  /** The sample account's made-up listings, keyed `connection:external`. */
  sampleLines: Map<string, string>;
  connections: Connection[];
  /** What the worker keeps about a connection and no member is sent. */
  connectionHealth: Map<
    string,
    {
      failed_days: number;
      last_failed_on: string | null;
      told_at: string | null;
      reminded_at: string | null;
    }
  >;
  /** The `connection_kind_allowances` table: the allowance a kind of connection needs. */
  connectionKindAllowances: Map<string, string>;
  /** Each connection's sign-in as it was sealed, by connection. Only the worker reads it. */
  connectionSecrets: Map<string, string>;
  /** The location each connection was made from, until its first sync matches it there. */
  connectionsFrom: Map<string, string>;
  /**
   * The `answer_subdomains` table: each answer subdomain's name, target and what the worker
   * found. Its connection's standing is read from `connections`. `released_at` is when its name
   * was let go, at the end of its removal.
   */
  answerSubdomains: (Omit<
    KeptAnswerSubdomain,
    "connected_at" | "status" | "paused_at" | "removal_reason" | "removed_at"
  > & { released_at: string | null })[];
  /**
   * The `review_request_settings` table: each location's review requests, with the name of its
   * receipt address. Their connection's standing is read from `connections`.
   */
  reviewRequests: Omit<
    KeptReviewRequests,
    "connected_by_email" | "connected_at" | "status" | "paused_at"
  >[];
  /** The `receipt_senders` table: who sends receipts to each location, and whether confirmed. */
  receiptSenders: (ReceiptSender & { organization_id: string; untold: boolean })[];
  /**
   * The `customer_contacts` table, with the full address that only the worker reads beside what
   * anyone else is sent.
   */
  customerContacts: (CustomerContact & {
    organization_id: string;
    location_id: string;
    address: string;
  })[];
  /** The `receipt_drops` table: how many receipts were dropped, by location, day and reason. */
  receiptDrops: {
    location_id: string;
    organization_id: string;
    day: string;
    reason: ReceiptDrop;
    count: number;
  }[];
  /** The `hosted_pages` table: every page served on an answer subdomain, and taken back. */
  hostedPages: HostedPage[];
  /** The `hosted_page_fetches` table: a count for a page, a day and a fetcher. */
  pageFetches: {
    hosted_page_id: string;
    location_id: string;
    day: string;
    fetcher: PageFetcher;
    count: number;
  }[];
  /** The `site_fetches` table: a count for a location, a day, a fetcher and a page. */
  siteFetches: (FetchCount & { location_id: string; sample_data: boolean })[];
  /** The `analytics_visits` table: a count for a location, a day, an assistant and a page. */
  analyticsVisits: (AnalyticsVisitCount & { location_id: string; sample_data: boolean })[];
  /** The last day each Cloudflare or Analytics match was read through, keyed `connection:location`. */
  fetchReads: Map<string, string>;
  /** When each answer subdomain's owners were last told it was paused, by connection. */
  pauseTold: Map<string, string>;
  /**
   * The `allowance_kinds` table: each kind, and whether it is counted. It starts as the kinds
   * this build lists. A test adds one to stand for a kind a migration made before the Worker
   * that knows it was deployed.
   */
  allowanceKinds: Map<string, boolean>;
  limitChangeNotices: LimitChangeNotice[];
  priceChanges: PriceChange[];
  priceChangeNotices: PriceChangeNotice[];
  /** Prices a plan was sold at before its present ones, newest first. */
  pastPrices: (PriceVersion & { plan_key: string })[];
  /** What the worker has kept of each organization's subscription, by organization ID. */
  subscriptions: Map<string, SubscriptionRecord>;
  /** The `closings` table: each ask to close, with the fingerprint of the owner's email. */
  closings: (Closing & { fingerprint: string; working_since: string | null })[];
  /** The subscription each organization's owners were last thanked for starting. */
  welcomed: Map<string, string>;
}

export interface MemoryAudit extends AuditJob {
  token: string;
  parts: Record<string, AuditPart>;
  error: string | null;
  created_at: string;
  expires_at: string;
}

const COUNTS = [
  "calls",
  "input_tokens",
  "cached_input_tokens",
  "output_tokens",
  "searches",
] as const;

/** The month (`YYYY-MM`) a moment falls in, in a time zone. */
function monthIn(timeZone: string, at: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date(at));
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}`;
}

/** The month (`YYYY-MM`) `count` months before another. */
function monthsBefore(month: string, count: number): string {
  const [year = 0, number = 1] = month.split("-").map(Number);
  const total = year * 12 + (number - 1) - count;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

export function createMemoryDb(): MemoryDb {
  return {
    accounts: [],
    operators: new Set(),
    testAccounts: new Set(),
    usage: [],
    organizations: [],
    memberships: [],
    terms: new Map(),
    merchantSetups: new Map(),
    verifiedContacts: new Map(),
    businessReviews: new Map(),
    locations: [],
    queries: [],
    scans: [],
    results: [],
    recommendations: [],
    emails: new Map(),
    requestedBy: new Set(),
    audits: [],
    plans: [],
    siteChecks: new Map(),
    citedPages: new Map(),
    planPrices: new Map(),
    pastPrices: [],
    priceChanges: [],
    limitChanges: [],
    allowanceUse: new Map(),
    actions: [],
    standingPermissions: [],
    invitations: [],
    joinedAt: new Map(),
    drafts: [],
    listings: [],
    reviewSuspensions: [],
    reviewIncidents: [],
    reviewAdvisories: [],
    reviewLinks: [],
    reviewChoices: new Map(),
    reviewAddresses: new Map(),
    marketingStops: new Map(),
    marketingRoutes: new Map(),
    businessReviewStops: new Set(),
    reviewConsents: new Map(),
    privacyRequests: [],
    promptPages: [],
    visitLines: new Map(),
    visits: [],
    alerts: [],
    actionKindTerms: new Map([
      ["sample", { allowance: null, keeps_seen_days: 30 }],
      ["wordpress_details", { allowance: "wordpress", keeps_seen_days: null }],
      ["wordpress_page", { allowance: "wordpress", keeps_seen_days: null }],
      ["hosted_page", { allowance: "hosted_pages", keeps_seen_days: null }],
      [
        "review_request",
        { allowance: "review_requests", keeps_seen_days: null, can_take_back: false },
      ],
    ]),
    sampleLines: new Map(),
    connections: [],
    connectionHealth: new Map(),
    // As the migrations leave it: a kind with an allowance it needs.
    connectionKindAllowances: new Map(
      Object.entries(CONNECTION_KIND_ALLOWANCES).filter(
        (entry): entry is [string, string] => entry[1] !== null,
      ),
    ),
    connectionSecrets: new Map(),
    connectionsFrom: new Map(),
    siteFetches: [],
    analyticsVisits: [],
    fetchReads: new Map(),
    answerSubdomains: [],
    reviewRequests: [],
    receiptSenders: [],
    customerContacts: [],
    receiptDrops: [],
    askedAddresses: [],
    optedOutAddresses: [],
    stoppedAddresses: [],
    foundAnswers: [],
    foundAnswered: new Set(),
    foundCounts: new Map(),
    hostedPages: [],
    pageFetches: [],
    pauseTold: new Map(),
    allowanceKinds: new Map(
      Object.entries(ALLOWANCE_KINDS).map(([key, kind]) => [key, kind.counted]),
    ),
    limitChangeNotices: [],
    priceChangeNotices: [],
    subscriptions: new Map(),
    welcomed: new Map(),
    closings: [],
  };
}

/** A one-way fingerprint of an email address, as `email_fingerprint()` makes it. */
async function fingerprintOf(email: string): Promise<string> {
  const bytes = new TextEncoder().encode(email.trim().toLowerCase());
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

let clock = Date.parse("2026-10-01T00:00:00Z");
/** Strictly increasing, so "latest" is well defined even within one millisecond. */
const timestamp = () => new Date(clock++).toISOString();

/** Roomier than the database's defaults, so tests that are not about limits never meet one. */
export const DEFAULT_LIMITS = {
  max_locations: 10,
  max_queries_per_location: 20,
  max_manual_scans_per_month: 50,
  scan_every_days: 1,
  surfaces: null,
  emails_report: true,
  allowances: {},
};

/**
 * Mirrors `check_allowances()`: a set may name only kinds the database has, each with a value it
 * takes. Those are the kinds in `db.allowanceKinds`, which can be more than this build lists.
 */
function requireAllowances(db: MemoryDb, allowances: Record<string, unknown>) {
  const kinds = Object.fromEntries(
    [...db.allowanceKinds].map(([key, counted]) => [key, { counted, name: key }]),
  );
  const [message] = Object.values(allowanceErrors(allowances, kinds));
  if (message) throw new StoreError("limit", message);
}

/** Mirrors `test_allowances()`: every kind the database has, with room to exercise it. */
const testAllowances = (db: MemoryDb): Allowances =>
  Object.fromEntries([...db.allowanceKinds].map(([key, counted]) => [key, counted ? 1000 : true]));

/** `userId: null` is the worker's view: no filtering. */
/** An answer subdomain with its connection's standing, as the store returns one. */
function keptAnswerSubdomain(
  { released_at: _released, ...kept }: MemoryDb["answerSubdomains"][number],
  connection: Connection,
): KeptAnswerSubdomain {
  return {
    ...kept,
    connected_at: connection.connected_at,
    status: connection.status,
    paused_at: connection.paused_at,
    removal_reason: connection.removal_reason,
    removed_at: connection.removed_at,
  };
}

/** Review requests with their connection's standing, as the store returns them. */
function keptReviewRequests(
  kept: MemoryDb["reviewRequests"][number],
  connection: Connection,
): KeptReviewRequests {
  return {
    ...kept,
    connected_by_email: connection.connected_by_email,
    connected_at: connection.connected_at,
    status: connection.status,
    paused_at: connection.paused_at,
  };
}

/** Mirrors new_receipt_address(): 32 random hex digits. */
const newReceiptAddress = () => crypto.randomUUID().replaceAll("-", "");

export function memoryStore(db: MemoryDb, userId: string | null): Store {
  /** Membership: what every write is checked against. */
  const seesOrg = (organizationId: string) =>
    userId === null ||
    db.memberships.some((m) => m.organization_id === organizationId && m.user_id === userId);
  /** Mirrors the operator's select policies: reads everything, and that is all. */
  const isOperator = userId !== null && db.operators.has(userId);
  const readsOrg = (organizationId: string) => isOperator || seesOrg(organizationId);
  /** An action as a member is sent it: without the worker's own bookkeeping. */
  const sentAction = (kept: MemoryDb["actions"][number]): Action => {
    const {
      subject: _subject,
      basis: _basis,
      attempts: _attempts,
      carrying_since: _since,
      told_at: _told,
      waiting_told_at: _waitingTold,
      recommendation_id: _task,
      seen_until: _until,
      allowance_month: _month,
      contact_id: _contact,
      not_before: _notBefore,
      ...action
    } = kept;
    return { ...action, due_at: dueOf(kept) };
  };
  /** Mirrors set_action_due_at(): when an approved action with a set time is due, else null. */
  const dueOf = (action: MemoryDb["actions"][number]): string | null => {
    if (action.not_before === null || action.status !== "approved" || !action.approved_at) {
      return null;
    }
    if (action.subject.startsWith("invitation:")) return action.not_before;
    const zone = db.locations.find((l) => l.id === action.location_id)?.time_zone ?? "UTC";
    return nextSameTime(action.not_before, action.approved_at, zone);
  };
  const thisMonth = () => (db.now ?? new Date().toISOString()).slice(0, 7);
  /** Mirrors claim_allowance(): the month's number is the plan's for each location it covers. */
  const takeAllowance = (organizationId: string, kind: string, amount: number) => {
    const organization = db.organizations.find((o) => o.id === organizationId);
    if (!organization) return null;
    const allowance = organization.allowances[kind];
    if (allowance === undefined) return { claimed: false, allowed: 0, used: 0 };
    if (allowance === true) return { claimed: true, allowed: null, used: 0 };
    const most = allowedEachMonth(allowance, organization.max_locations);
    const key = `${organizationId}:${kind}:${thisMonth()}`;
    const soFar = db.allowanceUse.get(key) ?? 0;
    if (soFar + amount > most) return { claimed: false, allowed: most, used: soFar };
    db.allowanceUse.set(key, soFar + amount);
    return { claimed: true, allowed: most, used: soFar + amount };
  };
  /** Mirrors the room check the action functions make: no allowance needed, or room this month. */
  const hasRoom = (locationId: string, kind: string) => {
    const needed = db.actionKindTerms.get(kind)?.allowance;
    if (!needed) return true;
    const organization = db.organizations.find(
      (o) => o.id === db.locations.find((l) => l.id === locationId)?.organization_id,
    );
    const allowance = organization?.allowances[needed];
    if (!organization || allowance === undefined) return false;
    if (allowance === true) return true;
    const used = db.allowanceUse.get(`${organization.id}:${needed}:${thisMonth()}`) ?? 0;
    return used < allowedEachMonth(allowance, organization.max_locations);
  };
  const NO_ROOM = "Your plan has no more of these this month.";
  const NO_DRAFTS = "Your plan has no more drafts this month.";
  const MOST_LISTINGS = 50;
  const sentDraft = ({
    attempts: _attempts,
    writing_since: _since,
    allowance_month: _month,
    model: _model,
    ...draft
  }: MemoryDb["drafts"][number]): Draft => draft;
  const organizationOf = (locationId: string) =>
    db.organizations.find(
      (o) => o.id === db.locations.find((l) => l.id === locationId)?.organization_id,
    );
  /** Whether an owner has asked for the organization to be closed. */
  const closing = (organizationId: string) =>
    db.closings.some((asked) => asked.organization_id === organizationId);
  /** Whether an address bounced hard or complained, which no organization asks again. */
  const stopped = (fingerprint: string) =>
    db.stoppedAddresses.some((kept) => kept.fingerprint === fingerprint);
  const nowIso = () => db.now ?? new Date().toISOString();
  const invitationDay = (timeZone: string) =>
    new Date(nowIso()).toLocaleDateString("sv-SE", { timeZone });
  const holdActive = (scheduledAt: string) =>
    Date.parse(nowIso()) < Date.parse(scheduledAt) + 15 * 60_000;
  type Link = MemoryDb["reviewLinks"][number];
  const reviewLink = (id: string) => db.reviewLinks.find((r) => r.actionId === id);
  const eligibleReview = async (r: Link) => {
    const l = db.locations.find((l) => l.id === r.locationId);
    const org = organizationOf(r.locationId);
    return (
      l &&
      org?.is_test &&
      !closing(org.id) &&
      org.allowances.review_requests &&
      !l.paused_by_plan &&
      l.country_code === "US" &&
      l.region === "NC" &&
      l.time_zone === r.zone &&
      r.approval === db.businessReviews.get(l.id)?.revision &&
      db.listings.some(
        (s) => s.location_id === l.id && s.site === "google.com" && s.url === r.form,
      ) &&
      (await memoryStore(db, null).merchantRenewal(l.id))?.state === "current" &&
      !suspensions.suspended(l.id, r.issued_at) &&
      r.reservation &&
      !r.reservation.released &&
      db.reviewConsents.get(r.token)?.record.outcome === "sample_unsent"
    );
  };
  /** Mirrors forget_masked_contact(): the masked address goes from the history with its contact. */
  const forgetContacts = (gone: (contact: MemoryDb["customerContacts"][number]) => boolean) => {
    const dropped = db.customerContacts.filter(gone);
    db.customerContacts = db.customerContacts.filter((contact) => !dropped.includes(contact));
    for (const action of db.actions) {
      const contact = dropped.find((c) => action.subject === `contact:${c.id}`);
      if (!contact) continue;
      action.summary = action.summary.replace(contact.masked, "a customer");
      action.contact_id = null;
    }
    return dropped.length;
  };
  /** Mirrors forget_asked_contact(): done, declined and lapsed need the customer no more. */
  const forgetAsked = (action: MemoryDb["actions"][number]) => {
    if (action.contact_id) forgetContacts((contact) => contact.id === action.contact_id);
  };
  /** Mirrors end_sample_reviews(), and what stop_review_requests() deletes. */
  const stopReviews = (
    at: (locationId: string) => boolean,
    why: "turned_off" | "suspended" = "turned_off",
  ) => {
    for (const link of db.reviewLinks) {
      const a = db.actions.find((a) => a.id === link.actionId);
      if (!at(link.locationId) || (a?.status !== "proposed" && a?.status !== "approved")) continue;
      releaseReview(link, "fail");
      a.lapse_reason = why;
    }
    for (const [receipt, kept] of db.reviewAddresses)
      if (at(kept.location)) db.reviewAddresses.delete(receipt);
  };
  /** Mirrors lapse_suspended_reviews(), for the older requests made from receipts. */
  const suspendAction = (action: MemoryDb["actions"][number]) => {
    const now = nowIso();
    const carried = action.carrying_since;
    if (carried && Date.parse(carried) >= Date.parse(now) - 10 * 60_000) return;
    const organizationId = organizationOf(action.location_id)?.id;
    if (action.allowance_month && organizationId) {
      const key = `${organizationId}:${REVIEW_REQUESTS_ALLOWANCE}:${action.allowance_month}`;
      db.allowanceUse.set(key, Math.max((db.allowanceUse.get(key) ?? 0) - 1, 0));
    }
    Object.assign(action, {
      status: "lapsed",
      lapsed_at: now,
      lapse_reason: "suspended",
      carrying_since: null,
      allowance_month: null,
    });
  };
  const suspensions = reviewSuspensions(db, {
    now: () => nowIso(),
    end: (at) => {
      stopReviews(at, "suspended");
      for (const action of db.actions)
        if (
          at(action.location_id) &&
          action.kind === "review_request" &&
          (action.status === "proposed" || action.status === "approved")
        )
          suspendAction(action);
      forgetContacts((contact) => at(contact.location_id));
    },
  });
  /** Mirrors end_retired_reviews(). */
  const retireReview = (locationId: string) => {
    for (const link of db.reviewLinks)
      if (link.locationId === locationId) releaseReview(link, "fail");
    for (const [receipt, kept] of db.reviewAddresses)
      if (kept.location === locationId) db.reviewAddresses.delete(receipt);
  };
  /** Mirrors reviews_turned_off(). */
  const reviewsTurnedOff = (locationId: string) => {
    const settings = db.reviewRequests.filter((kept) => kept.location_id === locationId);
    return (
      settings.length > 0 &&
      !settings.some((kept) => {
        const status = db.connections.find((c) => c.id === kept.connection_id)?.status ?? "removed";
        return kept.released_at === null && !["paused", "removing", "removed"].includes(status);
      })
    );
  };
  const releaseReview = (r: Link, reason: "decline" | "expire" | "fail" | "cancel") => {
    if (!r.reservation || r.reservation.released || r.handoff) return;
    r.reservation.released = reason;
    db.reviewAddresses.delete(r.reservation.receipt);
    const record = db.reviewConsents.get(r.token)?.record;
    if (record) {
      record.outcome = reason;
      if (reason === "cancel") record.withdrawn_at = nowIso();
    }
    const a = db.actions.find((a) => a.id === r.actionId);
    if (a && (a.status === "proposed" || a.status === "approved"))
      Object.assign(a, {
        status: "lapsed",
        lapsed_at: nowIso(),
        lapse_reason: reason === "expire" ? "expired" : "out_of_date",
      });
  };
  const enforceMarketingStop = (business: string) => {
    const now = Date.parse(nowIso());
    let suspended = false;
    for (const stop of db.marketingStops.values()) {
      if (stop.business !== business || stop.state === "completed") continue;
      if (stop.due <= now) stop.state = "failed";
      if (stop.state === "failed") suspended = true;
    }
    if (!suspended) return false;
    for (const [id, review] of db.businessReviews) {
      if (review.businessKey !== business || !organizationOf(id)?.is_test) continue;
      db.businessReviews.delete(id);
      for (const link of db.reviewLinks) {
        if (link.locationId === id) releaseReview(link, "fail");
      }
    }
    return true;
  };
  const cancelChoices = (match: (c: MailChoice) => boolean) => {
    for (const [id, c] of db.reviewChoices) {
      if (!match(c)) continue;
      c.cancelled = true;
      db.reviewAddresses.delete(id);
      const link = db.reviewLinks.find((r) => r.token === c.token && r.reservation?.receipt === id);
      if (link) releaseReview(link, "cancel");
    }
  };
  const privacy = privacyCases(db, {
    now: nowIso,
    withdraw: (receipt) => cancelChoices((c) => c === db.reviewChoices.get(receipt)),
    stopped: ({ business, fingerprint }) =>
      db.businessReviewStops.has(`${business}:${fingerprint}`) ||
      db.optedOutAddresses.some(
        (o) =>
          o.fingerprint === fingerprint &&
          db.locations.some(
            (l) =>
              l.organization_id === o.organization_id &&
              db.businessReviews.get(l.id)?.businessKey === business,
          ),
      ),
  });
  const incidents = reviewIncidents(db, {
    now: nowIso,
    suspend: () => {
      const { suspension } =
        suspensions.step({ step: "suspend", scope: "service", reason: "incident" }) ?? {};
      if (!suspension) throw new Error("Not suspended");
      return suspension.id;
    },
    suspended: (locationId) => suspensions.suspended(locationId),
    stopped: ({ org, business, fingerprint }) =>
      stopped(fingerprint) ||
      db.businessReviewStops.has(`${business}:${fingerprint}`) ||
      db.optedOutAddresses.some((o) => o.organization_id === org && o.fingerprint === fingerprint),
    privacy: () => privacy.attention(),
  });
  const reviewPool = (id: string, reservedFor?: string) => {
    const loc = db.locations.find((l) => l.id === id);
    const org = db.organizations.find((o) => o.id === loc?.organization_id);
    if (!loc?.time_zone || !org?.is_test || closing(org.id)) return null;
    // Convert tomorrow's wall clock with the offset at delivery, even across DST.
    const wall = Date.parse(`${invitationDay(loc.time_zone)}T10:00:00Z`) + 86400000;
    let instant = wall;
    for (let i = 0; i < 2; i++) {
      const local = new Date(instant).toLocaleString("sv-SE", { timeZone: loc.time_zone });
      instant += wall - Date.parse(local.replace(" ", "T") + "Z");
    }
    const scheduled_at = reservedFor ?? new Date(instant).toISOString();
    const month = scheduled_at.slice(0, 7);
    const held = db.reviewLinks.flatMap((r) => {
      const slot = r.reservation;
      const outcome = db.actions.find((a) => a.id === r.actionId)?.review_delivery;
      return slot &&
        !slot.released &&
        slot.scheduled_at.startsWith(month) &&
        (r.handoff
          ? outcome === "delivered" ||
            ((outcome === "accepted" || outcome === "unknown") &&
              Date.parse(nowIso()) < Date.parse(r.handoff.at) + 86400000)
          : holdActive(slot.scheduled_at)) &&
        db.locations.some((l) => l.id === r.locationId && l.organization_id === org.id)
        ? [{ ...slot, used: outcome === "delivered" }]
        : [];
    });
    const daily = held.filter(
      (r) => r.scheduled_at.slice(0, 10) === scheduled_at.slice(0, 10),
    ).length;
    const allowance = org.allowances.review_requests;
    const limit = allowance === true ? 100 : allowedEachMonth(allowance ?? 0, org.max_locations);
    const spent = db.allowanceUse.get(`${org.id}:review_requests:${month}`) ?? 0;
    const available = Math.min(
      10 - daily,
      Math.min(100, limit) - spent - held.filter((s) => !s.used).length,
    );
    const remaining = Math.max(0, available);
    return {
      overbooked: available < 0,
      scheduled_at,
      month: month + "-01",
      remaining,
      owner_notice: !remaining && ownsOrg(org.id),
    };
  };
  const inDays = (from: string, days: number) =>
    new Date(Date.parse(from) + days * 86_400_000).toISOString();
  /** Mirrors has_org_role(org, owner): an owner, of an organization not being closed. */
  const ownsOrg = (organizationId: string) =>
    userId !== null &&
    !closing(organizationId) &&
    db.memberships.some(
      (m) => m.organization_id === organizationId && m.user_id === userId && m.role === "owner",
    );
  /** Mirrors my_address(). */
  const myAddress = () =>
    userId === null ? null : (db.emails.get(userId)?.trim().toLowerCase() ?? null);
  const joinedAt = (m: MemoryDb["memberships"][number]) =>
    db.joinedAt.get(`${m.organization_id}:${m.user_id}`) ??
    db.organizations.find((o) => o.id === m.organization_id)?.created_at ??
    nowIso();
  /** Mirrors keep_an_owner(). */
  const keepAnOwner = (organizationId: string, losing: string) => {
    const owners = db.memberships.filter(
      (m) => m.organization_id === organizationId && m.role === "owner",
    );
    if (owners.some((m) => m.user_id === losing) && owners.length === 1) {
      throw new StoreError(
        "limit",
        "An organization needs an owner. Make someone else an owner first.",
      );
    }
  };
  /** Mirrors room_to_invite(). */
  const roomToInvite = (organizationId: string) => {
    const now = nowIso();
    const waiting = db.invitations.filter(
      (i) => i.organization_id === organizationId && i.ended_at === null && i.expires_at > now,
    ).length;
    if (waiting >= MOST_INVITATIONS_WAITING) {
      throw new StoreError("limit", "Twenty invitations are waiting already. Cancel one first.");
    }
  };
  const removeMembership = (organizationId: string, member: string) => {
    const before = db.memberships.length;
    db.memberships = db.memberships.filter(
      (m) => !(m.organization_id === organizationId && m.user_id === member),
    );
    return db.memberships.length < before;
  };
  /**
   * Mirrors organization_held(): the organization is being closed, or an action was done 36 hours
   * ago and its owners still not told.
   */
  const organizationHeld = (organizationId: string) => {
    // Nothing more is carried out for one being closed, as organization_held() has it.
    if (closing(organizationId)) return true;
    const organization = db.organizations.find((o) => o.id === organizationId);
    if (!organization || organization.is_test) return false;
    const before = new Date(
      Date.parse(db.now ?? new Date().toISOString()) - NOTICE_HOLD_HOURS * 3_600_000,
    ).toISOString();
    return db.actions.some(
      (action) =>
        action.status === "done" &&
        action.told_at === null &&
        action.done_at !== null &&
        action.done_at < before &&
        db.locations.find((l) => l.id === action.location_id)?.organization_id === organizationId,
    );
  };
  /** Whether one for the same thing is waiting or on its way, as the unique index has it. */
  const openFor = (locationId: string, kind: string, subject: string) =>
    db.actions.some(
      (action) =>
        action.location_id === locationId &&
        action.kind === kind &&
        action.subject === subject &&
        (action.status === "proposed" || action.status === "approved"),
    );
  /** The day what a new action replaces may no longer be kept, by its kind's terms. */
  const seenUntil = (action: NewAction, now: string) => {
    const days = db.actionKindTerms.get(action.kind)?.keeps_seen_days ?? null;
    return action.seen !== null && days !== null
      ? new Date(Date.parse(now) + days * 86_400_000).toISOString()
      : null;
  };
  /** A new proposal, waiting its fourteen days from `now`. */
  const newAction = (
    action: NewAction | MemoryDb["actions"][number],
    now: string,
  ): MemoryDb["actions"][number] => ({
    id: crypto.randomUUID(),
    location_id: action.location_id,
    kind: action.kind,
    connection_id: action.connection_id,
    subject: action.subject,
    basis: action.basis,
    summary: action.summary,
    seen: action.seen,
    proposed_text: action.proposed_text,
    written_by: action.written_by,
    status: "proposed",
    proposed_at: now,
    lapses_at: new Date(Date.parse(now) + 14 * 86_400_000).toISOString(),
    approved_by_email: null,
    approved_at: null,
    approved_text: null,
    declined_by_email: null,
    declined_at: null,
    decline_reason: null,
    done_at: null,
    failed_at: null,
    failure: null,
    lapsed_at: null,
    lapse_reason: null,
    retry_of: null,
    takes_back: null,
    approved_under: null,
    approved_under_by_email: null,
    approved_under_at: null,
    always_asks: action.always_asks ?? false,
    attempts: 0,
    carrying_since: null,
    told_at: null,
    waiting_told_at: null,
    recommendation_id: action.recommendation_id ?? null,
    // Asked for again, what it replaces may be kept no longer than the first one's could.
    seen_dropped_at: "seen_until" in action ? action.seen_dropped_at : null,
    seen_until: "seen_until" in action ? action.seen_until : seenUntil(action, now),
    allowance_month: null,
    due_at: null,
    contact_id: "contact_id" in action ? action.contact_id : null,
    not_before: "not_before" in action ? action.not_before : null,
  });
  /** The standing permission current for an organization and a kind, if one is. */
  const currentPermission = (organizationId: string, kind: string) =>
    db.standingPermissions.find(
      (kept) => kept.organization_id === organizationId && kept.kind === kind && !kept.ended_at,
    );
  /** Whether a caller is an owner or admin of an organization not being closed. */
  const ownsOrAdmins = (organizationId: string) =>
    !closing(organizationId) &&
    db.memberships.some(
      (m) =>
        m.organization_id === organizationId &&
        m.user_id === userId &&
        (m.role === "owner" || m.role === "admin"),
    );
  /** Mirrors standing_permission_count(): approved as proposed by a member, done, kept. */
  const permissionCount = (organizationId: string, kind: string) =>
    Math.min(
      db.actions.filter(
        (action) =>
          action.kind === kind &&
          action.status === "done" &&
          action.approved_under === null &&
          action.approved_text === null &&
          action.takes_back === null &&
          !db.actions.some((back) => back.takes_back === action.id) &&
          organizationOf(action.location_id)?.id === organizationId,
      ).length,
      STANDING_PERMISSION_AFTER,
    );
  /** Mirrors return_to_waiting(): back to waiting with fresh days, unless it is under way. */
  const returnToWaiting = (action: MemoryDb["actions"][number]) => {
    const now = db.now ?? new Date().toISOString();
    const stale = new Date(Date.parse(now) - 10 * 60_000).toISOString();
    if (action.status !== "approved" || action.approved_under === null) return;
    if (action.carrying_since !== null && action.carrying_since >= stale) return;
    // What it took from the month is given back, as finish_action() gives it back.
    if (action.allowance_month) {
      const needed = db.actionKindTerms.get(action.kind)?.allowance;
      const key = `${organizationOf(action.location_id)?.id}:${needed}:${action.allowance_month}`;
      db.allowanceUse.set(key, Math.max((db.allowanceUse.get(key) ?? 0) - 1, 0));
    }
    Object.assign(action, {
      status: "proposed",
      approved_at: null,
      approved_under: null,
      approved_under_by_email: null,
      approved_under_at: null,
      // One with a set time keeps the week it may go in.
      lapses_at:
        action.not_before === null
          ? new Date(Date.parse(now) + 14 * 86_400_000).toISOString()
          : action.lapses_at,
      waiting_told_at: null,
      attempts: 0,
      carrying_since: null,
      failure: null,
      allowance_month: null,
    });
  };
  /** Mirrors end_permission(): ends it, and what it approved and is not under way waits again. */
  const endPermission = (
    permission: MemoryDb["standingPermissions"][number],
    reason: StandingPermission["end_reason"],
    byUser: string | null,
    byAction: string | null = null,
  ) => {
    if (permission.ended_at) return;
    Object.assign(permission, {
      ended_at: db.now ?? new Date().toISOString(),
      end_reason: reason,
      ended_by_email: byUser === null ? null : (db.emails.get(byUser) ?? null),
      ended_by_action: byAction,
    });
    for (const action of db.actions.filter((kept) => kept.approved_under === permission.id)) {
      returnToWaiting(action);
    }
  };
  /**
   * Mirrors the end_permissions_off_plan trigger, which ends a permission the moment its
   * organization's allowances stop including it. Here the allowances are written in many places,
   * so it is caught up with before anything that reads a permission.
   */
  const endOffPlan = () => {
    for (const permission of db.standingPermissions.filter((kept) => !kept.ended_at)) {
      const organization = db.organizations.find((o) => o.id === permission.organization_id);
      if (organization?.allowances[STANDING_PERMISSION_ALLOWANCE] === undefined) {
        endPermission(permission, "plan", null);
      }
    }
  };
  const sentPermission = ({
    organization_id: _organization,
    given_told_at: _given,
    ended_told_at: _ended,
    ...permission
  }: MemoryDb["standingPermissions"][number]): StandingPermission => permission;
  /** Mirrors the due and sync rules: working, or broken only by failing, which is still tried. */
  const syncs = (connection: Connection) =>
    connection.status === "working" ||
    (connection.status === "broken" && connection.broken_reason === "failing");
  /** Mirrors allows_connection(): the kind needs no allowance, or the organization has it. */
  const allowsConnection = (organizationId: string, kind: string) => {
    const needed = db.connectionKindAllowances.get(kind);
    const organization = db.organizations.find((o) => o.id === organizationId);
    return needed === undefined || organization?.allowances[needed] !== undefined;
  };
  /** Mirrors fit_connections_to_plan(): pause what is no longer included, bring back what is. */
  const fitConnections = (organizationId: string) => {
    if (!db.organizations.find((o) => o.id === organizationId)?.allowances.review_requests)
      stopReviews((at) => organizationOf(at)?.id === organizationId);
    const now = db.now ?? new Date().toISOString();
    for (const connection of db.connections) {
      if (connection.organization_id !== organizationId) continue;
      const allowed = allowsConnection(organizationId, connection.kind);
      if (!allowed && (connection.status === "working" || connection.status === "broken")) {
        Object.assign(connection, { status: "paused", paused_at: now });
      } else if (allowed && connection.status === "paused") {
        Object.assign(connection, {
          status: connection.broken_reason === null ? "working" : "broken",
          paused_at: null,
        });
      }
    }
  };
  /** Mirrors record_receipt_drop(): one more dropped for the location today (UTC). */
  const countDrop = (locationId: string, reason: ReceiptDrop) => {
    const location = db.locations.find((candidate) => candidate.id === locationId);
    if (!location) return;
    // Today, as the database's own clock says.
    const day = (db.now ?? new Date().toISOString()).slice(0, 10);
    const row = db.receiptDrops.find(
      (candidate) =>
        candidate.location_id === locationId &&
        candidate.day === day &&
        candidate.reason === reason,
    );
    if (row) row.count++;
    else {
      db.receiptDrops.push({
        location_id: locationId,
        organization_id: location.organization_id,
        day,
        reason,
        count: 1,
      });
    }
  };
  /** An owner or admin of the organization, by their own membership. */
  const managesOrg = (organizationId: string) =>
    db.memberships.some(
      (m) => m.organization_id === organizationId && m.user_id === userId && m.role !== "member",
    );
  /** An alert as it is sent: without what the database keeps to tell one thing from another. */
  const sentAlert = ({
    subject: _subject,
    sample_data: _sample,
    told_at: _told,
    cleared_told_at: _clearedTold,
    ...alert
  }: MemoryDb["alerts"][number]): Alert => alert;
  const readableLocation = (id: string) =>
    db.locations.find((location) => location.id === id && readsOrg(location.organization_id));
  const readsLocation = (id: string) => readableLocation(id) !== undefined;
  const visibleLocation = (id: string) =>
    db.locations.find((location) => location.id === id && seesOrg(location.organization_id));
  const seesLocation = (id: string) => visibleLocation(id) !== undefined;
  const limits = (organizationId: string) =>
    db.organizations.find((organization) => organization.id === organizationId) ?? DEFAULT_LIMITS;
  /** The day a visit is counted under: the database's own, in UTC. */
  const today = () => (db.now ?? new Date().toISOString()).slice(0, 10);
  /**
   * Mirrors next_scan_at(), which is next_scan_after() read at now (here `db.now`): the first
   * daily run still to come that takes the location. The run starts at 09:00 UTC, as
   * daily_scan_time() says, and has passed from that moment on. It takes a location due before
   * it: one never scanned, or one whose last scan is the interval less 4 hours old.
   */
  const nextScanAt = (location: StoredLocation): string | null => {
    if (location.paused_by_plan || closing(location.organization_id)) return null;
    if (!db.queries.some((q) => q.location_id === location.id && q.is_active)) return null;
    const hour = 3_600_000;
    const day = 24 * hour;
    const dailyRunHour = 9;
    const earlyHours = 4;
    const now = Date.parse(db.now ?? new Date().toISOString());
    const due =
      location.last_scanned_at === null
        ? Number.NEGATIVE_INFINITY
        : Date.parse(location.last_scanned_at) +
          limits(location.organization_id).scan_every_days * day -
          earlyHours * hour;
    // The first run after whichever is later, now or the due time.
    const runDay = Math.floor((Math.max(now, due) - dailyRunHour * hour) / day) + 1;
    return new Date(runDay * day + dailyRunHour * hour).toISOString();
  };
  /** A location as a read returns it, with its next scan. */
  const shownLocation = (location: StoredLocation): Location => ({
    ...location,
    next_scan_at: nextScanAt(location),
  });
  /**
   * Mirrors counts_visits(): the location a key is the line of, when a visit reported from
   * `host` is one to count for it. Its plan includes visits and covers the location, and the
   * page is on the website the location has on file or on a subdomain of it.
   */
  const lineOf = (key: string, host: string): string | null => {
    const [locationId] = [...db.visitLines].find(([, line]) => line.key === key) ?? [];
    const location = db.locations.find((candidate) => candidate.id === locationId);
    if (!location || location.paused_by_plan) return null;
    const organization = db.organizations.find(({ id }) => id === location.organization_id);
    if (organization?.allowances[VISITS_ALLOWANCE] === undefined) return null;
    const kept = hostOf(location.website);
    const seen = hostOf(host);
    return kept && seen && (seen === kept || seen.endsWith(`.${kept}`)) ? location.id : null;
  };
  /** Mirrors the trigger: only active prompts count, so retiring one makes room. */
  const requireRoomForQuery = (locationId: string) => {
    const organizationId = db.locations.find((l) => l.id === locationId)?.organization_id ?? "";
    const allowed = limits(organizationId).max_queries_per_location;
    const used = db.queries.filter((q) => q.location_id === locationId && q.is_active).length;
    if (used >= allowed) {
      throw new StoreError("limit", `A location can have ${allowed} active prompts.`);
    }
  };
  /** Mirrors the partial unique index: one queued or running scan per location. */
  const inFlight = (locationId: string, exceptId?: string) =>
    db.scans.some(
      (scan) =>
        scan.location_id === locationId &&
        scan.id !== exceptId &&
        (scan.status === "queued" || scan.status === "running"),
    );
  const requireScan = (id: string) => {
    const scan = db.scans.find((candidate) => candidate.id === id);
    if (!scan) throw new StoreError("unexpected", `scan ${id} not found`);
    return scan;
  };

  return {
    async listOrganizations() {
      return db.organizations.filter((organization) => seesOrg(organization.id));
    },

    async getOrganization(id) {
      return db.organizations.find((o) => o.id === id && readsOrg(id)) ?? null;
    },

    async listPlans() {
      const mine = db.organizations
        .filter((organization) => seesOrg(organization.id))
        .map((organization) => organization.plan_key);
      return db.plans
        .filter((plan) => plan.on_sale || isOperator || mine.includes(plan.key))
        .sort((a, b) => a.position - b.position);
    },

    async getManualScansUsed(organizationId) {
      if (!readsOrg(organizationId) || !db.organizations.some((o) => o.id === organizationId)) {
        return null;
      }
      return db.scans.filter(
        (scan) =>
          scan.trigger === "manual" &&
          db.requestedBy.has(scan.id) &&
          db.locations.find((l) => l.id === scan.location_id)?.organization_id === organizationId,
      ).length;
    },

    async listPlanPrices() {
      return (await this.listPlans()).map((plan) => {
        const ids = db.planPrices.get(plan.key);
        const current: PriceVersion | null = ids?.base
          ? {
              price_cents: plan.price_cents,
              extra_location_price_cents: ids.extra ? plan.extra_location_price_cents : null,
              stripe_price_id: ids.base,
              stripe_extra_location_price_id: ids.extra,
              stronger_price_cents: ids.stronger ? plan.stronger_price_cents : null,
              stripe_stronger_price_ids: ids.stronger ?? null,
            }
          : null;
        const past = db.pastPrices
          .filter((version) => version.plan_key === plan.key)
          .map(({ plan_key: _, ...version }) => version);
        return {
          key: plan.key,
          on_sale: plan.on_sale,
          included_locations: plan.included_locations,
          sells_stronger: plan.allowances[STRONGER_MODELS_ALLOWANCE] === true,
          current,
          versions: current ? [current, ...past] : past,
        };
      });
    },

    async getBillingState(organizationId) {
      const owns = db.memberships.some(
        (m) => m.organization_id === organizationId && m.user_id === userId && m.role === "owner",
      );
      const organization = db.organizations.find((o) => o.id === organizationId);
      if (!owns || !organization) return null;
      const kept = db.subscriptions.get(organizationId);
      return {
        organization_id: organization.id,
        is_test: organization.is_test,
        plan_key: organization.plan_key,
        stripe_customer_id: kept?.stripe_customer_id ?? null,
        stripe_subscription_id: kept?.stripe_subscription_id ?? null,
        status: kept?.status ?? null,
      };
    },

    async issueReviewLink(locationId, transactionId) {
      const l = readableLocation(locationId);
      if (!l || !userId || isOperator || closing(l.organization_id)) return null;
      if (suspensions.suspended(locationId))
        throw new StoreError(
          "limit",
          "Nearcited has suspended review requests here, so no new invitation can be made. Your printed code and links you already shared still open the review form.",
        );
      const form = db.listings.find(
        (s) => s.location_id === locationId && s.site === "google.com",
      )?.url;
      if (!form || !isGoogleReviewForm(form)) return null;
      const approval =
        !l.paused_by_plan &&
        l.time_zone &&
        (await memoryStore(db, null).merchantRenewal(locationId))?.state === "current"
          ? (db.businessReviews.get(locationId)?.revision ?? null)
          : null;
      const existing = db.reviewLinks.find(
        (r) => r.locationId === locationId && r.transactionId === transactionId,
      );
      if (existing) return existing.form === form ? existing.token : null;
      const zone = l.time_zone;
      const token = crypto.randomUUID();
      db.reviewLinks.push({
        issued_at: nowIso(),
        approval,
        locationId,
        transactionId,
        token,
        form,
        zone,
        day: zone ? invitationDay(zone) : null,
      });
      return token;
    },
    async openReviewLink(token) {
      const row = db.reviewLinks.find((r) => r.token === token);
      const location = db.locations.find((l) => l.id === row?.locationId);
      if (
        !row ||
        !location ||
        closing(location.organization_id) ||
        !db.listings.some(
          (s) => s.location_id === row.locationId && s.site === "google.com" && s.url === row.form,
        )
      )
        return null;
      const sample =
        row.approval &&
        row.approval === db.businessReviews.get(location.id)?.revision &&
        db.organizations.some((org) => org.id === location.organization_id && org.is_test) &&
        !location.paused_by_plan &&
        location.country_code === "US" &&
        location.region === "NC" &&
        row.zone &&
        location.time_zone === row.zone &&
        row.day === invitationDay(row.zone) &&
        !suspensions.suspended(location.id, row.issued_at) &&
        !incidents.paused(location.id) &&
        (await memoryStore(db, null).merchantRenewal(location.id))?.state === "current";
      return {
        ...(sample && row.zone && row.day
          ? {
              sample_offer: {
                business: location.name,
                location_id: location.id,
                zone: row.zone,
                transaction_day: row.day,
              },
            }
          : {}),
        form: row.form,
        expired: row.zone !== null && row.day !== null && invitationDay(row.zone) > row.day,
      };
    },
    async reviewCapacity(id) {
      if (!userId || isOperator || !readableLocation(id)) return null;
      const pool = reviewPool(id);
      if (!pool) return null;
      const dates = new Set(
        db.reviewLinks.flatMap((r) => {
          const slot = r.reservation;
          return r.locationId === id &&
            slot &&
            !slot.released &&
            Date.parse(slot.scheduled_at) > Date.parse(nowIso()) &&
            db.actions.some((a) => a.id === r.actionId && a.status === "proposed")
            ? [slot.scheduled_at]
            : [];
        }),
      );
      return {
        scheduled_at: pool.scheduled_at,
        month: pool.month,
        remaining: pool.remaining,
        owner_notice: pool.owner_notice,
        waiting: [...dates].sort().map((scheduled_at) => ({
          scheduled_at,
          remaining: reviewPool(id, scheduled_at)?.remaining ?? 0,
        })),
      };
    },
    async reviewConsent(token, fingerprint) {
      if (userId !== null) throw new Error("Worker only");
      const item = db.reviewConsents.get(token);
      if (
        !item ||
        item.fingerprint !== fingerprint ||
        Date.parse(item.record.expires_at) <= Date.parse(nowIso())
      )
        return null;
      return { ...item.record };
    },
    // Mirrors privacy_center(), but keeps one review a location and never ends one on an edit.
    // What depends on a location's earlier reviews is tested against the function itself.
    async privacyCenter(fingerprint, place, change) {
      if (userId !== null) throw new Error("Worker only");
      const verified = [...db.businessReviews].flatMap(([id, review]) => {
        const location = db.locations.find((l) => l.id === id);
        return location && review.status === "verified" && organizationOf(id)?.is_test
          ? [{ location, ...review }]
          : [];
      });
      const named =
        "receipt" in place
          ? [db.reviewChoices.get(place.receipt)?.business]
          : verified
              .filter((v) => hostOf(v.location.website) === place.website)
              .map((v) => v.businessKey);
      const [business, ...others] = new Set(named);
      if (!business || others.length) return null;
      const at = verified.filter((v) => v.businessKey === business);
      const orgs = new Set(at.map((v) => v.location.organization_id));
      const identity = `${business}:${fingerprint}`;
      const mine = (c: MailChoice) => c.business === business && c.fingerprint === fingerprint;
      const receipts = () =>
        [...db.reviewChoices].flatMap(([receipt, c]) => (mine(c) ? [receipt] : []));
      const legacy = (o: { organization_id: string; fingerprint: string }) =>
        orgs.has(o.organization_id) && o.fingerprint === fingerprint;
      const isStopped = () =>
        db.businessReviewStops.has(identity) || db.optedOutAddresses.some(legacy);
      const file = (
        kind: PrivacyRecord["filed"][number]["kind"],
        subject: "visit" | "declarations" | "choice" | null = null,
        about?: string,
      ) => {
        const expires = new Date(nowIso());
        expires.setUTCFullYear(expires.getUTCFullYear() + 3);
        const row: MemoryDb["privacyRequests"][number] = {
          id: crypto.randomUUID(),
          business,
          fingerprint,
          kind,
          subject,
          received_at: nowIso(),
          expires_at: expires.toISOString(),
          ...(about && { about }),
          ...(kind !== "resubscribe" && {
            case: openPrivacyCase(kind, nowIso(), about ? [about] : receipts()),
          }),
        };
        privacy.trace(row);
        db.privacyRequests.push(row);
      };
      const filed = () =>
        db.privacyRequests.filter(
          (r) =>
            r.business === business && r.fingerprint === fingerprint && r.expires_at > nowIso(),
        );
      if (change?.step === "cancel") {
        const choice = db.reviewChoices.get(change.receipt);
        if (choice && mine(choice)) cancelChoices((c) => c === choice);
      } else if (change?.step === "stop") {
        db.businessReviewStops.add(identity);
        cancelChoices(mine);
      } else if (change?.step === "resubscribe") {
        const wider = db.optedOutAddresses
          .filter(legacy)
          .some((o) =>
            db.locations.some(
              (l) =>
                l.organization_id === o.organization_id && !at.some((v) => v.location.id === l.id),
            ),
          );
        if (!wider && isStopped()) {
          cancelChoices(mine);
          db.businessReviewStops.delete(identity);
          db.optedOutAddresses = db.optedOutAddresses.filter((o) => !legacy(o));
          file("resubscribe");
        }
      } else if (change?.step === "appeal") {
        const row = filed().find((r) => r.id === change.request);
        if (row) privacy.appeal(row);
      } else if (change) {
        const subject = change.step === "correction" ? change.subject : null;
        const about = change.step === "correction" ? change.receipt : undefined;
        const recent = filed().some(
          (r) =>
            r.kind === change.step &&
            r.subject === subject &&
            Date.parse(r.received_at) > Date.parse(nowIso()) - 86400000 &&
            privacy.asked(r, about, receipts()),
        );
        if (!recent && (!about || receipts().includes(about))) file(change.step, subject, about);
      }
      return {
        business:
          (
            at.find((v) =>
              "receipt" in place
                ? db.reviewLinks.some(
                    (l) =>
                      l.locationId === v.location.id &&
                      l.token === db.reviewChoices.get(place.receipt)?.token,
                  )
                : hostOf(v.location.website) === place.website,
            ) ?? at[0]
          )?.location.name ?? null,
        stopped: isStopped(),
        requests: [...db.reviewChoices].flatMap(([receipt, choice]) => {
          if (!mine(choice)) return [];
          const link = db.reviewLinks.find((l) => l.token === choice.token);
          const slot = link?.reservation?.receipt === receipt ? link.reservation : undefined;
          const evidence = slot && db.reviewConsents.get(choice.token)?.record;
          return [
            {
              receipt,
              consent_at: evidence?.consent_at ?? null,
              status:
                evidence?.outcome ??
                (choice.cancelled ? "cancel" : link ? ("unverified" as const) : ("ended" as const)),
              cancellable:
                !choice.cancelled &&
                link !== undefined &&
                (slot
                  ? !slot.released && !link.handoff && holdActive(slot.scheduled_at)
                  : !link.reservation && !!link.zone && invitationDay(link.zone) === link.day),
            },
          ];
        }),
        filed: filed().map((row) => ({
          id: row.id,
          kind: row.kind,
          subject: row.subject,
          received_at: row.received_at,
          answer: privacy.answer(row),
        })),
      };
    },
    async privacyCases() {
      return isOperator ? privacy.list() : null;
    },
    async privacyStep(id, change) {
      return isOperator ? privacy.step(id, change) : null;
    },
    async privacyHelp(organizationId) {
      return ownsOrg(organizationId) ? privacy.help(organizationId) : null;
    },
    async reviewSuspensions(locationId) {
      return isOperator ? suspensions.list(locationId) : null;
    },
    async reviewSuspensionStep(change) {
      return isOperator ? suspensions.step(change) : null;
    },
    async reviewSuspensionsAt(id) {
      const organizationId = organizationOf(id)?.id;
      return userId && organizationId && ownsOrg(organizationId) ? suspensions.at(id) : null;
    },
    async appealReviewSuspension(id, statement) {
      return userId ? suspensions.appeal(id, statement, ownsOrg) : null;
    },
    async watchReviews(stopKey) {
      if (userId !== null) throw new Error("Worker only");
      return incidents.watch(stopKey === "s".repeat(64));
    },
    async containReviews() {
      // Suspending ends what waits here.
      if (userId !== null) throw new Error("Worker only");
    },
    async reviewAlertsTold(ids) {
      if (userId !== null) throw new Error("Worker only");
      incidents.told(ids);
    },
    async reviewMonitor() {
      return isOperator ? incidents.monitor() : null;
    },
    async reviewDigest() {
      if (userId !== null) throw new Error("Worker only");
      return incidents.monitor();
    },
    async reviewIncidentStep(change) {
      return isOperator ? incidents.step(change) : null;
    },
    async reviewNoticesAt(id) {
      const organizationId = organizationOf(id)?.id;
      return userId && organizationId && ownsOrg(organizationId) ? incidents.notices(id) : null;
    },
    async privacyAttention() {
      if (userId !== null) throw new Error("Worker only");
      return privacy.attention();
    },
    async settleSampleReviews() {
      if (userId !== null) throw new Error("Worker only");
      for (const business of db.marketingRoutes.keys()) enforceMarketingStop(business);
      const counts = new Map<string, number>();
      for (const link of db.reviewLinks) {
        if (!link.handoff) continue;
        const action = db.actions.find((a) => a.id === link.actionId);
        const org = organizationOf(link.locationId);
        if (!org || !action) continue;
        const age = Date.parse(nowIso()) - Date.parse(link.handoff.at);
        if (
          age >= 86400000 &&
          (action.review_delivery === "accepted" || action.review_delivery === "unknown")
        ) {
          action.review_delivery = "expired";
          const evidence = db.reviewConsents.get(link.token);
          if (evidence) evidence.record.outcome = "sample_expired";
        }
        if (
          action.review_delivery === "unknown" ||
          (action.review_delivery === "expired" && age < 172800000)
        )
          counts.set(org.id, (counts.get(org.id) ?? 0) + 1);
      }
      return [...counts.values()].filter((count) => count >= 2).length;
    },
    async sampleReviewHandoff(id, simulation) {
      if (userId !== null) throw new Error("Worker only");
      const link = reviewLink(id);
      const slot = link?.reservation;
      const action = db.actions.find((a) => a.id === id);
      if (!link || !slot || !action || !(await eligibleReview(link))) return null;
      const consent = db.reviewConsents.get(link.token)?.record;
      const choice = db.reviewChoices.get(slot.receipt);
      const org = organizationOf(link.locationId);
      const proof = db.verifiedContacts.get(link.approval ?? "");
      const location = db.locations.find((l) => l.id === link.locationId);
      if (!choice || !consent || !org || !proof || !location) return null;
      if (!db.reviewAddresses.has(slot.receipt) && holdActive(slot.scheduled_at)) return null;
      const record = await this.getAskingRecord(org.id, choice.fingerprint);
      // No awaits after reading the stops. Competing claims see this attempt.
      const now = nowIso();
      const instant = Date.parse(now);
      const start = Date.parse(slot.scheduled_at);
      if (action.status !== "approved" || slot.released || instant < start) return null;
      if (enforceMarketingStop(choice.business)) return null;
      if (incidents.paused(link.locationId) && holdActive(slot.scheduled_at)) return null;
      if (!holdActive(slot.scheduled_at)) {
        releaseReview(link, "expire");
        return null;
      }
      const repeated =
        record.asked_recently ||
        db.reviewLinks.some(
          (r) =>
            r.handoff?.business === choice.business &&
            r.handoff.fingerprint === choice.fingerprint &&
            r.handoff.at > twelveMonthsBefore(now),
        );
      if (repeated) link.duplicate = true;
      const checked = Date.parse(simulation.checked_at);
      if (
        repeated ||
        !simulation.activated ||
        !simulation.sender ||
        !simulation.unsubscribe ||
        !simulation.complaints ||
        !simulation.bounces ||
        !Number.isFinite(checked) ||
        checked < Math.max(start, instant - 60000) ||
        checked > instant ||
        simulation.attempt !== action.attempts + 1 ||
        action.attempts >= 3 ||
        organizationHeld(org.id) ||
        !action.approved_at ||
        Date.parse(action.approved_at) >= start ||
        action.not_before !== slot.scheduled_at ||
        (!action.approved_under &&
          !db.memberships.some(
            (m) => m.organization_id === org.id && m.user_id === link.approver,
          )) ||
        (action.approved_under &&
          (!org.allowances.standing_permission ||
            action.always_asks ||
            !db.standingPermissions.some((p) => p.id === action.approved_under && !p.ended_at))) ||
        !consent.adult ||
        !consent.nc_resident ||
        consent.withdrawn_at ||
        choice.cancelled ||
        choice.business !== consent.business_key ||
        choice.org !== org.id ||
        choice.token !== link.token ||
        record.opted_out ||
        db.businessReviewStops.has(`${choice.business}:${choice.fingerprint}`) ||
        reviewPool(link.locationId, slot.scheduled_at)?.overbooked !== false
      )
        return null;
      action.attempts++;
      const address = db.reviewAddresses.get(slot.receipt)?.address ?? null;
      if (simulation.response !== "temporary" || action.attempts === 3)
        db.reviewAddresses.delete(slot.receipt);
      if (simulation.response === "accepted" || simulation.response === "unknown") {
        link.handoff = { business: choice.business, fingerprint: choice.fingerprint, at: now };
        action.review_delivery = simulation.response;
        if (simulation.response === "accepted")
          link.handoff.provider = simulation.provider_id ?? id;
        consent.outcome = simulation.response === "accepted" ? "sample_accepted" : "sample_unknown";
      }
      if (simulation.response === "accepted") {
        Object.assign(action, { status: "done", done_at: now });
      } else if (simulation.response !== "temporary" || action.attempts === 3) {
        Object.assign(action, {
          status: "failed",
          failed_at: now,
          failure:
            simulation.response === "unknown"
              ? "Sample delivery could not be confirmed."
              : "Sample delivery was rejected.",
        });
        releaseReview(link, "fail");
      }
      return {
        address: simulation.response === "accepted" ? address : null,
        business: location.name,
        reply_email: proof.reply_email,
        postal_address: proof.postal_address,
        receipt: slot.receipt,
        form: link.form,
        wording: CUSTOMER_WORDING_VERSION,
      };
    },
    async sampleReviewPlace(token, change) {
      if (userId !== null) throw new Error("Worker only");
      const row = db.reviewLinks.find((r) => r.token === token);
      if (!row) return false;
      if (change.step === "forget")
        return row.reservation?.receipt !== change.receipt
          ? db.reviewAddresses.delete(change.receipt)
          : false;
      if (change.step !== "reserve" && change.step !== "available" && change.step !== "prepare") {
        const slot = row.reservation;
        if (
          !slot ||
          slot.released ||
          (change.step === "cancel" && slot.receipt !== change.receipt) ||
          (change.step === "expire" && holdActive(slot.scheduled_at))
        )
          return false;
        releaseReview(row, change.step);
        return true;
      }
      const business = db.businessReviews.get(row.locationId);
      if (!business || !row.zone) return false;
      const business_key = business.businessKey;
      if (!(await this.openReviewLink(token))?.sample_offer) return false;
      const capacity = reviewPool(row.locationId);
      if (!capacity?.remaining) return false;
      if (row.reservation || reviewsTurnedOff(row.locationId)) return false;
      if (change.step === "available") return true;
      const org = organizationOf(row.locationId)?.id;
      if (!org) return false;
      const choice = db.reviewChoices.get(change.receipt);
      if (choice && (choice.token !== token || choice.cancelled || choice.org !== org))
        return false;
      const fingerprint = change.step === "prepare" ? change.fingerprint : choice?.fingerprint;
      if (
        fingerprint &&
        (stopped(fingerprint) ||
          db.businessReviewStops.has(`${business_key}:${fingerprint}`) ||
          db.optedOutAddresses.some(
            (o) => o.organization_id === org && o.fingerprint === fingerprint,
          ))
      )
        return false;
      if (change.step === "prepare") {
        if (choice && choice.fingerprint !== fingerprint) return false;
        if (!choice)
          db.reviewChoices.set(change.receipt, {
            business: business_key,
            token,
            org,
            fingerprint: change.fingerprint,
            cancelled: false,
          });
        const midnight = Date.parse(
          atLocalTime(addDays(invitationDay(row.zone), 1), "00:00", row.zone),
        );
        db.reviewAddresses.set(change.receipt, {
          address: change.address,
          location: row.locationId,
          delete_at: new Date(Math.min(Date.parse(nowIso()) + 600_000, midnight)).toISOString(),
        });
        return true;
      }
      const wording = ReviewConsentSchema.shape.consent_version.safeParse(change.consent_version);
      if (!wording.success) return false;
      const held = db.reviewAddresses.get(change.receipt);
      if (choice && (!held || Date.parse(held.delete_at) <= Date.parse(nowIso()))) return false;
      if (held)
        held.delete_at = new Date(Date.parse(capacity.scheduled_at) + 900_000).toISOString();
      const expires = new Date(nowIso());
      const month = expires.getUTCMonth();
      expires.setUTCFullYear(expires.getUTCFullYear() + 3);
      if (expires.getUTCMonth() !== month) expires.setUTCDate(0);
      db.reviewConsents.set(token, {
        fingerprint: change.address_key,
        record: {
          invitation: token,
          location_id: row.locationId,
          transaction_id: row.transactionId,
          business_key,
          zone: row.zone,
          adult: true,
          nc_resident: true,
          consent_at: change.requested_at,
          consent_version: wording.data,
          verified_at: nowIso(),
          withdrawn_at: null,
          outcome: "sample_unsent",
          expires_at: expires.toISOString(),
        },
      });
      row.reservation = {
        receipt: change.receipt,
        verified_at: nowIso(),
        scheduled_at: capacity.scheduled_at,
      };
      const made = await this.proposeAction({
        location_id: row.locationId,
        kind: "review_request",
        connection_id: null,
        subject: `invitation:${crypto.randomUUID()}`,
        basis: "verified",
        summary: `Sample Google review request ${row.transactionId.slice(0, 8)}`,
        seen: null,
        proposed_text: null,
        written_by: "rule",
      });
      const action = made && db.actions.find((a) => a.id === made.id);
      if (!action) throw new Error("Missing verified request");
      row.actionId = action.id;
      action.not_before = capacity.scheduled_at;
      action.lapses_at = capacity.scheduled_at;
      return true;
    },
    async merchantRenewal(id) {
      const l = readableLocation(id);
      if (!l || isOperator || (userId && !ownsOrg(l.organization_id))) return null;
      const review = db.businessReviews.get(id);
      const result: MerchantRenewal = {
        state: "unstarted",
        reviewed_at: null,
        accepted_at: null,
        tested_at: null,
        due_at: null,
        notice: false,
      };
      if (!review) return result;
      result.reviewed_at = review.reviewed_at;
      const status = (await this.businessReview(id))?.status;
      const owners = db.memberships.filter(
        (m) => m.organization_id === l.organization_id && m.role === "owner",
      );
      if (status === "denied" || suspensions.suspended(id))
        return { ...result, state: "restricted", notice: true };
      if (
        status !== "verified" ||
        !owners.length ||
        (owners.length > 1 && !db.verifiedContacts.get(review.revision)?.all_owners_confirmed)
      )
        return { ...result, state: "review", notice: true };
      const setups = owners
        .filter((m) => !userId || userId === m.user_id)
        .map((m) => db.merchantSetups.get(review.revision + m.user_id));
      const setup =
        setups
          .filter((s) => s?.tested_at && s.version === MERCHANT_VERSION)
          .sort((a, b) => (a?.tested_at ?? "").localeCompare(b?.tested_at ?? ""))[0] ??
        setups.find(Boolean);
      result.accepted_at = setup?.accepted_at ?? null;
      result.tested_at = setup?.tested_at ?? null;
      const due = new Date(
        Math.min(
          Date.parse(review.reviewed_at),
          Date.parse(result.accepted_at ?? review.reviewed_at),
        ),
      );
      const month = due.getUTCMonth();
      due.setUTCFullYear(due.getUTCFullYear() + 1);
      if (due.getUTCMonth() !== month) due.setUTCDate(0);
      result.due_at = due.toISOString();
      const remaining = due.getTime() - Date.parse(nowIso());
      result.state =
        remaining <= 0
          ? "expired"
          : setup && setup.version !== MERCHANT_VERSION
            ? "agreement"
            : result.tested_at && result.accepted_at
              ? "current"
              : "setup";
      result.notice =
        remaining <= 30 * 86400000 ||
        result.state === "agreement" ||
        (userId !== null && result.state === "setup");
      return result;
    },

    async merchantSetup(id, change) {
      const l = readableLocation(id);
      const review = db.businessReviews.get(id);
      if (
        !l ||
        !userId ||
        isOperator ||
        !ownsOrg(l.organization_id) ||
        !review ||
        (await this.businessReview(id))?.status !== "verified" ||
        suspensions.suspended(id)
      )
        return null;
      const proof = db.verifiedContacts.get(review.revision);
      if (!proof) return null;
      if (
        !proof.all_owners_confirmed &&
        db.memberships.some(
          (m) =>
            m.organization_id === l.organization_id && m.role === "owner" && m.user_id !== userId,
        )
      )
        return null;
      const key = review.revision + userId;
      const setup: MerchantSetup = db.merchantSetups.get(key) ?? {
        review_id: review.revision,
        version: MERCHANT_VERSION,
        step: "contacts",
        business: l.name,
        zone: l.time_zone,
        destination:
          db.listings.find((s) => s.location_id === id && s.site === "google.com")?.url ?? null,
        reply_email: null,
        postal_address: null,
        accepted_at: null,
        tested_at: null,
      };
      if ((await this.merchantRenewal(id))?.state === "expired")
        return change ? null : { ...setup, step: "renew" };
      if (!change) return setup;
      if (
        change.review_id !== setup.review_id ||
        change.version !== setup.version ||
        change.step !== setup.step
      )
        return null;
      switch (change.step) {
        case "contacts":
          if (
            change.reply_email.toLowerCase() !== proof.reply_email.toLowerCase() ||
            change.postal_address !== proof.postal_address
          )
            return null;
          setup.reply_email = proof.reply_email;
          setup.postal_address = proof.postal_address;
          setup.step = "destination";
          break;
        case "destination":
          if (!setup.zone || change.url !== setup.destination) return null;
          setup.step = "agreement";
          break;
        case "agreement":
          setup.accepted_at = nowIso();
          setup.step = "preview";
          break;
        case "preview":
          setup.step = "test";
          break;
        case "test":
          if (change.code !== MERCHANT_SAMPLE_CODE) return null;
          setup.tested_at = nowIso();
          setup.step = "pending";
      }
      db.merchantSetups.set(key, setup);
      return setup;
    },

    async businessReview(id, decision) {
      const l = readableLocation(id);
      if (!l || (decision && !isOperator)) return null;
      const owners = db.memberships.filter(
        (m) => m.organization_id === l.organization_id && m.role === "owner",
      );
      const sites = db.listings.filter((s) => s.location_id === id);
      const mailbox = db.reviewRequests.find((r) => r.location_id === id)?.reply_to;
      const facts = JSON.stringify([
        l.name,
        l.time_zone,
        l.primary_category,
        l.website,
        l.address_line,
        l.city,
        l.region,
        l.postal_code,
        l.country_code,
        l.google_place_id,
        l.phone,
        l.what_we_do,
        owners,
        sites,
        mailbox,
      ]);
      const last = db.businessReviews.get(id);
      const kind = l.primary_category?.trim().toLowerCase() ?? "";
      const category =
        isConfidentialCategory(kind) ||
        /insurance|veterinar|funeral|childcare|shelter|bereavement|minor|substance.use|financial advice|tax/.test(
          kind,
        )
          ? "sensitive"
          : /^(plumb(er|ing)|electric(al|ian)|hvac( contractor)?|landscap(er|ing)|cleaning( service)?|auto repair( shop)?|(auto|car) detailing|(pizza )?restaurant|caf[eé]|(general )?home maintenance|ordinary retail|retail store)$/.test(
                kind,
              )
            ? "allowed"
            : "uncertain";
      let status: BusinessReview["status"] =
        category === "sensitive" ? "denied" : last?.facts === facts ? last.status : "needs_review";
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(facts));
      let revision =
        Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("") +
        (last?.revision ?? "");
      if (decision) {
        if (decision.revision !== revision) return null;
        if (
          decision.outcome === "verify" &&
          (category !== "allowed" ||
            !owners.length ||
            (mailbox && mailbox.toLowerCase() !== decision.reply_email.toLowerCase()) ||
            (decision.control === "website" ? !l.website : !sites.length && !l.google_place_id))
        )
          return null;
        const key = decision.business_ref.toUpperCase().replaceAll("-", "");
        const restricted = [...db.businessReviews.values()].some(
          (r) => r.key === key && r.status === "denied",
        );
        status =
          restricted || decision.outcome === "deny" || category === "sensitive"
            ? "denied"
            : decision.outcome === "hold"
              ? "needs_review"
              : "verified";
        const token = crypto.randomUUID();
        if (decision.outcome === "verify") db.verifiedContacts.set(token, decision);
        db.businessReviews.set(id, {
          facts,
          revision: token,
          key,
          businessKey: await fingerprintOf(key),
          status,
          reviewed_at: nowIso(),
        });
        revision = revision.slice(0, 64) + token;
        retireReview(id);
      }
      return isOperator ? { status, category, revision } : { status };
    },

    async ownerTerms(org, version) {
      if (!userId || !ownsOrg(org)) return null;
      const records = db.terms.get(org) ?? [];
      const mine = records.filter((row) => row.actor_id === userId);
      if (version === TERMS_VERSION && !mine.some((row) => row.version === version)) {
        const entry = { actor_id: userId, version, accepted_at: nowIso() };
        db.terms.set(org, [entry, ...records]);
        mine.unshift(entry);
      }
      return { current_version: TERMS_VERSION, history: mine };
    },

    async exportOrganization(organizationId) {
      const owns = db.memberships.some(
        (m) => m.organization_id === organizationId && m.user_id === userId && m.role === "owner",
      );
      const organization = db.organizations.find((o) => o.id === organizationId);
      if (!owns || !organization) return null;
      const locations = db.locations.filter((l) => l.organization_id === organizationId);
      const at = new Set(locations.map((l) => l.id));
      const scans = db.scans.filter((scan) => at.has(scan.location_id));
      const scanIds = new Set(scans.map((scan) => scan.id));
      const connections = db.connections.filter((c) => c.organization_id === organizationId);
      // Parsed, so that what only the worker keeps beside each row is left out, as it is there.
      return AccountExportSchema.parse({
        version: 1,
        exported_at: new Date().toISOString(),
        organization,
        subscription_status: db.subscriptions.get(organizationId)?.status ?? null,
        // Owners first, then admins, then members, as the database orders those who joined at once.
        members: db.memberships
          .filter((m) => m.organization_id === organizationId)
          .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role))
          .map((m) => ({
            email: db.emails.get(m.user_id) ?? null,
            role: m.role,
            joined_at: joinedAt(m),
          })),
        locations,
        prompts: db.queries.filter((query) => at.has(query.location_id)),
        scans,
        answers: db.results.filter((result) => scanIds.has(result.scan_id)),
        tasks: db.recommendations.filter((task) => at.has(task.location_id)),
        alerts: db.alerts.filter((alert) => at.has(alert.location_id)),
        drafts: db.drafts.filter((draft) => at.has(draft.location_id)),
        actions: db.actions.filter((action) => at.has(action.location_id)),
        standing_permissions: db.standingPermissions.filter(
          (kept) => kept.organization_id === organizationId,
        ),
        invitations: db.invitations.filter((i) => i.organization_id === organizationId),
        connections,
        listings: db.listings.filter((listing) => at.has(listing.location_id)),
        page_addresses: db.promptPages.filter((page) => at.has(page.location_id)),
        visits: db.visits.filter((visit) => at.has(visit.location_id)),
        hosted_pages: db.hostedPages
          .filter((page) => at.has(page.location_id))
          .map((page) => ({
            ...page,
            hostname:
              db.answerSubdomains.find((name) => name.connection_id === page.connection_id)
                ?.hostname ?? null,
          })),
        page_fetches: db.pageFetches.filter((counted) => at.has(counted.location_id)),
        site_fetches: db.siteFetches.filter((counted) => at.has(counted.location_id)),
        analytics_visits: db.analyticsVisits.filter((counted) => at.has(counted.location_id)),
        review_requests: db.reviewRequests
          .filter((kept) => kept.organization_id === organizationId)
          .map(({ organization_id: _org, receipt_address, ...kept }) => ({
            ...kept,
            receipt_address: receiptAddress(receipt_address),
          })),
        found_answers: db.foundAnswers.filter((counted) => at.has(counted.location_id)),
        review_suspensions: suspensions.exported(organizationId),
      });
    },

    // Mirrors request_closing().
    async requestClosing(organizationId, name) {
      const organization = db.organizations.find((o) => o.id === organizationId);
      const owns = db.memberships.some(
        (m) => m.organization_id === organizationId && m.user_id === userId && m.role === "owner",
      );
      if (!organization || !owns || userId === null) return { refused: "owners_only" };
      if (organization.is_test || db.operators.has(userId) || db.testAccounts.has(userId)) {
        return { refused: "not_closable" };
      }
      const asked = db.closings.find((candidate) => candidate.organization_id === organizationId);
      if (asked) return { closing_id: asked.id };
      if (name.trim() !== organization.name.trim()) return { refused: "name_mismatch" };
      const now = db.now ?? new Date().toISOString();
      const ownerEmail = db.emails.get(userId) ?? null;
      for (const connection of db.connections) {
        if (
          connection.organization_id === organizationId &&
          connection.status !== "removing" &&
          connection.status !== "removed"
        ) {
          Object.assign(connection, {
            status: "removing",
            removal_reason: "closing",
            removal_requested_at: now,
            removed_by_email: ownerEmail,
          });
        }
      }
      const made = {
        id: crypto.randomUUID(),
        organization_id: organizationId,
        organization_name: organization.name,
        owner_id: userId,
        owner_email: ownerEmail,
        member_emails: db.memberships
          .filter((m) => m.organization_id === organizationId && m.user_id !== userId)
          .flatMap((m) => db.emails.get(m.user_id) ?? [])
          .sort(),
        fingerprint: await fingerprintOf(ownerEmail ?? userId),
        asked_at: now,
        cancelled_at: null,
        had_subscription: false,
        left_at_sites: [],
        hostnames: [],
        organization_deleted_at: null,
        account_deleted_at: null,
        told_at: null,
        noted_at: null,
        working_since: null,
        finished_at: null,
      };
      db.closings.push(made);
      return { closing_id: made.id };
    },

    async getClosing(id) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const kept = db.closings.find((candidate) => candidate.id === id);
      if (!kept) return null;
      const { fingerprint: _, working_since: __, ...closing } = kept;
      return structuredClone(closing);
    },

    async claimClosing(id) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const now = db.now ?? new Date().toISOString();
      const lease = new Date(Date.parse(now) - 10 * 60_000).toISOString();
      const kept = db.closings.find(
        (candidate) =>
          candidate.id === id &&
          candidate.finished_at === null &&
          (candidate.working_since === null || candidate.working_since < lease),
      );
      if (kept) kept.working_since = now;
      return kept !== undefined;
    },

    async releaseClosing(id) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const kept = db.closings.find((candidate) => candidate.id === id);
      if (kept) kept.working_since = null;
    },

    async recordClosingProgress(id, progress) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const kept = db.closings.find((candidate) => candidate.id === id);
      if (kept) Object.assign(kept, structuredClone(progress));
    },

    async deleteClosedOrganization(organizationId) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      if (!closing(organizationId)) return false;
      const before = db.organizations.length;
      db.organizations = db.organizations.filter((o) => o.id !== organizationId);
      db.terms.delete(organizationId);
      // What the foreign keys cascade to.
      const at = new Set(
        db.locations.filter((l) => l.organization_id === organizationId).map((l) => l.id),
      );
      const scans = new Set(db.scans.filter((scan) => at.has(scan.location_id)).map((x) => x.id));
      const connections = new Set(
        db.connections.filter((c) => c.organization_id === organizationId).map((c) => c.id),
      );
      db.memberships = db.memberships.filter((m) => m.organization_id !== organizationId);
      db.locations = db.locations.filter((l) => !at.has(l.id));
      db.queries = db.queries.filter((query) => !at.has(query.location_id));
      db.scans = db.scans.filter((scan) => !scans.has(scan.id));
      db.results = db.results.filter((result) => !scans.has(result.scan_id));
      db.recommendations = db.recommendations.filter((task) => !at.has(task.location_id));
      db.alerts = db.alerts.filter((alert) => !at.has(alert.location_id));
      db.actions = db.actions.filter((action) => !at.has(action.location_id));
      db.standingPermissions = db.standingPermissions.filter(
        (kept) => kept.organization_id !== organizationId,
      );
      db.drafts = db.drafts.filter((draft) => !at.has(draft.location_id));
      db.listings = db.listings.filter((listing) => !at.has(listing.location_id));
      db.reviewLinks = db.reviewLinks.filter((link) => !at.has(link.locationId));
      for (const [receipt, kept] of db.reviewAddresses)
        if (at.has(kept.location)) db.reviewAddresses.delete(receipt);
      db.promptPages = db.promptPages.filter((page) => !at.has(page.location_id));
      db.visits = db.visits.filter((visit) => !at.has(visit.location_id));
      db.hostedPages = db.hostedPages.filter((page) => !at.has(page.location_id));
      db.pageFetches = db.pageFetches.filter((counted) => !at.has(counted.location_id));
      db.connections = db.connections.filter((c) => !connections.has(c.id));
      for (const id of connections) db.connectionSecrets.delete(id);
      db.answerSubdomains = db.answerSubdomains.filter(
        (name) => name.organization_id !== organizationId,
      );
      db.reviewRequests = db.reviewRequests.filter(
        (kept) => kept.organization_id !== organizationId,
      );
      db.subscriptions.delete(organizationId);
      db.reviewSuspensions = db.reviewSuspensions.filter(
        (kept) => kept.organization_id !== organizationId,
      );
      return db.organizations.length < before;
    },

    async deleteAccount(id) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      db.emails.delete(id);
      db.memberships = db.memberships.filter((m) => m.user_id !== id);
      db.accounts = db.accounts.filter((account) => account.user_id !== id);
      db.operators.delete(id);
      db.testAccounts.delete(id);
    },

    async finishClosing(id) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const kept = db.closings.find((candidate) => candidate.id === id);
      if (!kept || kept.finished_at !== null) return false;
      Object.assign(kept, {
        organization_name: null,
        owner_id: null,
        owner_email: null,
        member_emails: [],
        left_at_sites: [],
        hostnames: [],
        finished_at: db.now ?? new Date().toISOString(),
      });
      return true;
    },

    async listStalledClosings(before) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return db.closings
        .filter(
          (asked) =>
            asked.finished_at === null &&
            asked.asked_at < before &&
            (asked.working_since === null || asked.working_since < before),
        )
        .slice(0, 100)
        .map((asked) => asked.id);
    },

    async dropFinishedClosings(before) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const kept = db.closings.length;
      db.closings = db.closings.filter(
        (asked) => asked.finished_at === null || asked.finished_at >= before,
      );
      return kept - db.closings.length;
    },

    async getSubscription(organizationId) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return db.subscriptions.get(organizationId) ?? null;
    },

    async recordSubscription(organizationId, subscription) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      db.subscriptions.set(organizationId, { ...subscription });
    },

    async claimSubscriptionStart(organizationId, subscriptionId) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      if (!db.subscriptions.has(organizationId)) return false;
      if (db.welcomed.get(organizationId) === subscriptionId) return false;
      db.welcomed.set(organizationId, subscriptionId);
      return true;
    },

    async chooseAssistants(id, surfaces) {
      const owns = db.memberships.some(
        (m) => m.organization_id === id && m.user_id === userId && m.role === "owner",
      );
      const organization = db.organizations.find((o) => o.id === id);
      if (!owns || !organization) return null;
      const plan = db.plans.find((candidate) => candidate.key === organization.plan_key);
      if (!plan) throw new StoreError("limit", "This organization's assistants were set for it.");
      const picked = (["chatgpt", "claude"] as const).filter((s) => surfaces.includes(s));
      if (picked.length !== surfaces.length || picked.length !== Math.min(plan.assistants, 2)) {
        throw new StoreError("limit", `This organization's plan checks ${plan.assistants}.`);
      }
      return Object.assign(organization, { surfaces: picked });
    },

    async listLocationActions(locationId) {
      if (!readsLocation(locationId)) return [];
      return db.actions
        .filter((action) => action.location_id === locationId)
        .sort((a, b) => b.proposed_at.localeCompare(a.proposed_at))
        .map(sentAction);
    },

    async listAlerts(locationId, sampleData) {
      if (!readsLocation(locationId)) return [];
      return db.alerts
        .filter(
          (alert) =>
            alert.location_id === locationId &&
            alert.sample_data === sampleData &&
            alert.cleared_at === null,
        )
        .sort((a, b) => b.raised_at.localeCompare(a.raised_at))
        .map(sentAlert);
    },

    // Mirrors seen_before(): what the written answers of every scan but the newest few named
    // and cited, as it was written.
    async listSeenBefore(locationId, sampleData, skip) {
      if (userId !== null) throw new StoreError("forbidden", "permission denied for function");
      const earlier = db.scans
        .filter(
          (scan) =>
            scan.location_id === locationId &&
            scan.status === "succeeded" &&
            scan.sample_data === sampleData,
        )
        .reverse()
        .slice(Math.max(0, skip))
        .map((scan) => scan.id);
      const answers = db.results.filter(
        (result) => earlier.includes(result.scan_id) && CITING_SURFACES.includes(result.surface),
      );
      return {
        competitors: [...new Set(answers.flatMap((answer) => answer.competitors))],
        origins: [
          ...new Set(
            answers.flatMap((answer) =>
              answer.cited_urls.map(
                (url) => /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/?#]+/.exec(url)?.[0] ?? url,
              ),
            ),
          ),
        ],
      };
    },

    async listAlertsToTell(locationId, sampleData) {
      const mine = readsLocation(locationId)
        ? db.alerts
            .filter(
              (alert) =>
                alert.location_id === locationId &&
                alert.sample_data === sampleData &&
                alert.dismissed_at === null,
            )
            .sort((a, b) => b.raised_at.localeCompare(a.raised_at))
        : [];
      return {
        raised: mine
          .filter((alert) => alert.cleared_at === null && alert.told_at === null)
          .map(sentAlert),
        named_again: mine
          .filter(
            (alert) =>
              alert.clear_reason === "named_again" &&
              alert.told_at !== null &&
              alert.cleared_told_at === null,
          )
          .map(sentAlert),
      };
    },

    // No API role may update the table, so only the worker keeps this.
    async markAlertsTold(told, at) {
      if (told.raised.length + told.named_again.length === 0) return;
      if (userId !== null) throw new StoreError("forbidden", "permission denied for table alerts");
      for (const alert of db.alerts) {
        if (told.raised.includes(alert.id)) alert.told_at = at;
        if (told.named_again.includes(alert.id)) alert.cleared_told_at = at;
      }
    },

    // Mirrors dismiss_alert(): a member of the location's organization, and nothing to change
    // once it is dismissed or cleared.
    async dismissAlert(id) {
      const alert = db.alerts.find((candidate) => candidate.id === id);
      if (!alert || userId === null || !visibleLocation(alert.location_id)) return null;
      if (alert.dismissed_at === null && alert.cleared_at === null) {
        alert.dismissed_at = db.now ?? timestamp();
        alert.dismissed_by_email = db.emails.get(userId) ?? null;
      }
      return sentAlert(alert);
    },

    async listDrafts(locationId) {
      if (!readsLocation(locationId)) return [];
      return db.drafts.filter((draft) => draft.location_id === locationId).map(sentDraft);
    },

    // Mirrors ask_draft(): a member of the location's organization, one ask at a time, and only
    // while the month has room.
    async askDraft(recommendationId) {
      const task = db.recommendations.find((r) => r.id === recommendationId);
      if (!task || userId === null || !visibleLocation(task.location_id)) return null;
      const asked = db.drafts.find((draft) => draft.recommendation_id === recommendationId);
      if (asked?.status === "asked") return sentDraft(asked);

      const organization = organizationOf(task.location_id);
      const allowance = organization?.allowances[DRAFTS_ALLOWANCE];
      const used =
        db.allowanceUse.get(`${organization?.id}:${DRAFTS_ALLOWANCE}:${thisMonth()}`) ?? 0;
      const room =
        organization !== undefined &&
        allowance !== undefined &&
        (allowance === true || used < allowedEachMonth(allowance, organization.max_locations));
      if (!room) throw new StoreError("limit", NO_DRAFTS);

      const ask = {
        status: "asked" as const,
        asked_by_email: db.emails.get(userId) ?? null,
        asked_at: db.now ?? timestamp(),
        failure: null,
        attempts: 0,
        writing_since: null,
        allowance_month: null,
      };
      if (asked) return sentDraft(Object.assign(asked, ask));
      const draft = {
        id: crypto.randomUUID(),
        location_id: task.location_id,
        recommendation_id: recommendationId,
        kind: null,
        text: null,
        written_at: null,
        sample_data: false,
        model: null,
        ...ask,
      };
      db.drafts.push(draft);
      return sentDraft(draft);
    },

    async listListings(locationId) {
      if (!readsLocation(locationId)) return [];
      return db.listings
        .filter((listing) => listing.location_id === locationId)
        .sort((a, b) => a.site.localeCompare(b.site))
        .map((listing) => ({ ...listing }));
    },

    // Mirrors set_listing(): a member of the location's organization, one for a site, and a
    // bounded number of sites.
    async setListing(locationId, site, url) {
      if (userId === null || !visibleLocation(locationId)) return null;
      const held = db.listings.filter((listing) => listing.location_id === locationId);
      const kept = held.find((listing) => listing.site === site);
      if (!kept && held.length >= MOST_LISTINGS) {
        throw new StoreError("limit", "A location holds a listing on at most 50 sites.");
      }
      const set = {
        url,
        set_by_email: db.emails.get(userId) ?? null,
        set_at: db.now ?? timestamp(),
      };
      if (kept) return { ...Object.assign(kept, set) };
      const listing = { location_id: locationId, site, ...set };
      db.listings.push(listing);
      return { ...listing };
    },

    // Mirrors remove_listing().
    async removeListing(locationId, site) {
      if (userId === null || !visibleLocation(locationId)) return false;
      const at = db.listings.findIndex(
        (listing) => listing.location_id === locationId && listing.site === site,
      );
      if (at < 0) return false;
      db.listings.splice(at, 1);
      return true;
    },

    async listPromptPages(locationId) {
      if (!readsLocation(locationId)) return [];
      return db.promptPages
        .filter((page) => page.location_id === locationId)
        .sort((a, b) => a.set_at.localeCompare(b.set_at))
        .map(({ location_id: _, ...page }) => page);
    },

    // Mirrors set_prompt_page(): a member of the location's organization, and a page task.
    async setPromptPage(recommendationId, url) {
      const recommendation = db.recommendations.find((r) => r.id === recommendationId);
      if (
        userId === null ||
        !recommendation?.rule.startsWith("page:") ||
        !visibleLocation(recommendation.location_id)
      ) {
        return null;
      }
      const set = {
        url,
        set_by_email: db.emails.get(userId) ?? null,
        set_at: db.now ?? timestamp(),
        action_id: null,
      };
      const kept = db.promptPages.find((page) => page.recommendation_id === recommendationId);
      const page = kept
        ? Object.assign(kept, set)
        : { location_id: recommendation.location_id, recommendation_id: recommendationId, ...set };
      if (!kept) db.promptPages.push(page);
      const { location_id: _, ...sent } = page;
      return { ...sent };
    },

    // Mirrors keep_published_page(): the task the action does, over https.
    async keepPublishedPage(actionId, url) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const action = db.actions.find(
        (candidate) =>
          candidate.id === actionId &&
          (candidate.status === "approved" || candidate.status === "done"),
      );
      if (!action?.recommendation_id || !url.startsWith("https://") || url.length > 500) {
        return false;
      }
      const set = { url, set_by_email: null, set_at: db.now ?? timestamp(), action_id: actionId };
      const kept = db.promptPages.find(
        (page) => page.recommendation_id === action.recommendation_id,
      );
      if (kept) Object.assign(kept, set);
      else {
        db.promptPages.push({
          location_id: action.location_id,
          recommendation_id: action.recommendation_id,
          ...set,
        });
      }
      return true;
    },

    // Mirrors remove_prompt_page().
    async removePromptPage(recommendationId) {
      const at = db.promptPages.findIndex((page) => page.recommendation_id === recommendationId);
      const page = db.promptPages[at];
      if (userId === null || !page || !visibleLocation(page.location_id)) return false;
      db.promptPages.splice(at, 1);
      return true;
    },

    async countWaitingActions(organizationId) {
      if (!readsOrg(organizationId)) return {};
      const waiting: Record<string, number> = {};
      for (const action of db.actions) {
        const location = db.locations.find((candidate) => candidate.id === action.location_id);
        if (action.status === "proposed" && location?.organization_id === organizationId) {
          waiting[action.location_id] = (waiting[action.location_id] ?? 0) + 1;
        }
      }
      return waiting;
    },

    async approveReviewRequests(id) {
      if (!userId || isOperator || !visibleLocation(id) || !organizationOf(id)?.is_test)
        return null;
      let approved = 0;
      for (const r of db.reviewLinks.filter(
        (r) => r.locationId === id && r.reservation && !r.reservation.released,
      )) {
        const a = db.actions.find((a) => a.id === r.actionId);
        if (a?.status !== "proposed") continue;
        const eligible = await eligibleReview(r);
        if (a.status !== "proposed") continue;
        if (Date.parse(a.lapses_at) <= Date.parse(nowIso())) releaseReview(r, "expire");
        else if (!eligible) releaseReview(r, "fail");
        else {
          r.approver = userId;
          Object.assign(a, {
            status: "approved",
            approved_by_email: db.emails.get(userId) ?? null,
            approved_at: nowIso(),
          });
          approved++;
        }
      }
      return approved;
    },
    // Mirrors approve_action(): a member of the location's organization, and only while it waits.
    async approveAction(id, text) {
      const action = db.actions.find((candidate) => candidate.id === id);
      if (!action || !visibleLocation(action.location_id)) return null;
      if (reviewLink(id)) throw new StoreError("limit", "Approve all eligible requests together.");
      const now = db.now ?? new Date().toISOString();
      if (action.status !== "proposed" || action.lapses_at <= now) {
        throw new StoreError("limit", "This is no longer waiting for a yes.");
      }
      const changed = text?.trim() || null;
      if (changed !== null && action.proposed_text === null) {
        throw new StoreError("limit", "This action has no text to change.");
      }
      if (!hasRoom(action.location_id, action.kind)) throw new StoreError("limit", NO_ROOM);
      Object.assign(action, {
        status: "approved",
        approved_by_email: db.emails.get(userId ?? "") ?? null,
        approved_at: now,
        approved_text: changed !== null && changed !== action.proposed_text ? changed : null,
      });
      return sentAction(action);
    },

    async declineAction(id, reason) {
      const action = db.actions.find((candidate) => candidate.id === id);
      if (!action || !visibleLocation(action.location_id)) return null;
      const link = reviewLink(id);
      if (link && !ReviewExclusionSchema.safeParse(reason?.trim()).success)
        throw new StoreError("limit", "Choose an objective exclusion reason.");
      if (action.status !== "proposed") {
        throw new StoreError("limit", "This is no longer waiting for an answer.");
      }
      Object.assign(action, {
        status: "declined",
        declined_by_email: db.emails.get(userId ?? "") ?? null,
        declined_at: db.now ?? new Date().toISOString(),
        decline_reason: reason?.trim() || null,
      });
      if (link) releaseReview(link, "decline");
      forgetAsked(action);
      return sentAction(action);
    },

    // Mirrors retry_action(): a new action, approved by whoever asked, pointing at the failed one.
    // Mirrors take_back_action(): a done action, nothing open for its thing, nothing done since.
    async takeBackAction(id) {
      const done = db.actions.find((candidate) => candidate.id === id);
      if (!done || !visibleLocation(done.location_id)) return null;
      if (done.status !== "done") {
        throw new StoreError("limit", "Only something that was done can be taken back.");
      }
      if (db.actionKindTerms.get(done.kind)?.can_take_back === false) {
        throw new StoreError("limit", "This cannot be taken back once it was done.");
      }
      if (done.seen_dropped_at !== null) {
        throw new StoreError("limit", "What it replaced is no longer kept.");
      }
      if (openFor(done.location_id, done.kind, done.subject)) {
        throw new StoreError("limit", "There is already one of these waiting or on its way.");
      }
      const since = db.actions.some(
        (other) =>
          other.location_id === done.location_id &&
          other.kind === done.kind &&
          other.subject === done.subject &&
          other.status === "done" &&
          (other.done_at ?? "") > (done.done_at ?? ""),
      );
      if (since) throw new StoreError("limit", "Something done since has changed this.");
      // Asking to take back what standing permission did ends that permission, at the ask.
      const under = db.standingPermissions.find((kept) => kept.id === done.approved_under);
      if (under) endPermission(under, "taken_back", userId, done.id);
      const now = db.now ?? new Date().toISOString();
      const back = {
        ...newAction(done, now),
        basis: `take-back:${done.id}`,
        summary: `Take back: ${done.summary}`.slice(0, 300),
        seen: { text: done.approved_text ?? done.proposed_text },
        proposed_text: done.seen?.text ?? null,
        written_by: "rule" as const,
        recommendation_id: null,
        seen_until: null,
        always_asks: false,
        status: "approved" as const,
        approved_by_email: db.emails.get(userId ?? "") ?? null,
        approved_at: now,
        takes_back: done.id,
      };
      db.actions.push(back);
      return sentAction(back);
    },

    async retryAction(id) {
      const failed = db.actions.find((candidate) => candidate.id === id);
      if (!failed || !visibleLocation(failed.location_id)) return null;
      if (failed.status !== "failed") {
        throw new StoreError("limit", "Only an action that failed can be asked for again.");
      }
      const asked = db.now ?? new Date().toISOString();
      if (failed.kind === "review_request" && suspensions.suspended(failed.location_id)) {
        throw new StoreError(
          "limit",
          "Nearcited has suspended review requests here, so this is not asked for again.",
        );
      }
      if (failed.not_before !== null && failed.lapses_at <= asked) {
        throw new StoreError(
          "limit",
          "This is not asked for again: the week after the job is over.",
        );
      }
      if (openFor(failed.location_id, failed.kind, failed.subject)) {
        throw new StoreError("limit", "There is already one of these waiting or on its way.");
      }
      if (!hasRoom(failed.location_id, failed.kind)) throw new StoreError("limit", NO_ROOM);
      const now = db.now ?? new Date().toISOString();
      const again = {
        ...newAction(failed, now),
        status: "approved" as const,
        approved_by_email: db.emails.get(userId ?? "") ?? null,
        approved_at: now,
        approved_text: failed.approved_text,
        always_asks: false,
        retry_of: failed.id,
        // It goes at its own time, in its own week.
        lapses_at: failed.not_before === null ? newAction(failed, now).lapses_at : failed.lapses_at,
      };
      db.actions.push(again);
      return sentAction(again);
    },

    // Mirrors propose_action(): not while one is open, nor again after a no on the same basis,
    // nor once the month's allowance has no room.
    async proposeAction(action) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      // A no, or a yes taken back, on the same basis.
      const declined = db.actions.some(
        (kept) =>
          kept.location_id === action.location_id &&
          kept.kind === action.kind &&
          kept.subject === action.subject &&
          kept.basis === action.basis &&
          (kept.status === "declined" ||
            (kept.status === "done" &&
              db.actions.some((back) => back.takes_back === kept.id && back.status === "done"))),
      );
      if (declined || openFor(action.location_id, action.kind, action.subject)) return null;
      if (
        !(action.kind === "review_request" && action.subject.startsWith("invitation:")) &&
        !hasRoom(action.location_id, action.kind)
      )
        return null;
      const task = action.recommendation_id;
      if (
        task &&
        db.recommendations.find((r) => r.id === task)?.location_id !== action.location_id
      ) {
        throw new StoreError("unexpected", "A task belongs to the location its action is for.");
      }
      const now = db.now ?? new Date().toISOString();
      const made = newAction(action, now);
      // Approved as it is made where standing permission for its kind stands.
      endOffPlan();
      const organizationId = organizationOf(action.location_id)?.id ?? "";
      const permission = currentPermission(organizationId, action.kind);
      if (permission && !made.always_asks) {
        Object.assign(made, {
          status: "approved",
          approved_at: now,
          approved_under: permission.id,
          approved_under_by_email: permission.given_by_email,
          approved_under_at: permission.given_at,
        });
      }
      db.actions.push(made);
      return sentAction(made);
    },

    // Mirrors give_standing_permission().
    async giveStandingPermission(organizationId, kind) {
      if (!ownsOrAdmins(organizationId)) return null;
      endOffPlan();
      const organization = db.organizations.find((o) => o.id === organizationId);
      if (organization?.allowances[STANDING_PERMISSION_ALLOWANCE] === undefined) {
        throw new StoreError("limit", "Your plan does not include standing permission.");
      }
      if (permissionCount(organizationId, kind) < STANDING_PERMISSION_AFTER) {
        throw new StoreError(
          "limit",
          "Standing permission is offered once three of these were approved as proposed and done.",
        );
      }
      if (currentPermission(organizationId, kind)) {
        throw new StoreError("limit", "Standing permission is already given for these.");
      }
      const given = {
        id: crypto.randomUUID(),
        organization_id: organizationId,
        kind,
        given_by_email: db.emails.get(userId ?? "") ?? null,
        given_at: db.now ?? new Date().toISOString(),
        ended_at: null,
        ended_by_email: null,
        end_reason: null,
        ended_by_action: null,
        given_told_at: null,
        ended_told_at: null,
      };
      db.standingPermissions.push(given);
      return sentPermission(given);
    },

    // Mirrors end_standing_permission().
    async endStandingPermission(organizationId, kind) {
      if (!ownsOrAdmins(organizationId)) return null;
      const permission = currentPermission(organizationId, kind);
      if (!permission) {
        throw new StoreError("limit", "There is no standing permission for these to end.");
      }
      endPermission(permission, "switched_off", userId);
      return sentPermission(permission);
    },

    // Mirrors standing_permission_state() and the policies on standing_permissions.
    async getPermissionState(locationId) {
      const location = readableLocation(locationId);
      if (!location) return null;
      endOffPlan();
      const organizationId = location.organization_id;
      const organization = db.organizations.find((o) => o.id === organizationId);
      return {
        permissions: ACTION_KINDS.flatMap((kind) => {
          const counted = permissionCount(organizationId, kind);
          const standing = currentPermission(organizationId, kind);
          return counted > 0 || standing
            ? [{ kind, counted, standing: standing ? sentPermission(standing) : null }]
            : [];
        }),
        permission_included: organization?.allowances[STANDING_PERMISSION_ALLOWANCE] !== undefined,
        may_change_permission: ownsOrAdmins(organizationId),
      };
    },

    async listPermissionsToTell() {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      endOffPlan();
      return db.standingPermissions
        .filter((kept) => kept.given_told_at === null || (kept.ended_at && !kept.ended_told_at))
        .map((kept) => ({
          permission: sentPermission(kept),
          organization_id: kept.organization_id,
          given_untold: kept.given_told_at === null,
          ended_untold: kept.ended_at !== null && kept.ended_told_at === null,
        }));
    },

    async markPermissionsTold(ids, which, at) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      for (const kept of db.standingPermissions) {
        if (!ids.includes(kept.id)) continue;
        if (which === "given") kept.given_told_at = at;
        else kept.ended_told_at = at;
      }
    },

    async getAction(id) {
      const action = db.actions.find((candidate) => candidate.id === id);
      const readable = userId === null || (action && readsLocation(action.location_id));
      return readable && action ? sentAction(action) : null;
    },

    // Mirrors claim_action(): approved, and nobody on it for the last ten minutes. A counted
    // kind takes one from the month as it is taken, and is failed here when there is no room.
    async claimAction(id) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      // What standing permission approved waits again where that permission no longer stands.
      endOffPlan();
      const now = db.now ?? new Date().toISOString();
      const stale = new Date(Date.parse(now) - 10 * 60_000).toISOString();
      const action = db.actions.find(
        (candidate) =>
          candidate.id === id &&
          candidate.status === "approved" &&
          (candidate.carrying_since === null || candidate.carrying_since < stale) &&
          // Not before it is due.
          !((dueOf(candidate) ?? now) > now),
      );
      const organizationId = db.locations.find(
        (l) => l.id === action?.location_id,
      )?.organization_id;
      if (!action || (organizationId && organizationHeld(organizationId))) return 0;
      if (action.kind === "review_request" && suspensions.suspended(action.location_id)) {
        suspendAction(action);
        return 0;
      }
      const under = db.standingPermissions.find((kept) => kept.id === action.approved_under);
      if (action.approved_under !== null && (action.always_asks || !under || under.ended_at)) {
        returnToWaiting(action);
        return 0;
      }
      const link = reviewLink(id);
      if (link && action.not_before) {
        if (!holdActive(action.not_before)) releaseReview(link, "expire");
        else if (!(await eligibleReview(link))) releaseReview(link, "fail");
        return 0;
      }
      const needed = db.actionKindTerms.get(action.kind)?.allowance;
      if (needed && action.allowance_month === null) {
        const claim = organizationId ? takeAllowance(organizationId, needed, 1) : null;
        if (!claim?.claimed) {
          Object.assign(action, { status: "failed", failed_at: now, failure: NO_ROOM });
          return 0;
        }
        if (claim.allowed !== null) action.allowance_month = thisMonth();
      }
      action.carrying_since = now;
      action.attempts += 1;
      return action.attempts;
    },

    // Mirrors finish_action().
    async finishAction(id, outcome, why) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const action = db.actions.find(
        (candidate) => candidate.id === id && candidate.status === "approved",
      );
      if (!action) return false;
      const now = db.now ?? new Date().toISOString();
      action.carrying_since = null;
      // Nothing was done, so what it took from the month is given back.
      if ((outcome === "failed" || outcome === "out_of_date") && action.allowance_month) {
        const organizationId = db.locations.find(
          (l) => l.id === action.location_id,
        )?.organization_id;
        const needed = db.actionKindTerms.get(action.kind)?.allowance;
        const key = `${organizationId}:${needed}:${action.allowance_month}`;
        db.allowanceUse.set(key, Math.max((db.allowanceUse.get(key) ?? 0) - 1, 0));
        action.allowance_month = null;
      }
      // The task it does the work of is done as of now, unless an earlier action already did it.
      const task = db.recommendations.find((r) => r.id === action.recommendation_id);
      if (outcome === "done" && task && !task.acted_by_action) {
        Object.assign(task, { acted_at: now, acted_by_action: action.id });
      }
      if (outcome === "done") Object.assign(action, { status: "done", done_at: now });
      // Taking one back takes away the mark it put on its task.
      if (outcome === "done" && action.takes_back) {
        for (const marked of db.recommendations.filter(
          (r) => r.acted_by_action === action.takes_back,
        )) {
          Object.assign(marked, { acted_at: null, acted_by_action: null });
        }
        db.promptPages = db.promptPages.filter((page) => page.action_id !== action.takes_back);
      }
      if (outcome === "failed") {
        Object.assign(action, { status: "failed", failed_at: now, failure: why ?? null });
      }
      if (outcome === "out_of_date") {
        Object.assign(action, { status: "lapsed", lapsed_at: now, lapse_reason: "out_of_date" });
      }
      if (outcome === "done" || outcome === "out_of_date") forgetAsked(action);
      if (outcome === "again") action.failure = why ?? null;
      return true;
    },

    async listActionsToTell() {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return db.actions
        .filter(
          (action) =>
            (action.status === "done" && action.told_at === null) ||
            (action.status === "proposed" && action.waiting_told_at === null),
        )
        .sort((a, b) => a.proposed_at.localeCompare(b.proposed_at))
        .flatMap((action) => {
          const location = db.locations.find((l) => l.id === action.location_id);
          return location
            ? [
                {
                  action: sentAction(action),
                  location_name: location.name,
                  organization_id: location.organization_id,
                },
              ]
            : [];
        });
    },

    async markActionsTold(ids, which, at) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      for (const action of db.actions) {
        if (!ids.includes(action.id)) continue;
        if (which === "done") action.told_at = at;
        else action.waiting_told_at = at;
      }
    },

    async isOrganizationHeld(organizationId) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return organizationHeld(organizationId);
    },

    async isLocationHeld(locationId) {
      const location = readableLocation(locationId);
      return location ? organizationHeld(location.organization_id) : false;
    },

    async listUntoldActions() {
      return db.actions
        .filter(
          (action) =>
            action.status === "done" &&
            action.told_at === null &&
            action.done_at !== null &&
            readsLocation(action.location_id),
        )
        .map((action) => ({ location_id: action.location_id, done_at: action.done_at ?? "" }));
    },

    async lapseActions() {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const now = db.now ?? new Date().toISOString();
      const due = db.actions.filter(
        (action) =>
          (action.status === "proposed" && action.lapses_at <= now) ||
          (action.status === "approved" &&
            reviewLink(action.id) &&
            action.not_before &&
            !holdActive(action.not_before)),
      );
      for (const action of due) {
        Object.assign(action, { status: "lapsed", lapsed_at: now, lapse_reason: "expired" });
        const link = reviewLink(action.id);
        if (link) releaseReview(link, "expire");
        forgetAsked(action);
      }
      return due.length;
    },

    // Mirrors drop_expired_seen().
    async dropExpiredSeen() {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const now = db.now ?? new Date().toISOString();
      const due = db.actions.filter(
        (action) => action.seen !== null && action.seen_until !== null && action.seen_until <= now,
      );
      for (const action of due) {
        if (action.status === "proposed") {
          Object.assign(action, { status: "lapsed", lapsed_at: now, lapse_reason: "out_of_date" });
        }
        Object.assign(action, { seen: null, seen_dropped_at: now });
      }
      return due.length;
    },

    async getDraft(id) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const draft = db.drafts.find((candidate) => candidate.id === id);
      return draft ? sentDraft(draft) : null;
    },

    // Mirrors claim_draft(): asked for, and nobody on it for the last ten minutes. It takes one
    // from the month unless this ask holds one, and is failed here when there is no room.
    async claimDraft(id) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const now = db.now ?? new Date().toISOString();
      const stale = new Date(Date.parse(now) - 10 * 60_000).toISOString();
      const draft = db.drafts.find(
        (candidate) =>
          candidate.id === id &&
          candidate.status === "asked" &&
          (candidate.writing_since === null || candidate.writing_since < stale),
      );
      if (!draft || closing(organizationOf(draft.location_id)?.id ?? "")) return 0;
      if (draft.allowance_month === null) {
        const organization = organizationOf(draft.location_id);
        const claim = organization ? takeAllowance(organization.id, DRAFTS_ALLOWANCE, 1) : null;
        if (!claim?.claimed) {
          Object.assign(draft, { status: "failed", writing_since: null, failure: NO_DRAFTS });
          return 0;
        }
        draft.allowance_month = thisMonth();
      }
      draft.writing_since = now;
      draft.attempts += 1;
      return draft.attempts;
    },

    // Mirrors finish_draft().
    async finishDraft(id, result) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const draft = db.drafts.find(
        (candidate) => candidate.id === id && candidate.status === "asked",
      );
      if (!draft) return false;
      draft.writing_since = null;
      if (result.outcome === "written") {
        Object.assign(draft, {
          status: "written",
          text: result.text,
          kind: result.kind,
          model: result.model,
          sample_data: result.sample_data,
          written_at: db.now ?? timestamp(),
          failure: null,
        });
      } else if (result.outcome === "failed") {
        // Nothing was written, so what the ask took from the month is given back.
        if (draft.allowance_month) {
          const key = `${organizationOf(draft.location_id)?.id}:${DRAFTS_ALLOWANCE}:${draft.allowance_month}`;
          db.allowanceUse.set(key, Math.max((db.allowanceUse.get(key) ?? 0) - 1, 0));
        }
        Object.assign(draft, { status: "failed", failure: result.why, allowance_month: null });
      } else {
        draft.failure = result.why;
      }
      return true;
    },

    async listStalledDrafts(before) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return db.drafts
        .filter(
          (draft) =>
            draft.status === "asked" &&
            draft.asked_at < before &&
            (draft.writing_since === null || draft.writing_since < before),
        )
        .map((draft) => draft.id);
    },

    async listStalledActions(before) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return db.actions
        .filter(
          (action) =>
            action.status === "approved" &&
            action.approved_at !== null &&
            action.approved_at < before &&
            (action.carrying_since === null || action.carrying_since < before) &&
            // Nor one not yet due.
            !((dueOf(action) ?? "") > (db.now ?? new Date().toISOString())),
        )
        .map((action) => action.id);
    },

    async getSampleLine(connectionId, externalId) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return db.sampleLines.get(`${connectionId}:${externalId}`) ?? null;
    },

    async setSampleLine(connectionId, externalId, line) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      if (line === null) db.sampleLines.delete(`${connectionId}:${externalId}`);
      else db.sampleLines.set(`${connectionId}:${externalId}`, line);
    },

    async listConnections(organizationId) {
      if (!readsOrg(organizationId)) return [];
      return db.connections
        .filter((connection) => connection.organization_id === organizationId)
        .sort((a, b) => b.connected_at.localeCompare(a.connected_at));
    },

    // Mirrors has_org_role(): the caller's own role, which the operator reading through has not.
    async managesConnections(organizationId) {
      return managesOrg(organizationId);
    },

    async createConnection(connection) {
      if (!managesOrg(connection.organization_id)) return null;
      const from = connection.for_location ?? null;
      if (
        from !== null &&
        !db.locations.some(
          (location) =>
            location.id === from && location.organization_id === connection.organization_id,
        )
      ) {
        return null;
      }
      if (connection.sealed === "") throw new StoreError("unexpected", "made with its sign-in");
      const { sealed, for_location: _, ...row } = connection;
      const made: Connection = {
        ...row,
        status: "working",
        connected_by_email: db.emails.get(userId ?? "") ?? null,
        connected_at: db.now ?? timestamp(),
        removed_by_email: null,
        removal_requested_at: null,
        removed_at: null,
        broken_reason: null,
        broken_at: null,
        paused_at: null,
        removal_reason: null,
        last_synced_at: null,
        choices: [],
        matches: [],
      };
      if (!allowsConnection(connection.organization_id, connection.kind)) {
        throw new StoreError("limit", "This organization's plan does not include this.");
      }
      db.connections.push(made);
      db.connectionSecrets.set(made.id, sealed);
      if (from !== null) db.connectionsFrom.set(made.id, from);
      return made;
    },

    async requestConnectionRemoval(id) {
      const connection = db.connections.find((candidate) => candidate.id === id);
      if (!connection || !managesOrg(connection.organization_id)) return null;
      if (connection.status === "removing" || connection.status === "removed") return connection;
      if (connection.kind === "review_requests")
        stopReviews((at) => connection.matches.some((match) => match.location_id === at));
      return Object.assign(connection, {
        status: "removing",
        removal_reason: "asked",
        removed_by_email: db.emails.get(userId ?? "") ?? null,
        removal_requested_at: db.now ?? timestamp(),
      });
    },

    async getConnection(id) {
      const connection = db.connections.find((candidate) => candidate.id === id);
      const readable = userId === null || (connection && readsOrg(connection.organization_id));
      return (readable && connection) || null;
    },

    async getConnectionSecret(id) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return db.connectionSecrets.get(id) ?? null;
    },

    // Mirrors finish_connection_removal(): only one waiting to be removed loses its sign-in.
    async finishConnectionRemoval(id) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const connection = db.connections.find(
        (candidate) => candidate.id === id && candidate.status === "removing",
      );
      if (!connection) return false;
      // What was synced goes with the sign-in.
      Object.assign(connection, {
        status: "removed",
        removed_at: db.now ?? timestamp(),
        choices: [],
        matches: [],
      });
      db.connectionSecrets.delete(id);
      // An answer subdomain's name is free for anyone again, and a receipt address is nobody's.
      for (const kept of [...db.answerSubdomains, ...db.reviewRequests]) {
        if (kept.connection_id === id && kept.released_at === null) {
          kept.released_at = db.now ?? timestamp();
        }
      }
      return true;
    },

    // Mirrors connections_due_for_sync(): never synced, or most of a day ago. One that only
    // kept failing is still tried.
    async listConnectionsDueForSync(limit) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const before = Date.parse(db.now ?? new Date().toISOString()) - 20 * 3_600_000;
      return db.connections
        .filter(
          (connection) =>
            syncs(connection) &&
            (connection.last_synced_at === null || Date.parse(connection.last_synced_at) < before),
        )
        .sort((a, b) => (a.last_synced_at ?? "").localeCompare(b.last_synced_at ?? ""))
        .slice(0, limit)
        .map((connection) => connection.id);
    },

    async listConnectionsAwaitingFirstSync(after, before) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return db.connections
        .filter(
          (connection) =>
            connection.status === "working" &&
            connection.last_synced_at === null &&
            connection.connected_at > after &&
            connection.connected_at < before,
        )
        .map((connection) => connection.id);
    },

    // Mirrors record_connection_sync(): a match keeps its choice and takes its present name.
    async recordConnectionSync(id, choices) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const connection = db.connections.find(
        (candidate) => candidate.id === id && syncs(candidate),
      );
      if (!connection) return false;
      connection.choices = choices.map((choice) => ({ ...choice }));
      connection.last_synced_at = db.now ?? timestamp();
      // A sync that succeeds mends one that had only kept failing.
      Object.assign(connection, { status: "working", broken_reason: null, broken_at: null });
      db.connectionHealth.delete(id);
      for (const match of connection.matches) {
        const now = choices.find((choice) => choice.id === match.external_id);
        if (now) match.external_label = now.label;
      }
      // Mirrors record_connection_sync(): matched once to where it was made from, if it can be.
      const from = db.connectionsFrom.get(id);
      const [only] = choices;
      if (from !== undefined) {
        const taken = db.connections.some(
          (other) =>
            other.kind === connection.kind &&
            other.matches.some((match) => match.location_id === from),
        );
        if (choices.length === 1 && only && !taken) {
          connection.matches.push({
            location_id: from,
            external_id: only.id,
            external_label: only.label,
            matched_at: db.now ?? timestamp(),
          });
        }
        db.connectionsFrom.delete(id);
      }
      return true;
    },

    // Mirrors match_connection_location(), refusals and all.
    async matchConnectionLocation(connectionId, locationId, externalId) {
      const connection = db.connections.find((candidate) => candidate.id === connectionId);
      const location = db.locations.find((candidate) => candidate.id === locationId);
      if (
        !connection ||
        !managesOrg(connection.organization_id) ||
        location?.organization_id !== connection.organization_id
      ) {
        return null;
      }
      if (connection.status !== "working") {
        throw new StoreError("limit", "This account is not working or not connected any more.");
      }
      const choice = connection.choices.find((candidate) => candidate.id === externalId);
      if (!choice) throw new StoreError("limit", "That is not something this account reaches.");
      if (
        connection.matches.some(
          (match) => match.external_id === externalId && match.location_id !== locationId,
        )
      ) {
        throw new StoreError("limit", "That already belongs to another location.");
      }
      const elsewhere = db.connections.some(
        (other) =>
          other.id !== connectionId &&
          other.kind === connection.kind &&
          other.matches.some((match) => match.location_id === locationId),
      );
      if (elsewhere) {
        throw new StoreError(
          "limit",
          "This location is matched to another account of the same kind.",
        );
      }
      const match = {
        location_id: locationId,
        external_id: externalId,
        external_label: choice.label,
        matched_at: db.now ?? timestamp(),
      };
      connection.matches = [
        ...connection.matches.filter((kept) => kept.location_id !== locationId),
        match,
      ];
      return match;
    },

    async unmatchConnectionLocation(connectionId, locationId) {
      const connection = db.connections.find((candidate) => candidate.id === connectionId);
      if (!connection || !managesOrg(connection.organization_id)) return false;
      const kept = connection.matches.filter((match) => match.location_id !== locationId);
      const taken = kept.length < connection.matches.length;
      connection.matches = kept;
      return taken;
    },

    // Mirrors record_connection_failure(): refused breaks at once, the third failed day breaks.
    async recordConnectionFailure(id, refused) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const connection = db.connections.find((candidate) => candidate.id === id);
      if (!connection || (connection.status !== "working" && connection.status !== "broken")) {
        return null;
      }
      const now = db.now ?? new Date().toISOString();
      const health = db.connectionHealth.get(id) ?? {
        failed_days: 0,
        last_failed_on: null,
        told_at: null,
        reminded_at: null,
      };
      if (refused) {
        const breaks = connection.status === "working" || connection.broken_reason === "failing";
        Object.assign(connection, {
          status: "broken",
          broken_reason: "refused",
          broken_at: breaks ? now : connection.broken_at,
        });
        db.connectionHealth.set(
          id,
          breaks ? { ...health, told_at: null, reminded_at: null } : health,
        );
        return { status: "broken", newly_broken: breaks };
      }
      const today = now.slice(0, 10);
      const days = health.last_failed_on === today ? health.failed_days : health.failed_days + 1;
      const breaks = connection.status === "working" && days >= 3;
      if (breaks) {
        Object.assign(connection, { status: "broken", broken_reason: "failing", broken_at: now });
      }
      db.connectionHealth.set(id, { ...health, failed_days: days, last_failed_on: today });
      return { status: connection.status, newly_broken: breaks };
    },

    async markConnectionTold(id, which, at) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const health = db.connectionHealth.get(id) ?? {
        failed_days: 0,
        last_failed_on: null,
        told_at: null,
        reminded_at: null,
      };
      db.connectionHealth.set(
        id,
        which === "told" ? { ...health, told_at: at } : { ...health, reminded_at: at },
      );
    },

    async listBrokenConnectionsToRemind(before) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return db.connections
        .filter((connection) => {
          const health = db.connectionHealth.get(connection.id);
          return (
            connection.status === "broken" &&
            health?.told_at != null &&
            health.told_at < before &&
            health.reminded_at === null
          );
        })
        .map((connection) => connection.id);
    },

    async listBrokenConnectionsUntold() {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return db.connections
        .filter(
          (connection) =>
            connection.status === "broken" &&
            db.connectionHealth.get(connection.id)?.told_at == null,
        )
        .map((connection) => connection.id);
    },

    // Mirrors expire_paused_connections(): thirty days paused starts the removal.
    async expirePausedConnections() {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const now = db.now ?? new Date().toISOString();
      // An answer subdomain's pages are served, then sent on, for a hundred and twenty days.
      const before = (kind: string) =>
        new Date(Date.parse(now) - (kind === "hosted_pages" ? 120 : 30) * 86_400_000).toISOString();
      const expired = db.connections.filter(
        (connection) =>
          connection.status === "paused" &&
          connection.paused_at !== null &&
          connection.paused_at < before(connection.kind),
      );
      for (const connection of expired) {
        Object.assign(connection, {
          status: "removing",
          removal_reason: "plan",
          removal_requested_at: now,
        });
      }
      return expired.map((connection) => connection.id);
    },

    async listManagerEmails(organizationId) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      // Nobody is emailed about an organization being closed, but by the closing itself.
      if (closing(organizationId)) return [];
      return db.memberships
        .filter((m) => m.organization_id === organizationId && m.role !== "member")
        .flatMap((m) => db.emails.get(m.user_id) ?? []);
    },

    // Mirrors create_answer_subdomain(): a connection with no sign-in, matched to its location.
    async createAnswerSubdomain({ id, location_id, label, target }) {
      const location = db.locations.find((candidate) => candidate.id === location_id);
      if (!location || !managesOrg(location.organization_id)) return null;
      const organization = db.organizations.find((o) => o.id === location.organization_id);
      if (!organization || organization.is_test) {
        throw new StoreError(
          "limit",
          "A test organization's pages would go out under a real domain.",
        );
      }
      if (!allowsConnection(organization.id, "hosted_pages")) {
        throw new StoreError("limit", "This organization's plan does not include hosted pages.");
      }
      const domain = websiteDomain(location.website);
      if (!domain || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) {
        throw new StoreError("limit", "That is not a subdomain of this location's website.");
      }
      const held = (kind: string) =>
        db.connections.some(
          (connection) =>
            connection.kind === kind &&
            connection.status !== "removed" &&
            connection.matches.some((match) => match.location_id === location_id),
        );
      if (held("wordpress") || held("hosted_pages")) {
        throw new StoreError("limit", "This location already publishes its pages somewhere.");
      }
      const hostname = `${label}.${domain}`;
      if (db.answerSubdomains.some((kept) => kept.hostname === hostname && !kept.released_at)) {
        throw new StoreError("conflict", "That subdomain is held by another connection.");
      }
      const now = db.now ?? timestamp();
      const made: Connection = {
        id,
        organization_id: organization.id,
        kind: "hosted_pages",
        label: hostname,
        status: "working",
        connected_by_email: db.emails.get(userId ?? "") ?? null,
        connected_at: now,
        removed_by_email: null,
        removal_requested_at: null,
        removed_at: null,
        broken_reason: null,
        broken_at: null,
        paused_at: null,
        removal_reason: null,
        last_synced_at: null,
        choices: [{ id: hostname, label: hostname }],
        matches: [
          { location_id, external_id: hostname, external_label: hostname, matched_at: now },
        ],
      };
      db.connections.push(made);
      db.answerSubdomains.push({
        connection_id: id,
        organization_id: organization.id,
        location_id,
        hostname,
        target,
        record: null,
        checked_at: null,
        cloudflare_id: null,
        registered_at: null,
        live_at: null,
        live_told_at: null,
        home_links: null,
        released_at: null,
      });
      return made;
    },

    // Mirrors turn_on_review_requests(): a connection with no sign-in, matched to its location.
    async turnOnReviewRequests({ id, location_id, site, reply_to, confirmed }) {
      const location = db.locations.find((candidate) => candidate.id === location_id);
      if (!location || !managesOrg(location.organization_id)) return null;
      const refuse = (why: string) => new StoreError("limit", why);
      if (!allowsConnection(location.organization_id, "review_requests")) {
        throw refuse("This organization's plan does not include review requests.");
      }
      if (db.reviewRequests.some((kept) => kept.location_id === location_id && !kept.released_at)) {
        throw refuse("Review requests are on for this location already.");
      }
      if (location.time_zone === null) {
        throw refuse("Set this location's time zone under Settings first.");
      }
      if (isConfidentialCategory(location.primary_category)) {
        throw refuse(
          "Review requests are not offered to a business whose list of customers is confidential, such as a clinic or a law firm.",
        );
      }
      if (!confirmed) {
        throw refuse(
          "Confirm that your customer list is not confidential, and that your customers expect to hear from you.",
        );
      }
      const listings = db.listings.filter((listing) => listing.location_id === location_id);
      if (!qualifyingSites(listings, []).some((qualifying) => qualifying.site === site)) {
        throw refuse("Choose a site where this location has a listing to be reviewed on.");
      }
      const now = db.now ?? timestamp();
      const made: Connection = {
        id,
        organization_id: location.organization_id,
        kind: "review_requests",
        label: location.name,
        status: "working",
        connected_by_email: db.emails.get(userId ?? "") ?? null,
        connected_at: now,
        removed_by_email: null,
        removal_requested_at: null,
        removed_at: null,
        broken_reason: null,
        broken_at: null,
        paused_at: null,
        removal_reason: null,
        last_synced_at: now,
        choices: [{ id: location_id, label: location.name }],
        matches: [
          { location_id, external_id: location_id, external_label: location.name, matched_at: now },
        ],
      };
      db.connections.push(made);
      db.reviewRequests.push({
        connection_id: id,
        organization_id: location.organization_id,
        location_id,
        receipt_address: newReceiptAddress(),
        address_made_at: now,
        site,
        reply_to: reply_to.trim().toLowerCase(),
        released_at: null,
      });
      return made;
    },

    async getLocationReviewRequests(locationId) {
      if (!readsLocation(locationId)) return null;
      const kept = db.reviewRequests.find(
        (candidate) => candidate.location_id === locationId && candidate.released_at === null,
      );
      const connection = db.connections.find((c) => c.id === kept?.connection_id);
      return kept && connection ? keptReviewRequests(kept, connection) : null;
    },

    // Mirrors replace_receipt_address(): an owner or admin's, while they are not being turned off.
    async replaceReceiptAddress(locationId) {
      const location = db.locations.find((candidate) => candidate.id === locationId);
      if (!location || !managesOrg(location.organization_id)) return null;
      const kept = db.reviewRequests.find(
        (candidate) => candidate.location_id === locationId && candidate.released_at === null,
      );
      const connection = db.connections.find((c) => c.id === kept?.connection_id);
      if (!kept || !connection || ["removing", "removed"].includes(connection.status)) return null;
      Object.assign(kept, {
        receipt_address: newReceiptAddress(),
        address_made_at: db.now ?? timestamp(),
      });
      return keptReviewRequests(kept, connection);
    },

    async getLocationReceipts(locationId, since) {
      if (!readsLocation(locationId)) return { senders: [], contacts: [], dropped: {} };
      const dropped: Partial<Record<ReceiptDrop, number>> = {};
      for (const row of db.receiptDrops) {
        if (row.location_id === locationId && row.day >= since && row.count > 0) {
          dropped[row.reason] = (dropped[row.reason] ?? 0) + row.count;
        }
      }
      return {
        senders: db.receiptSenders
          .filter((sender) => sender.location_id === locationId)
          .sort(
            (a, b) => b.first_seen_at.localeCompare(a.first_seen_at) || a.id.localeCompare(b.id),
          )
          .slice(0, RECEIPTS_LISTED)
          .map(({ organization_id: _org, untold: _untold, ...sender }) => sender),
        // Never the address.
        contacts: db.customerContacts
          .filter((contact) => contact.location_id === locationId)
          .sort((a, b) => b.received_at.localeCompare(a.received_at) || a.id.localeCompare(b.id))
          .slice(0, RECEIPTS_LISTED)
          .map(
            ({ organization_id: _org, location_id: _location, address: _address, ...contact }) =>
              contact,
          ),
        dropped,
      };
    },

    // Mirrors confirm_receipt_sender(): an owner or admin's, once.
    async confirmReceiptSender(id) {
      const sender = db.receiptSenders.find((candidate) => candidate.id === id);
      if (!sender || !managesOrg(sender.organization_id) || sender.status !== "waiting")
        return null;
      Object.assign(sender, {
        status: "confirmed",
        untold: false,
        decided_at: db.now ?? timestamp(),
        decided_by_email: db.emails.get(userId ?? "") ?? null,
      });
      for (const contact of db.customerContacts) {
        if (contact.sender_id === id && contact.status === "held") contact.status = "ready";
      }
      const { organization_id: _org, untold: _untold, ...sent } = sender;
      return sent;
    },

    // Mirrors decline_receipt_sender(): as confirming, and what it sent that was held goes.
    async declineReceiptSender(id) {
      const sender = db.receiptSenders.find((candidate) => candidate.id === id);
      if (!sender || !managesOrg(sender.organization_id) || sender.status !== "waiting")
        return null;
      Object.assign(sender, {
        status: "declined",
        untold: false,
        decided_at: db.now ?? timestamp(),
        decided_by_email: db.emails.get(userId ?? "") ?? null,
      });
      forgetContacts((contact) => contact.sender_id === id && contact.status === "held");
      const { organization_id: _org, untold: _untold, ...sent } = sender;
      return sent;
    },

    async findReceiptAddress(name) {
      const kept = db.reviewRequests.find((candidate) => candidate.receipt_address === name);
      const connection = db.connections.find((c) => c.id === kept?.connection_id);
      const location = db.locations.find((candidate) => candidate.id === kept?.location_id);
      const organization = db.organizations.find((o) => o.id === kept?.organization_id);
      if (!kept || !connection || !location) return null;
      return {
        connection_id: kept.connection_id,
        organization_id: kept.organization_id,
        location_id: location.id,
        on:
          kept.released_at === null &&
          !["paused", "removing", "removed"].includes(connection.status),
        is_test: organization?.is_test ?? false,
        website: location.website,
        time_zone: location.time_zone,
        reply_to: kept.reply_to,
      };
    },

    // Mirrors receive_receipt().
    async receiveReceipt({ connection_id, sender, customer, job_day, sample }) {
      const kept = db.reviewRequests.find((candidate) => candidate.connection_id === connection_id);
      const connection = db.connections.find((c) => c.id === connection_id);
      if (!kept?.location_id || !connection) return "unknown";
      const locationId = kept.location_id;
      if (
        kept.released_at !== null ||
        suspensions.suspended(locationId) ||
        ["paused", "removing", "removed"].includes(connection.status)
      ) {
        countDrop(locationId, "not_on");
        return "not_on";
      }
      const address = sender.toLowerCase();
      let from = db.receiptSenders.find(
        (candidate) => candidate.location_id === locationId && candidate.address === address,
      );
      if (!from) {
        from = {
          id: crypto.randomUUID(),
          organization_id: kept.organization_id,
          location_id: locationId,
          address,
          status: "waiting",
          first_seen_at: db.now ?? timestamp(),
          decided_by_email: null,
          decided_at: null,
          untold: false,
        };
        db.receiptSenders.push(from);
      }
      if (from.status === "declined") {
        countDrop(locationId, "declined_sender");
        return "declined_sender";
      }
      const status = from.status === "confirmed" ? "ready" : "held";
      const customerAddress = customer.toLowerCase();
      if (
        !db.customerContacts.some(
          (contact) =>
            contact.location_id === locationId &&
            contact.address === customerAddress &&
            contact.job_day === job_day,
        )
      ) {
        db.customerContacts.push({
          id: crypto.randomUUID(),
          organization_id: kept.organization_id,
          location_id: locationId,
          sender_id: from.id,
          address: customerAddress,
          masked: maskAddress(customerAddress),
          job_day,
          status,
          sample_data: sample,
          received_at: db.now ?? timestamp(),
        });
      }
      if (status === "held") from.untold = true;
      return status;
    },

    async recordReceiptDrop(locationId, reason) {
      countDrop(locationId, reason);
    },

    async getContactToSend(actionId) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const contactId = db.actions.find((action) => action.id === actionId)?.contact_id;
      const contact = db.customerContacts.find((kept) => kept.id === contactId);
      return contact
        ? {
            address: contact.address,
            organization_id: contact.organization_id,
            sample_data: contact.sample_data,
          }
        : null;
    },

    async getAskingRecord(organizationId, fingerprint) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const of = (kept: { organization_id: string; fingerprint: string }) =>
        kept.organization_id === organizationId && kept.fingerprint === fingerprint;
      const asked = db.askedAddresses.find(of);
      const yearAgo = twelveMonthsBefore(db.now ?? new Date().toISOString());
      return {
        asked_by: asked?.action_id ?? null,
        asked_recently: asked !== undefined && asked.asked_at > yearAgo,
        opted_out: db.optedOutAddresses.some(of) || stopped(fingerprint),
      };
    },

    async marketingRelay(key, secret, update) {
      if (key !== "s".repeat(64)) throw new Error("Invalid stop key");
      const route = [...db.marketingRoutes].find(([, r]) => r.verified && r.secret === secret);
      if (!route) return null;
      for (const [identity, stop] of db.marketingStops) {
        if (stop.business !== route[0]) continue;
        if (update.step === "pickup") {
          if (stop.state === "completed") continue;
          stop.picked = true;
          db.marketingStops.delete(identity);
          db.marketingStops.set(identity, stop);
          return { stop: { id: stop.id, customer: stop.customer } };
        }
        if (stop.id !== update.id || !stop.picked) continue;
        enforceMarketingStop(stop.business);
        if (stop.state !== "completed" && !(stop.state === "failed" && update.step === "received"))
          stop.state = update.step;
        if (update.step === "failed") enforceMarketingStop(stop.business);
        return { stop: null };
      }
      return update.step === "pickup" ? { stop: null } : null;
    },

    async marketingChoice(key, receipt, submit) {
      if (key !== "s".repeat(64)) throw new Error("Invalid stop key");
      const choice = db.reviewChoices.get(receipt);
      if (!choice) return { marketing: "unavailable" };
      const identity = `${choice.business}:${choice.fingerprint}`;
      const stop = db.marketingStops.get(identity);
      if (stop && !db.businessReviewStops.has(identity)) {
        if (submit) throw new Error("Local stop required");
        return { marketing: "unavailable" };
      }
      if (stop) return { marketing: stop.state === "completed" ? "completed" : "pending" };
      const route = db.marketingRoutes.get(choice.business);
      const customer = route?.customers.get(choice.fingerprint);
      if (!route?.verified || !customer) return { marketing: "unavailable" };
      if (!submit) return { marketing: "available" };
      if (!db.businessReviewStops.has(identity)) throw new Error("Local stop required");
      db.marketingStops.set(identity, {
        id: crypto.randomUUID(),
        business: choice.business,
        customer,
        state: "pending",
        due: Date.parse(nowIso()) + route.windowMs,
      });
      return { marketing: "pending" };
    },

    async recordReviewStop(key, message) {
      if (key !== "s".repeat(64)) throw new Error("Invalid stop key");
      if ("delivery" in message) {
        const { action_id, provider_id, event } = message.delivery;
        const action = db.actions.find((a) => a.id === action_id);
        const link = reviewLink(action_id);
        const sent = link?.handoff;
        const org = link && organizationOf(link.locationId);
        if (!org?.is_test || !link) return;
        // Of an email nobody handed over, or of a second one for the same request.
        if (
          (event !== "failed" &&
            (!action?.review_delivery || (sent?.provider ?? provider_id) !== provider_id)) ||
          (!action?.review_delivery && !action?.attempts)
        ) {
          incidents.open({
            kind: action?.review_delivery ? "duplicate" : "unauthorized",
            evidence: [action_id],
          });
          return;
        }
        if (
          !sent ||
          !link?.reservation ||
          !action?.review_delivery ||
          (sent.provider && sent.provider !== provider_id) ||
          ["delivered", "late", "failed"].includes(action.review_delivery)
        )
          return;
        sent.provider = provider_id;
        const expired = Date.parse(nowIso()) >= Date.parse(sent.at) + 86400000;
        action.review_delivery =
          expired && event !== "failed" ? (event === "delivered" ? "late" : "expired") : event;
        const evidence = db.reviewConsents.get(link.token);
        if (evidence) evidence.record.outcome = `sample_${action.review_delivery}`;
        if (action.review_delivery === "delivered") {
          const balance = `${org.id}:review_requests:${link.reservation.scheduled_at.slice(0, 7)}`;
          db.allowanceUse.set(balance, (db.allowanceUse.get(balance) ?? 0) + 1);
        }
        return;
      }
      const worker = memoryStore(db, null);
      if ("choice" in message) {
        const choice = db.reviewChoices.get(message.choice);
        if (!choice || (message.sender && message.sender !== choice.fingerprint))
          throw new Error("Unknown choice");
        if (message.scope === "business") {
          db.businessReviewStops.add(`${choice.business}:${choice.fingerprint}`);
          cancelChoices(
            (c) => c.business === choice.business && c.fingerprint === choice.fingerprint,
          );
        } else cancelChoices((c) => c === choice);
        return;
      }
      if ("opt_out" in message)
        return worker.optOutAddress(message.opt_out.organization_id, message.opt_out.fingerprint);
      return worker.stopAddress(message.stopped.fingerprint, message.stopped.reason);
    },

    // Mirrors opt_out_address().
    async optOutAddress(organizationId, fingerprint) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const there = db.organizations.some((o) => o.id === organizationId);
      const kept = db.optedOutAddresses.some(
        (o) => o.organization_id === organizationId && o.fingerprint === fingerprint,
      );
      if (there && !kept) {
        cancelChoices((c) => c.org === organizationId && c.fingerprint === fingerprint);
        db.optedOutAddresses.push({
          organization_id: organizationId,
          fingerprint,
          opted_out_at: db.now ?? new Date().toISOString(),
        });
      }
    },

    // Mirrors stop_address(): the first reason is kept.
    async stopAddress(fingerprint, reason) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      if (stopped(fingerprint)) return;
      cancelChoices((c) => c.fingerprint === fingerprint);
      db.stoppedAddresses.push({
        fingerprint,
        reason,
        stopped_at: db.now ?? new Date().toISOString(),
      });
    },

    // Mirrors record_found_opened().
    async recordFoundOpened() {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const month = monthIn("UTC", db.now ?? new Date().toISOString());
      const counted = db.foundCounts.get(month) ?? { opened: 0, went_on: 0 };
      db.foundCounts.set(month, { ...counted, opened: counted.opened + 1 });
    },

    // Mirrors record_found_answer().
    async recordFoundAnswer(actionId, given, { sample }) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      if (given.assistant !== null && given.answer !== "assistant") {
        throw new StoreError("unexpected", "Only an assistant answer names an assistant.");
      }
      const at = db.now ?? new Date().toISOString();
      if (!sample) {
        const utc = monthIn("UTC", at);
        const counted = db.foundCounts.get(utc) ?? { opened: 0, went_on: 0 };
        db.foundCounts.set(utc, { ...counted, went_on: counted.went_on + 1 });
      }
      const action = db.actions.find(
        (kept) => kept.id === actionId && kept.kind === "review_request",
      );
      const location = action && db.locations.find((kept) => kept.id === action.location_id);
      if (!location) return "gone";
      if (db.foundAnswered.has(actionId)) return "already";
      db.foundAnswered.add(actionId);
      const month = monthIn(location.time_zone ?? "UTC", at);
      const same = db.foundAnswers.find(
        (kept) =>
          kept.location_id === location.id &&
          kept.month === month &&
          kept.answer === given.answer &&
          kept.assistant === given.assistant &&
          kept.sample_data === sample,
      );
      if (same) same.count += 1;
      else
        db.foundAnswers.push({
          location_id: location.id,
          month,
          ...given,
          count: 1,
          sample_data: sample,
        });
      return "counted";
    },

    async firstReviewInvitationAt(locationId) {
      if (!readableLocation(locationId)) return null;
      return (
        db.actions
          .flatMap((a) =>
            a.location_id === locationId &&
            a.status === "done" &&
            a.kind === "review_request" &&
            a.subject.startsWith("invitation:") &&
            a.done_at
              ? [a.done_at]
              : [],
          )
          .sort()[0] ?? null
      );
    },
    // Mirrors location_found_answers(): as the caller reads, sample data and real apart.
    async getLocationFoundAnswers(locationId, sampleData) {
      const location = readableLocation(locationId);
      if (!location) return [];
      const now = monthIn(location.time_zone ?? "UTC", db.now ?? new Date().toISOString());
      const since = monthsBefore(now, FOUND_MONTHS_SHOWN - 1);
      return db.foundAnswers
        .filter(
          (kept) =>
            kept.location_id === locationId &&
            kept.sample_data === sampleData &&
            kept.month >= since,
        )
        .map(({ month, answer, assistant, count }) => ({ month, answer, assistant, count }))
        .sort(
          (a, b) =>
            a.month.localeCompare(b.month) ||
            a.answer.localeCompare(b.answer) ||
            (a.assistant ?? "").localeCompare(b.assistant ?? ""),
        );
    },

    // Mirrors mark_asked().
    async markAsked(actionId, fingerprint) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const action = db.actions.find((kept) => kept.id === actionId);
      const organizationId = action && organizationOf(action.location_id)?.id;
      if (!organizationId) return;
      const asked_at = db.now ?? new Date().toISOString();
      db.askedAddresses = [
        ...db.askedAddresses.filter(
          (kept) => !(kept.organization_id === organizationId && kept.fingerprint === fingerprint),
        ),
        { organization_id: organizationId, fingerprint, asked_at, action_id: actionId },
      ];
    },

    // Mirrors contacts_to_ask().
    async listContactsToAsk() {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return db.customerContacts
        .filter((contact) => {
          const organization = db.organizations.find((o) => o.id === contact.organization_id);
          const settings = db.reviewRequests.find(
            (kept) => kept.location_id === contact.location_id && kept.released_at === null,
          );
          return (
            contact.status === "ready" &&
            organization?.allowances[REVIEW_REQUESTS_ALLOWANCE] !== undefined &&
            !closing(contact.organization_id) &&
            settings !== undefined &&
            db.connections.find((c) => c.id === settings.connection_id)?.status === "working" &&
            !db.actions.some((action) => action.contact_id === contact.id)
          );
        })
        .sort((a, b) => a.received_at.localeCompare(b.received_at) || a.id.localeCompare(b.id))
        .map(({ id, organization_id, location_id, address, masked, job_day, sample_data }) => ({
          sample_data,
          id,
          organization_id,
          location_id,
          address,
          masked,
          job_day,
        }));
    },

    // Mirrors propose_review_request().
    async proposeReviewRequest(contactId, fingerprint, summary, wording) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const contact = db.customerContacts.find((kept) => kept.id === contactId);
      if (contact?.status !== "ready") return "not_ready";
      if (db.actions.some((action) => action.contact_id === contactId)) return "already_proposed";
      const organization = db.organizations.find((o) => o.id === contact.organization_id);
      const allowance = organization?.allowances[REVIEW_REQUESTS_ALLOWANCE];
      if (!organization || allowance === undefined) return "not_included";
      const settings = db.reviewRequests.find(
        (kept) => kept.location_id === contact.location_id && kept.released_at === null,
      );
      if (
        !settings ||
        suspensions.suspended(contact.location_id) ||
        db.connections.find((c) => c.id === settings.connection_id)?.status !== "working"
      ) {
        return "not_on";
      }
      const zone = db.locations.find((l) => l.id === contact.location_id)?.time_zone ?? "UTC";
      const now = db.now ?? new Date().toISOString();
      const forget = () => {
        forgetContacts((kept) => kept.id === contactId);
      };
      const lapsesAt = atLocalTime(addDays(contact.job_day, 7), "10:00", zone);
      if (Date.parse(lapsesAt) <= Date.parse(now)) {
        forget();
        return "too_late";
      }
      if (stopped(fingerprint)) {
        forget();
        return "stopped";
      }
      const of = (kept: { organization_id: string; fingerprint: string }) =>
        kept.organization_id === organization.id && kept.fingerprint === fingerprint;
      if (db.optedOutAddresses.some(of)) {
        forget();
        return "opted_out";
      }
      const yearAgo = twelveMonthsBefore(now);
      if (db.askedAddresses.some((kept) => of(kept) && kept.asked_at > yearAgo)) {
        forget();
        return "asked_before";
      }
      if (allowance !== true) {
        const used =
          db.allowanceUse.get(`${organization.id}:${REVIEW_REQUESTS_ALLOWANCE}:${thisMonth()}`) ??
          0;
        const outstanding = db.actions.filter(
          (action) =>
            action.kind === "review_request" &&
            (action.status === "approved" ||
              (action.status === "proposed" && action.lapses_at > now)) &&
            action.allowance_month === null &&
            organizationOf(action.location_id)?.id === organization.id,
        ).length;
        if (used + outstanding >= allowedEachMonth(allowance, organization.max_locations)) {
          countDrop(contact.location_id, "allowance_used");
          forget();
          return "allowance_used";
        }
      }
      if (wording === null) return "no_wording";
      const made = await this.proposeAction({
        location_id: contact.location_id,
        kind: "review_request",
        connection_id: settings.connection_id,
        subject: `contact:${contactId}`,
        basis: wording,
        summary,
        seen: { text: null },
        proposed_text: wording,
        written_by: "rule",
      });
      const kept = made && db.actions.find((action) => action.id === made.id);
      if (!kept) return "not_proposed";
      Object.assign(kept, {
        contact_id: contactId,
        not_before: atLocalTime(addDays(contact.job_day, 1), "10:00", zone),
        lapses_at: lapsesAt,
      });
      return kept.status === "approved" ? "approved" : "proposed";
    },

    async dropExpiredHeldContacts() {
      const before = new Date(
        new Date(db.now ?? timestamp()).getTime() - 7 * 86_400_000,
      ).toISOString();
      return forgetContacts((contact) => contact.status === "held" && contact.received_at < before);
    },

    // Mirrors drop_review_addresses(). retireReview() leaves none for a review that was replaced.
    async dropReviewAddresses() {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      let addresses = 0;
      for (const [receipt, { delete_at }] of db.reviewAddresses)
        if (Date.parse(delete_at) <= Date.parse(nowIso()) && db.reviewAddresses.delete(receipt))
          addresses++;
      return addresses;
    },

    async dropSpentContacts() {
      for (const link of db.reviewLinks) {
        if (link.handoff && link.handoff.at <= twelveMonthsBefore(nowIso())) delete link.handoff;
      }
      for (const [token, { record }] of db.reviewConsents)
        if (Date.parse(record.expires_at) <= Date.parse(nowIso())) db.reviewConsents.delete(token);
      db.privacyRequests = db.privacyRequests.filter((r) => r.expires_at > nowIso());
      privacy.forget();
      const now = Date.parse(nowIso());
      return forgetContacts((contact) => {
        const requests = db.actions.filter((action) => action.contact_id === contact.id);
        if (requests.some(({ status }) => status === "proposed" || status === "approved"))
          return false;
        const zone = db.locations.find((l) => l.id === contact.location_id)?.time_zone ?? "UTC";
        return (
          requests.some(
            (action) => action.status !== "failed" || Date.parse(action.lapses_at) <= now,
          ) ||
          (contact.status === "ready" &&
            Date.parse(atLocalTime(addDays(contact.job_day, 7), "10:00", zone)) <= now)
        );
      });
    },

    async listSendersToTell() {
      return db.receiptSenders
        .filter((sender) => sender.status === "waiting" && sender.untold)
        .map(({ organization_id, untold: _untold, ...sender }) => ({
          sender,
          organization_id,
          location_name: db.locations.find((l) => l.id === sender.location_id)?.name ?? "",
        }));
    },

    async markSendersTold(ids) {
      for (const sender of db.receiptSenders) {
        if (ids.includes(sender.id)) sender.untold = false;
      }
    },

    // The one held, or else the one let go last.
    async getLocationAnswerSubdomain(locationId) {
      if (!readsLocation(locationId)) return null;
      const [latest] = db.answerSubdomains
        .filter((kept) => kept.location_id === locationId)
        .sort((a, b) =>
          a.released_at === null
            ? -1
            : b.released_at === null
              ? 1
              : b.released_at.localeCompare(a.released_at),
        );
      const connection = db.connections.find((c) => c.id === latest?.connection_id);
      return latest && connection ? keptAnswerSubdomain(latest, connection) : null;
    },

    // Mirrors match_cloudflare_zones(): one zone, one location, the first made whose website the
    // zone holds, and a match that no longer fits taken away.
    async matchCloudflareZones(connectionId, zones) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const connection = db.connections.find(
        (candidate) =>
          candidate.id === connectionId && candidate.kind === "cloudflare" && syncs(candidate),
      );
      if (!connection) return [];
      connection.choices = zones.map((zone) => ({ ...zone }));
      const hostOfLocation = (locationId: string) =>
        websiteDomain(db.locations.find((l) => l.id === locationId)?.website ?? null);
      const fits = (match: Connection["matches"][number]) => {
        const zone = zones.find((candidate) => candidate.id === match.external_id);
        const host = hostOfLocation(match.location_id);
        return zone !== undefined && host !== null && zoneHolds(zone.label, host);
      };
      for (const gone of connection.matches.filter((match) => !fits(match))) {
        db.fetchReads.delete(`${connectionId}:${gone.location_id}`);
      }
      connection.matches = connection.matches.filter(fits);
      for (const match of connection.matches) {
        match.external_label =
          zones.find((zone) => zone.id === match.external_id)?.label ?? match.external_label;
      }
      const ofOrganization = db.connections.filter(
        (other) =>
          other.kind === "cloudflare" && other.organization_id === connection.organization_id,
      );
      const byLength = [...zones].sort((a, b) => b.label.length - a.label.length);
      for (const zone of byLength) {
        if (ofOrganization.some((other) => other.matches.some((m) => m.external_id === zone.id))) {
          continue;
        }
        const location = db.locations
          .filter((l) => l.organization_id === connection.organization_id)
          .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
          .find((l) => {
            const host = websiteDomain(l.website);
            return (
              host !== null &&
              zoneHolds(zone.label, host) &&
              !db.connections.some(
                (other) =>
                  other.kind === "cloudflare" && other.matches.some((m) => m.location_id === l.id),
              )
            );
          });
        if (location) {
          connection.matches.push({
            location_id: location.id,
            external_id: zone.id,
            external_label: zone.label,
            matched_at: db.now ?? timestamp(),
          });
        }
      }
      return connection.matches.map(
        (match): ZoneMatch => ({
          location_id: match.location_id,
          zone_id: match.external_id,
          zone: match.external_label,
          website: db.locations.find((l) => l.id === match.location_id)?.website ?? null,
          read_through: db.fetchReads.get(`${connectionId}:${match.location_id}`) ?? null,
        }),
      );
    },

    // Mirrors record_site_fetches(): the days given replaced, known fetchers and pages only, fifty
    // pages a day, and nothing for a zone no longer matched to the location.
    async recordSiteFetches(locationId, read, counts) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      if (read.from > read.to || read.to > addDays(read.from, 31)) {
        throw new StoreError(
          "unexpected",
          "Fetches are kept for a run of at most a month of days.",
        );
      }
      if (!db.locations.some((l) => l.id === locationId)) return 0;
      if ("connection_id" in read) {
        const connection = db.connections.find((c) => c.id === read.connection_id);
        if (
          connection?.kind !== "cloudflare" ||
          !syncs(connection) ||
          !connection.matches.some((match) => match.location_id === locationId)
        ) {
          return 0;
        }
      }
      const inRun = (day: string) => day >= read.from && day <= read.to;
      db.siteFetches = db.siteFetches.filter(
        (kept) => kept.location_id !== locationId || !inRun(kept.day),
      );
      const valid = counts
        .map((counted) => ({
          ...counted,
          path: counted.path.slice(0, 200),
          count: Math.round(counted.count),
        }))
        .filter(
          (counted) =>
            inRun(counted.day) &&
            PAGE_FETCHER_KEYS.includes(counted.fetcher) &&
            counted.path.startsWith("/") &&
            counted.count > 0,
        );
      const kept = boundedFetches(valid).map((counted) => ({
        ...counted,
        location_id: locationId,
        sample_data: "sample" in read,
      }));
      db.siteFetches.push(...kept);
      if ("connection_id" in read) {
        const key = `${read.connection_id}:${locationId}`;
        const was = db.fetchReads.get(key);
        db.fetchReads.set(key, was && was > read.to ? was : read.to);
      }
      return kept.length;
    },

    // Mirrors location_site_fetches(): added up as the caller reads, sample data and real apart.
    async getLocationFetches(locationId, since, sampleData) {
      const counted = readsLocation(locationId)
        ? db.siteFetches.filter(
            (kept) =>
              kept.location_id === locationId &&
              kept.day >= since &&
              kept.sample_data === sampleData,
          )
        : [];
      const add = (into: Map<string, number>, key: string, count: number) =>
        into.set(key, (into.get(key) ?? 0) + count);
      const byDay = new Map<string, number>();
      const byPage = new Map<string, number>();
      const others = new Map<string, number>();
      for (const kept of counted) {
        add(byDay, `${kept.day}|${kept.fetcher}`, kept.count);
        if (kept.path) add(byPage, `${kept.fetcher}|${kept.path}`, kept.count);
        else add(others, kept.fetcher, kept.count);
      }
      const split = (key: string) => key.split("|") as [string, string];
      const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
      const pages = [...byPage]
        .map(([key, count]) => {
          const [fetcher, path] = split(key);
          return { fetcher, path, count };
        })
        .sort((a, b) => order(a.fetcher, b.fetcher) || b.count - a.count || order(a.path, b.path));
      const match = db.connections
        .filter((c) => c.kind === "cloudflare")
        .flatMap((c) => c.matches.map((m) => ({ connection: c.id, ...m })))
        .find((m) => m.location_id === locationId);
      return {
        days: [...byDay]
          .sort(([a], [b]) => order(a, b))
          .map(([key, count]) => {
            const [day, fetcher] = split(key);
            return { day, fetcher, count };
          }),
        pages: pages.filter(
          (page, at) =>
            pages.slice(0, at).filter((before) => before.fetcher === page.fetcher).length <
            FETCHED_PAGES_SHOWN,
        ),
        other_pages: [...others]
          .sort(([a], [b]) => order(a, b))
          .map(([fetcher, count]) => ({ fetcher, count })),
        read_through:
          readsLocation(locationId) && match
            ? (db.fetchReads.get(`${match.connection}:${locationId}`) ?? null)
            : null,
      };
    },

    // Mirrors match_analytics_properties(): one property, one location, the first made whose
    // website it measures, no website held twice, and a match that no longer fits taken away.
    async matchAnalyticsProperties(connectionId, properties) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const connection = db.connections.find(
        (candidate) =>
          candidate.id === connectionId &&
          candidate.kind === "google_analytics" &&
          syncs(candidate),
      );
      if (!connection) return [];
      connection.choices = properties.map(({ id, label }) => ({ id, label }));
      const hostOfLocation = (locationId: string) =>
        websiteDomain(db.locations.find((l) => l.id === locationId)?.website ?? null);
      const fits = (match: Connection["matches"][number]) => {
        const property = properties.find((candidate) => candidate.id === match.external_id);
        const host = hostOfLocation(match.location_id);
        return property !== undefined && host !== null && property.hosts.includes(host);
      };
      for (const gone of connection.matches.filter((match) => !fits(match))) {
        db.fetchReads.delete(`${connectionId}:${gone.location_id}`);
      }
      connection.matches = connection.matches.filter(fits);
      for (const match of connection.matches) {
        match.external_label =
          properties.find((property) => property.id === match.external_id)?.label ??
          match.external_label;
      }
      const held = () =>
        db.connections
          .filter(
            (other) =>
              other.kind === "google_analytics" &&
              other.organization_id === connection.organization_id,
          )
          .flatMap((other) => other.matches);
      for (const property of properties) {
        if (held().some((match) => match.external_id === property.id)) continue;
        const location = db.locations
          .filter((l) => l.organization_id === connection.organization_id)
          .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
          .find((l) => {
            const host = websiteDomain(l.website);
            return (
              host !== null &&
              property.hosts.includes(host) &&
              !held().some((match) => hostOfLocation(match.location_id) === host)
            );
          });
        if (location) {
          connection.matches.push({
            location_id: location.id,
            external_id: property.id,
            external_label: property.label,
            matched_at: db.now ?? timestamp(),
          });
        }
      }
      return connection.matches.map(
        (match): PropertyMatch => ({
          location_id: match.location_id,
          property_id: match.external_id,
          read_through: db.fetchReads.get(`${connectionId}:${match.location_id}`) ?? null,
        }),
      );
    },

    // Mirrors record_analytics_visits(): the days given replaced, known assistants and pages only,
    // fifty pages a day, and nothing for a property no longer matched to the location.
    async recordAnalyticsVisits(locationId, read, counts) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      if (read.from > read.to || read.to > addDays(read.from, 31)) {
        throw new StoreError(
          "unexpected",
          "Sessions are kept for a run of at most a month of days.",
        );
      }
      if (!db.locations.some((l) => l.id === locationId)) return 0;
      if ("connection_id" in read) {
        const connection = db.connections.find((c) => c.id === read.connection_id);
        if (
          connection?.kind !== "google_analytics" ||
          !syncs(connection) ||
          !connection.matches.some((match) => match.location_id === locationId)
        ) {
          return 0;
        }
      }
      const inRun = (day: string) => day >= read.from && day <= read.to;
      db.analyticsVisits = db.analyticsVisits.filter(
        (kept) => kept.location_id !== locationId || !inRun(kept.day),
      );
      const valid = counts
        .map((counted) => ({ ...counted, path: counted.path.slice(0, 200) }))
        .filter(
          (counted) =>
            inRun(counted.day) &&
            VISIT_ASSISTANTS.includes(counted.assistant) &&
            (counted.path === "" || counted.path.startsWith("/")) &&
            counted.count > 0,
        );
      const added = new Map<string, AnalyticsVisitCount>();
      for (const day of new Set(valid.map((counted) => counted.day))) {
        const that = valid.filter((counted) => counted.day === day);
        const byPage = new Map<string, number>();
        for (const counted of that) {
          if (counted.path)
            byPage.set(counted.path, (byPage.get(counted.path) ?? 0) + counted.count);
        }
        const pages = new Set(
          [...byPage]
            .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
            .slice(0, MOST_PAGES_A_DAY)
            .map(([path]) => path),
        );
        for (const counted of that) {
          const path = pages.has(counted.path) ? counted.path : "";
          const key = `${day}|${counted.assistant}|${path}`;
          const soFar = added.get(key);
          added.set(key, { ...counted, path, count: (soFar?.count ?? 0) + counted.count });
        }
      }
      const kept = [...added.values()].map((counted) => ({
        ...counted,
        location_id: locationId,
        sample_data: "sample" in read,
      }));
      db.analyticsVisits.push(...kept);
      if ("connection_id" in read) {
        const key = `${read.connection_id}:${locationId}`;
        const was = db.fetchReads.get(key);
        db.fetchReads.set(key, was && was > read.to ? was : read.to);
      }
      return kept.length;
    },

    // Mirrors location_analytics_visits(): added up as the caller reads, sample data and real apart.
    async getLocationAnalyticsVisits(locationId, since, sampleData) {
      const counted = readsLocation(locationId)
        ? db.analyticsVisits.filter(
            (kept) =>
              kept.location_id === locationId &&
              kept.day >= since &&
              kept.sample_data === sampleData,
          )
        : [];
      const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
      const byDay = new Map<string, { day: string; assistant: string; count: number }>();
      const byPage = new Map<string, number>();
      let otherPages = 0;
      for (const { day, assistant, path, count } of counted) {
        const key = `${day}|${assistant}`;
        byDay.set(key, { day, assistant, count: (byDay.get(key)?.count ?? 0) + count });
        if (path) byPage.set(path, (byPage.get(path) ?? 0) + count);
        else otherPages += count;
      }
      return {
        days: [...byDay.values()].sort(
          (a, b) => order(a.day, b.day) || order(a.assistant, b.assistant),
        ),
        pages: [...byPage]
          .map(([path, count]) => ({ path, count }))
          .sort((a, b) => b.count - a.count || order(a.path, b.path))
          .slice(0, PAGES_SHOWN),
        other_pages: otherPages,
      };
    },

    // Mirrors location_page_fetches(): added up for each task and fetcher, as the caller reads.
    async listLocationPageFetches(locationId, since) {
      if (!readsLocation(locationId)) return [];
      const added = new Map<string, TaskPageFetches>();
      for (const counted of db.pageFetches) {
        const page = db.hostedPages.find((candidate) => candidate.id === counted.hosted_page_id);
        if (counted.location_id !== locationId || counted.day < since || !page?.recommendation_id) {
          continue;
        }
        const key = `${page.recommendation_id}:${counted.fetcher}`;
        const so_far = added.get(key);
        added.set(key, {
          recommendation_id: page.recommendation_id,
          fetcher: counted.fetcher,
          count: (so_far?.count ?? 0) + counted.count,
          last_on: so_far && so_far.last_on > counted.day ? so_far.last_on : counted.day,
        });
      }
      return [...added.values()];
    },

    async listPausedAnswerSubdomainsUntold() {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return db.answerSubdomains
        .filter((kept) => {
          const connection = db.connections.find((c) => c.id === kept.connection_id);
          const told = db.pauseTold.get(kept.connection_id);
          return (
            connection?.status === "paused" &&
            connection.paused_at !== null &&
            kept.live_at !== null &&
            (told === undefined || told < connection.paused_at)
          );
        })
        .map((kept) => kept.connection_id);
    },

    async markAnswerSubdomainPauseTold(connectionId) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      db.pauseTold.set(connectionId, db.now ?? new Date().toISOString());
    },

    async getHostedPage(connectionId, slug) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return (
        db.hostedPages.find(
          (page) =>
            page.connection_id === connectionId &&
            page.slug === slug &&
            page.taken_back_at === null,
        ) ?? null
      );
    },

    // Mirrors publish_hosted_page(): an approved action's page, on its live answer subdomain.
    async publishHostedPage(actionId, page) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const action = db.actions.find(
        (candidate) =>
          candidate.id === actionId &&
          candidate.kind === "hosted_page" &&
          candidate.status === "approved",
      );
      const kept = db.answerSubdomains.find(
        (row) =>
          row.connection_id === action?.connection_id &&
          row.location_id === action?.location_id &&
          row.live_at !== null &&
          row.released_at === null,
      );
      if (!action || !kept?.location_id) return null;
      if (
        db.hostedPages.some(
          (other) =>
            other.connection_id === kept.connection_id &&
            other.slug === page.slug &&
            other.taken_back_at === null,
        )
      ) {
        throw new StoreError("conflict", "Another page is served at that address.");
      }
      db.hostedPages.push({
        id: crypto.randomUUID(),
        connection_id: kept.connection_id,
        location_id: kept.location_id,
        recommendation_id: action.recommendation_id,
        action_id: action.id,
        ...page,
        published_at: db.now ?? timestamp(),
        taken_back_at: null,
      });
      return `https://${kept.hostname}/${page.slug}`;
    },

    async takeBackHostedPage(actionId) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const page = db.hostedPages.find(
        (candidate) => candidate.action_id === actionId && candidate.taken_back_at === null,
      );
      if (!page) return false;
      page.taken_back_at = db.now ?? timestamp();
      return true;
    },

    async getAnswerSubdomain(connectionId) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const kept = db.answerSubdomains.find((row) => row.connection_id === connectionId);
      const connection = db.connections.find((c) => c.id === connectionId);
      return kept && connection ? keptAnswerSubdomain(kept, connection) : null;
    },

    // Mirrors record_answer_subdomain_check(): kept as a sync, which also mends a failing one.
    async recordAnswerSubdomainCheck(connectionId, check) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const kept = db.answerSubdomains.find((row) => row.connection_id === connectionId);
      const connection = db.connections.find((c) => c.id === connectionId && syncs(c));
      if (!kept || !connection) return false;
      const now = db.now ?? timestamp();
      Object.assign(kept, {
        record: check.record,
        checked_at: now,
        cloudflare_id: check.cloudflare_id ?? kept.cloudflare_id,
        registered_at: kept.registered_at ?? (check.cloudflare_id ? now : null),
        live_at: kept.live_at ?? (check.live ? now : null),
        home_links: check.home_links ?? kept.home_links,
      });
      Object.assign(connection, {
        last_synced_at: now,
        status: "working",
        broken_reason: null,
        broken_at: null,
      });
      db.connectionHealth.delete(connectionId);
      return true;
    },

    async markAnswerSubdomainTold(connectionId) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const kept = db.answerSubdomains.find((row) => row.connection_id === connectionId);
      if (kept) kept.live_told_at = db.now ?? timestamp();
    },

    async listAnswerSubdomainsToCheck(before) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const since = Date.parse(db.now ?? new Date().toISOString()) - 30 * 86_400_000;
      return db.answerSubdomains
        .filter((kept) => {
          const connection = db.connections.find((c) => c.id === kept.connection_id);
          return (
            connection?.status === "working" &&
            kept.live_at === null &&
            Date.parse(connection.connected_at) > since &&
            (kept.checked_at === null || kept.checked_at < before)
          );
        })
        .map((kept) => kept.connection_id);
    },

    // Mirrors expire_unclaimed_answer_subdomains(): thirty days without starting to work.
    async expireUnclaimedAnswerSubdomains() {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const before = Date.parse(db.now ?? new Date().toISOString()) - 30 * 86_400_000;
      const expired: string[] = [];
      for (const kept of db.answerSubdomains) {
        const connection = db.connections.find((c) => c.id === kept.connection_id);
        if (
          connection &&
          ["working", "broken", "paused"].includes(connection.status) &&
          kept.live_at === null &&
          Date.parse(connection.connected_at) < before
        ) {
          Object.assign(connection, {
            status: "removing",
            removal_reason: "unclaimed",
            removal_requested_at: db.now ?? timestamp(),
          });
          expired.push(connection.id);
        }
      }
      return expired;
    },

    async listLocationConnections(locationId) {
      if (!readsLocation(locationId)) return [];
      return db.connections.flatMap((connection) =>
        connection.matches
          .filter((match) => match.location_id === locationId)
          .map((match) => ({
            connection_id: connection.id,
            kind: connection.kind,
            label: connection.label,
            external_label: match.external_label,
          })),
      );
    },

    async listStalledRemovals(before) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return db.connections
        .filter(
          (connection) =>
            connection.status === "removing" &&
            // A closing removes its own, and names them in its email.
            connection.removal_reason !== "closing" &&
            connection.removal_requested_at !== null &&
            connection.removal_requested_at < before,
        )
        .map((connection) => connection.id);
    },

    async getAllowanceUse(organizationId) {
      if (!readsOrg(organizationId)) return {};
      const prefix = `${organizationId}:`;
      const month = `:${(db.now ?? new Date().toISOString()).slice(0, 7)}`;
      return Object.fromEntries(
        [...db.allowanceUse]
          .filter(([key]) => key.startsWith(prefix) && key.endsWith(month))
          .map(([key, used]) => [key.slice(prefix.length, -month.length), used]),
      );
    },

    async claimAllowance(organizationId, kind, amount = 1) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      if (amount < 1) throw new StoreError("unexpected", "claimed one or more at a time");
      return takeAllowance(organizationId, kind, amount);
    },

    async applyPlan(organizationId, planKey, locations, stronger) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const plan = db.plans.find((candidate) => candidate.key === planKey);
      if (!plan) throw new StoreError("unexpected", `no plan called ${planKey}`);
      const organization = db.organizations.find((o) => o.id === organizationId);
      if (!organization) return null;
      const one = organization.surfaces?.length === 1 ? organization.surfaces : null;
      Object.assign(organization, {
        plan_key: plan.key,
        max_locations: Math.max(plan.included_locations, locations ?? 0),
        max_queries_per_location: plan.max_queries_per_location,
        max_manual_scans_per_month: plan.max_manual_scans_per_month,
        scan_every_days: plan.scan_every_days,
        emails_report: plan.emails_report,
        allowances: { ...plan.allowances },
        surfaces: plan.assistants >= 2 ? ["chatgpt", "claude"] : (one ?? ["chatgpt"]),
        // As the database has it: none where the plan sells none, each once in a fixed order.
        stronger_surfaces:
          plan.allowances[STRONGER_MODELS_ALLOWANCE] === true
            ? PLAN_ASSISTANTS.filter((s) =>
                (stronger ?? organization.stronger_surfaces).includes(s),
              )
            : [],
      });
      fitConnections(organizationId);
      return organization;
    },

    async renameOrganization(id, name) {
      const organization = db.organizations.find((o) => o.id === id && seesOrg(id));
      return organization ? Object.assign(organization, { name }) : null;
    },

    async setOrganizationLimits(id, limits) {
      if (!isOperator) return null;
      const organization = db.organizations.find((o) => o.id === id);
      if (!organization) return null;
      requireAllowances(db, limits.allowances);
      Object.assign(organization, limits, {
        allowances: { ...limits.allowances },
        plan_key: null,
      });
      fitConnections(id);
      return organization;
    },

    async createOrganization(name) {
      if (userId === null) throw new StoreError("forbidden", "not authenticated");
      // One organization for each account, as the database function has it.
      const exempt = db.operators.has(userId) || db.testAccounts.has(userId);
      if (!exempt && db.memberships.some((m) => m.user_id === userId)) {
        throw new StoreError("limit", "This account already has an organization.");
      }
      const organization: Organization = {
        id: crypto.randomUUID(),
        name,
        ...DEFAULT_LIMITS,
        stronger_surfaces: [],
        allowances: db.testAccounts.has(userId) ? testAllowances(db) : {},
        is_test: db.testAccounts.has(userId),
        plan_key: null,
        created_at: timestamp(),
      };
      db.organizations.push(organization);
      db.memberships.push({ organization_id: organization.id, user_id: userId, role: "owner" });
      return organization;
    },

    async listEverySubscription() {
      return [...db.subscriptions]
        .filter(([organizationId]) => readsOrg(organizationId))
        .map(([organization_id, kept]) => ({
          organization_id,
          subscribed: kept.stripe_subscription_id !== null,
        }));
    },

    async setPlan(key, settings) {
      const plan = db.plans.find((candidate) => candidate.key === key);
      if (!isOperator || !plan) return null;
      if (key === "free" && !settings.on_sale) {
        throw new StoreError("limit", "The free plan stays on sale.");
      }
      requireAllowances(db, settings.allowances);
      // As the database function has it: no reduction on the spot where somebody pays, and
      // nothing an open announcement is going to lower may move meanwhile.
      const lowered = reductions(plan, settings);
      const down = Object.keys(lowered).length > 0;
      const paid = (await memoryStore(db, null).listPlanSubscribers(key)).length > 0;
      if (down && key !== "free" && paid) {
        throw new StoreError("limit", "What this plan allows can only be lowered with notice.");
      }
      const open = await this.getOpenLimitChange(key);
      const { allowances: heldKinds, ...heldLimits } = open?.lowered ?? {};
      const held =
        (Object.keys(heldLimits) as (keyof typeof heldLimits)[]).some(
          (field) => settings[field] !== plan[field],
        ) ||
        Object.keys(heldKinds ?? {}).some(
          (kind) => settings.allowances[kind] !== plan.allowances[kind],
        );
      if (held) throw new StoreError("limit", "A reduction has been announced for this plan.");
      if (down && key === "free") {
        const at = db.now ?? new Date().toISOString();
        db.limitChanges.push({
          id: crypto.randomUUID(),
          plan_key: key,
          lowered,
          effective_at: at,
          announced_at: at,
          reminded_at: null,
          called_off_at: null,
          completed_at: at,
        });
      }
      Object.assign(plan, settings, { allowances: { ...settings.allowances } });
      // As the database function does: every organization on the plan takes the new values.
      const worker = memoryStore(db, null);
      for (const organization of db.organizations.filter((o) => o.plan_key === key)) {
        await worker.applyPlan(organization.id, key, organization.max_locations);
      }
      return plan;
    },

    async setPlanPrices(key, version) {
      const plan = db.plans.find((candidate) => candidate.key === key);
      if (!isOperator || !plan) return null;
      if (key === "free") throw new StoreError("limit", "The free plan has no price to change.");
      if (await this.getOpenPriceChange(key)) {
        throw new StoreError("limit", "A price change has been announced for this plan.");
      }
      const was = db.planPrices.get(key);
      if (was?.base) {
        db.pastPrices.unshift({
          plan_key: key,
          price_cents: plan.price_cents,
          extra_location_price_cents: was.extra ? plan.extra_location_price_cents : null,
          stripe_price_id: was.base,
          stripe_extra_location_price_id: was.extra,
          stronger_price_cents: was.stronger ? plan.stronger_price_cents : null,
          stripe_stronger_price_ids: was.stronger ?? null,
        });
      }
      db.planPrices.set(key, {
        base: version.stripe_price_id,
        extra: version.stripe_extra_location_price_id,
        stronger: version.stripe_stronger_price_ids,
      });
      return Object.assign(plan, {
        price_cents: version.price_cents,
        extra_location_price_cents: version.extra_location_price_cents,
        stronger_price_cents: version.stronger_price_cents,
      });
    },

    async getOpenPriceChange(planKey) {
      return (
        db.priceChanges.find(
          (c) => c.plan_key === planKey && c.called_off_at === null && c.completed_at === null,
        ) ?? null
      );
    },

    async announcePriceChange(planKey, effectiveAt) {
      const plan = db.plans.find((candidate) => candidate.key === planKey);
      const ids = db.planPrices.get(planKey);
      if (!isOperator || !plan) return null;
      if (!ids?.base) throw new StoreError("limit", "This plan has no price to move anyone to.");
      if (await this.getOpenPriceChange(planKey)) {
        throw new StoreError("conflict", "price_changes_one_open");
      }
      // As the database function has it: anything dearer than a price it was sold at before.
      const goesUp = db.pastPrices.some(
        (v) =>
          v.plan_key === planKey &&
          (v.price_cents < plan.price_cents ||
            (v.extra_location_price_cents !== null &&
              (ids.extra === null ||
                v.extra_location_price_cents < (plan.extra_location_price_cents ?? 0))) ||
            (v.stronger_price_cents !== null &&
              (!ids.stronger || v.stronger_price_cents < (plan.stronger_price_cents ?? 0)))),
      );
      const now = Date.parse(db.now ?? new Date().toISOString());
      if (goesUp && Date.parse(effectiveAt) < now + 30 * 86_400_000) {
        throw new StoreError("limit", "A price that goes up needs at least 30 days' notice.");
      }
      const change: PriceChange = {
        id: crypto.randomUUID(),
        plan_key: planKey,
        stripe_price_id: ids.base,
        effective_at: effectiveAt,
        announced_at: new Date(now).toISOString(),
        reminded_at: null,
        called_off_at: null,
        completed_at: null,
      };
      db.priceChanges.push(change);
      return change;
    },

    async callOffPriceChange(planKey) {
      const change = await this.getOpenPriceChange(planKey);
      const now = db.now ?? new Date().toISOString();
      if (!isOperator || !change || Date.parse(change.effective_at) <= Date.parse(now)) return null;
      return Object.assign(change, { called_off_at: now });
    },

    async listPlanSubscribers(planKey) {
      return db.organizations
        .filter(
          (o) =>
            o.plan_key === planKey &&
            !o.is_test &&
            readsOrg(o.id) &&
            db.subscriptions.get(o.id)?.stripe_subscription_id,
        )
        .map((organization) => organization.id);
    },

    async listOpenPriceChanges() {
      return db.priceChanges.filter((c) => c.called_off_at === null && c.completed_at === null);
    },

    async listPriceChangeNotices(priceChangeId) {
      if (userId !== null && !isOperator) return [];
      return db.priceChangeNotices.filter((notice) => notice.price_change_id === priceChangeId);
    },

    async getPriceChange(id) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return db.priceChanges.find((change) => change.id === id) ?? null;
    },

    async recordPriceChangeNotice(priceChangeId, organizationId, done) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const kept = db.priceChangeNotices.find(
        (n) => n.price_change_id === priceChangeId && n.organization_id === organizationId,
      );
      if (kept) Object.assign(kept, done);
      else {
        db.priceChangeNotices.push({
          price_change_id: priceChangeId,
          organization_id: organizationId,
          announced_at: null,
          reminded_at: null,
          called_off_at: null,
          moved_at: null,
          skipped: null,
          ...done,
        });
      }
    },

    async markPriceChange(id, what, at) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const change = db.priceChanges.find((candidate) => candidate.id === id);
      if (change)
        Object.assign(change, what === "reminded" ? { reminded_at: at } : { completed_at: at });
    },

    async getOpenLimitChange(planKey) {
      return (
        db.limitChanges.find(
          (c) => c.plan_key === planKey && c.called_off_at === null && c.completed_at === null,
        ) ?? null
      );
    },

    async announceLimitChange(planKey, to, effectiveAt) {
      const plan = db.plans.find((candidate) => candidate.key === planKey);
      if (!isOperator || !plan) return null;
      requireAllowances(db, to.allowances);
      const lowered = reductions(plan, to);
      if (Object.keys(lowered).length === 0) {
        throw new StoreError("limit", "Nothing here is lower than what the plan allows now.");
      }
      const now = Date.parse(db.now ?? new Date().toISOString());
      if (Date.parse(effectiveAt) < now + 30 * 86_400_000) {
        throw new StoreError("limit", "A reduction needs at least 30 days' notice.");
      }
      if (await this.getOpenLimitChange(planKey)) {
        throw new StoreError("conflict", "limit_changes_one_open");
      }
      const change: LimitChange = {
        id: crypto.randomUUID(),
        plan_key: planKey,
        lowered,
        effective_at: effectiveAt,
        announced_at: new Date(now).toISOString(),
        reminded_at: null,
        called_off_at: null,
        completed_at: null,
      };
      db.limitChanges.push(change);
      return change;
    },

    async callOffLimitChange(planKey) {
      const change = await this.getOpenLimitChange(planKey);
      const now = db.now ?? new Date().toISOString();
      if (!isOperator || !change || Date.parse(change.effective_at) <= Date.parse(now)) return null;
      return Object.assign(change, { called_off_at: now });
    },

    async listPlanOrganizations(planKey) {
      return db.organizations
        .filter((o) => o.plan_key === planKey && !o.is_test && readsOrg(o.id))
        .map((organization) => organization.id);
    },

    async listOpenLimitChanges() {
      return db.limitChanges.filter((c) => c.called_off_at === null && c.completed_at === null);
    },

    async getLatestMadeLimitChange(planKey) {
      return (
        db.limitChanges.findLast((c) => c.plan_key === planKey && c.completed_at !== null) ?? null
      );
    },

    async listLimitChangeNotices(limitChangeId) {
      if (userId !== null && !isOperator) return [];
      return db.limitChangeNotices.filter((notice) => notice.limit_change_id === limitChangeId);
    },

    async getLimitChange(id) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return db.limitChanges.find((change) => change.id === id) ?? null;
    },

    async recordLimitChangeNotice(limitChangeId, organizationId, done) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const kept = db.limitChangeNotices.find(
        (n) => n.limit_change_id === limitChangeId && n.organization_id === organizationId,
      );
      if (kept) Object.assign(kept, done);
      else {
        db.limitChangeNotices.push({
          limit_change_id: limitChangeId,
          organization_id: organizationId,
          announced_at: null,
          reminded_at: null,
          called_off_at: null,
          ...done,
        });
      }
    },

    async markLimitChangeReminded(id, at) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const change = db.limitChanges.find((candidate) => candidate.id === id);
      if (change) change.reminded_at = at;
    },

    async applyLimitChange(id) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const now = db.now ?? new Date().toISOString();
      const change = db.limitChanges.find(
        (c) =>
          c.id === id &&
          c.called_off_at === null &&
          c.completed_at === null &&
          Date.parse(c.effective_at) <= Date.parse(now),
      );
      const plan = db.plans.find((candidate) => candidate.key === change?.plan_key);
      if (!change || !plan) return false;
      const { allowances: kinds, ...limits } = change.lowered;
      for (const [field, { to }] of Object.entries(limits)) {
        Object.assign(plan, { [field]: to });
      }
      // A kind taken away leaves the set, and a smaller number replaces the larger.
      plan.allowances = Object.fromEntries(
        Object.entries(plan.allowances).flatMap(([kind, allowance]) => {
          const to = kinds?.[kind]?.to;
          return to === false ? [] : [[kind, to ?? allowance]];
        }),
      );
      for (const organization of db.organizations.filter((o) => o.plan_key === plan.key)) {
        await this.applyPlan(organization.id, plan.key, organization.max_locations);
      }
      change.completed_at = now;
      return true;
    },

    async getPlatformRole(id) {
      // An account reads its own role; the operator can read anyone's.
      if (userId !== null && id !== userId && !isOperator) return null;
      return db.operators.has(id) ? "operator" : db.testAccounts.has(id) ? "test" : null;
    },

    async listEveryOrganization() {
      return db.organizations.filter((organization) => readsOrg(organization.id));
    },

    async listEveryLocation() {
      return db.locations
        .filter((location) => readsOrg(location.organization_id))
        .map(shownLocation);
    },

    async countActiveQueries() {
      const counts: Record<string, number> = {};
      for (const query of db.queries) {
        if (query.is_active && readsLocation(query.location_id)) {
          counts[query.location_id] = (counts[query.location_id] ?? 0) + 1;
        }
      }
      return counts;
    },

    async listLatestOrganizationScans() {
      if (!isOperator) return [];
      const owners = new Map(
        db.locations.map((location) => [location.id, location.organization_id]),
      );
      const seen = new Set<string>();
      return [...db.scans]
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
        .flatMap((scan) => {
          const organization_id = owners.get(scan.location_id);
          if (!organization_id || seen.has(organization_id)) return [];
          seen.add(organization_id);
          return [{ organization_id, status: scan.status, created_at: scan.created_at }];
        });
    },

    async listScansSince(since) {
      return db.scans
        .filter((scan) => scan.created_at >= since && readsLocation(scan.location_id))
        .map((scan) => ({ ...scan, site_check: db.siteChecks.get(scan.id) ?? null }));
    },

    async listUsageByMonth(since) {
      if (userId !== null && !isOperator) return [];
      const totals = new Map<string, UsageByMonth>();
      for (const { surface: _surface, created_at, ...row } of db.usage) {
        if (created_at < since) continue;
        const month = created_at.slice(0, 7);
        const organization_id = "organization_id" in row ? row.organization_id : null;
        const is_audit = "audit_id" in row;
        const key = [month, organization_id, is_audit, row.model].join("|");
        const total = totals.get(key);
        if (total) {
          for (const count of COUNTS) total[count] += row[count];
        } else {
          const { model, calls, input_tokens, cached_input_tokens, output_tokens, searches } = row;
          totals.set(key, {
            month,
            organization_id,
            is_audit,
            model,
            calls,
            input_tokens,
            cached_input_tokens,
            output_tokens,
            searches,
          });
        }
      }
      return [...totals.values()];
    },

    async listEveryAudit() {
      // Only the operator's policy answers on this table.
      return userId === null || isOperator ? db.audits : [];
    },

    async listAccounts() {
      // The function answers the operator and returns nothing to anyone else.
      return isOperator ? db.accounts : [];
    },

    async listEveryMembership() {
      return db.memberships.filter((membership) => readsOrg(membership.organization_id));
    },

    async listPlatformRoles() {
      const roles: Record<string, "operator" | "test"> = {};
      const mine = (id: string) => userId === null || isOperator || id === userId;
      for (const id of db.operators) if (mine(id)) roles[id] = "operator";
      for (const id of db.testAccounts) if (mine(id)) roles[id] = "test";
      return roles;
    },

    async listLocations(organizationId) {
      return db.locations
        .filter(
          (location) => location.organization_id === organizationId && readsOrg(organizationId),
        )
        .map(shownLocation);
    },

    async activateLocation(id, insteadOf) {
      const location = db.locations.find((l) => l.id === id);
      if (!location || !seesLocation(id)) return null;
      if (!location.paused_by_plan) return shownLocation(location);
      const inUse = db.locations.filter(
        (l) => l.organization_id === location.organization_id && !l.paused_by_plan,
      );
      const allowed = limits(location.organization_id).max_locations;
      if (inUse.length >= allowed) {
        const other = inUse.find((l) => l.id === insteadOf);
        if (!other) {
          throw new StoreError("limit", `This organization's plan covers ${allowed} locations.`);
        }
        other.paused_by_plan = true;
        stopReviews((at) => at === other.id);
      }
      location.paused_by_plan = false;
      return shownLocation(location);
    },

    async createLocation(organizationId, input) {
      if (!seesOrg(organizationId)) throw new StoreError("forbidden", "row-level security");
      const allowed = limits(organizationId).max_locations;
      const used = db.locations.filter((l) => l.organization_id === organizationId).length;
      if (used >= allowed) {
        throw new StoreError("limit", `This organization can have ${allowed} locations.`);
      }
      const location: StoredLocation = {
        ...input,
        what_we_do: input.what_we_do ?? null,
        time_zone: input.time_zone ?? null,
        id: crypto.randomUUID(),
        organization_id: organizationId,
        latitude: null,
        longitude: null,
        point_source: null,
        geocoded_from: null,
        paused_by_plan: false,
        last_scanned_at: null,
        created_at: timestamp(),
      };
      db.locations.push(location);
      // As the trigger does: every location has a line from the moment it is made.
      db.visitLines.set(location.id, {
        key: crypto.randomUUID().replaceAll("-", ""),
        key_made_at: location.created_at,
        checked_on: null,
      });
      return shownLocation(location);
    },

    async getLocation(id) {
      const location = readableLocation(id);
      return location ? shownLocation(location) : null;
    },

    async updateLocation(id, input) {
      const location = visibleLocation(id);
      if (!location) return null;
      // As the database does: a detail the input leaves out is not written.
      const { what_we_do, time_zone, ...rest } = input;
      return shownLocation(
        Object.assign(
          location,
          rest,
          what_we_do === undefined ? {} : { what_we_do },
          time_zone === undefined ? {} : { time_zone },
        ),
      );
    },

    async deleteLocation(id) {
      if (!seesLocation(id)) return false;
      db.locations = db.locations.filter((location) => location.id !== id);
      for (const kept of db.reviewSuspensions) if (kept.location_id === id) kept.location_id = null;
      db.reviewLinks = db.reviewLinks.filter((link) => link.locationId !== id);
      for (const [receipt, kept] of db.reviewAddresses)
        if (kept.location === id) db.reviewAddresses.delete(receipt);
      db.visitLines.delete(id);
      db.visits = db.visits.filter((counted) => counted.location_id !== id);
      // Mirrors the triggers on locations: its answer subdomain and its review requests are
      // removed with it, since nothing is left to serve there or ask for, and their connections
      // are matched to nothing any more.
      for (const connection of db.connections) {
        const own = connection.matches.some((match) => match.location_id === id);
        connection.matches = connection.matches.filter((match) => match.location_id !== id);
        if (
          own &&
          (connection.kind === "hosted_pages" || connection.kind === "review_requests") &&
          connection.status !== "removed"
        ) {
          Object.assign(connection, {
            status: "removing",
            removal_reason: "location",
            removal_requested_at: db.now ?? timestamp(),
          });
        }
      }
      for (const kept of db.reviewRequests) {
        if (kept.location_id === id) kept.location_id = null;
      }
      return true;
    },

    async listQueries(locationId) {
      return readsLocation(locationId)
        ? db.queries.filter((query) => query.location_id === locationId)
        : [];
    },

    async createQuery(locationId, input) {
      if (!seesLocation(locationId)) throw new StoreError("forbidden", "row-level security");
      const duplicate = db.queries.some(
        (query) =>
          query.location_id === locationId &&
          query.kind === input.kind &&
          query.text === input.text,
      );
      if (duplicate) throw new StoreError("conflict", "duplicate tracked query");
      requireRoomForQuery(locationId);
      const query: TrackedQuery = {
        ...input,
        id: crypto.randomUUID(),
        location_id: locationId,
        is_active: true,
        set_aside_by_plan: false,
        created_at: timestamp(),
      };
      db.queries.push(query);
      return query;
    },

    async setQueryActive(id, active) {
      const query = db.queries.find((candidate) => candidate.id === id);
      if (!query || !seesLocation(query.location_id)) return null;
      if (active && !query.is_active) requireRoomForQuery(query.location_id);
      query.is_active = active;
      return query;
    },

    async createScan(locationId, trigger, requestedBy) {
      if (!seesLocation(locationId)) throw new StoreError("forbidden", "row-level security");
      if (inFlight(locationId)) throw new StoreError("conflict", "scans_one_in_flight_idx");
      if (trigger === "manual" && db.locations.find((l) => l.id === locationId)?.paused_by_plan) {
        throw new StoreError("limit", "This location is paused.");
      }
      if (trigger === "manual" && requestedBy !== null) {
        const organizationId = db.locations.find((l) => l.id === locationId)?.organization_id ?? "";
        const allowed = limits(organizationId).max_manual_scans_per_month;
        const used = db.scans.filter(
          (scan) =>
            scan.trigger === "manual" &&
            db.requestedBy.has(scan.id) &&
            db.locations.find((l) => l.id === scan.location_id)?.organization_id === organizationId,
        ).length;
        if (used >= allowed) {
          throw new StoreError("limit", `This organization can start ${allowed} manual scans.`);
        }
      }
      const scan: Scan = {
        id: crypto.randomUUID(),
        location_id: locationId,
        status: "queued",
        trigger,
        visibility_score: null,
        error: null,
        sample_data: false,
        tiers: {},
        created_at: timestamp(),
        started_at: null,
        finished_at: null,
      };
      db.scans.push(scan);
      if (requestedBy !== null) db.requestedBy.add(scan.id);
      return scan;
    },

    async listScans(locationId, limit) {
      if (!readsLocation(locationId)) return [];
      return db.scans
        .filter((scan) => scan.location_id === locationId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, limit);
    },

    async getScan(id) {
      const scan = db.scans.find((candidate) => candidate.id === id);
      return scan && readsLocation(scan.location_id) ? scan : null;
    },

    async listScanResults(scanId) {
      const scan = db.scans.find((candidate) => candidate.id === scanId);
      if (!scan || !readsLocation(scan.location_id)) return [];
      return db.results.filter((result) => result.scan_id === scanId);
    },

    async listRecentResults(locationId, scans, sampleData) {
      if (!readsLocation(locationId)) return [];
      // Newest first by insertion, since scans made in the same millisecond share a timestamp.
      return db.scans
        .filter(
          (scan) =>
            scan.location_id === locationId &&
            scan.status === "succeeded" &&
            scan.sample_data === sampleData,
        )
        .reverse()
        .slice(0, Math.max(0, scans))
        .map((scan) => db.results.filter((result) => result.scan_id === scan.id));
    },

    async listResultsAround(locationId, at, scansBefore, scansSince, sampleData) {
      if (!readsLocation(locationId)) return { before: [], since: [] };
      const scans = db.scans
        .filter(
          (scan) =>
            scan.location_id === locationId &&
            scan.status === "succeeded" &&
            scan.sample_data === sampleData,
        )
        .reverse();
      const resultsOf = (list: Scan[]) =>
        list.map((scan) => db.results.filter((result) => result.scan_id === scan.id));
      return {
        before: resultsOf(scans.filter((scan) => scan.created_at < at).slice(0, scansBefore)),
        since: resultsOf(scans.filter((scan) => scan.created_at >= at).slice(0, scansSince)),
      };
    },

    async listRecommendations(locationId) {
      return readsLocation(locationId)
        ? db.recommendations.filter((recommendation) => recommendation.location_id === locationId)
        : [];
    },

    async setRecommendationStatus(id, status) {
      const recommendation = db.recommendations.find((candidate) => candidate.id === id);
      if (!recommendation || !seesLocation(recommendation.location_id)) return null;
      recommendation.status = status;
      return recommendation;
    },

    async setRecommendationActed(id, acted) {
      const recommendation = db.recommendations.find((candidate) => candidate.id === id);
      if (!recommendation || !seesLocation(recommendation.location_id)) return null;
      // Mirrors stamp_recommendation_acted(): what an action did stays marked.
      if (recommendation.acted_by_action) {
        throw new StoreError("limit", "Nearcited did this task, so it stays marked done.");
      }
      recommendation.acted_at = acted ? timestamp() : null;
      return recommendation;
    },

    async createAudit(input) {
      if (!isOperator) return null;
      const audit: MemoryAudit = {
        ...input,
        id: crypto.randomUUID(),
        token: crypto.randomUUID().replaceAll("-", "").repeat(2),
        status: "queued",
        parts: {},
        error: null,
        revoked_at: null,
        created_at: timestamp(),
        expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      };
      db.audits.push(audit);
      const { id, token, business_name, city, region, status, error } = audit;
      const { created_at, expires_at, revoked_at } = audit;
      return {
        id,
        token,
        business_name,
        city,
        region,
        status,
        error,
        created_at,
        expires_at,
        revoked_at,
      };
    },

    // Mirrors location_visits(): the days are counted back from the database's own today, and
    // only a reader of the location has anything to add up.
    async getLocationVisits(locationId, days) {
      const since = new Date(Date.parse(`${today()}T00:00:00Z`) - (days - 1) * 86_400_000)
        .toISOString()
        .slice(0, 10);
      const counted = readsLocation(locationId)
        ? db.visits.filter((kept) => kept.location_id === locationId && kept.day >= since)
        : [];
      const add = (into: Map<string, number>, key: string, count: number) =>
        into.set(key, (into.get(key) ?? 0) + count);
      const byDay = new Map<string, number>();
      const byPage = new Map<string, number>();
      for (const kept of counted) {
        add(byDay, `${kept.day}|${kept.assistant}`, kept.count);
        if (kept.path) add(byPage, kept.path, kept.count);
      }
      return {
        since,
        days: [...byDay]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, count]) => {
            const [day = "", assistant = ""] = key.split("|");
            return { day, assistant, count };
          }),
        pages: [...byPage]
          .map(([path, count]) => ({ path, count }))
          .sort((a, b) => b.count - a.count || a.path.localeCompare(b.path))
          .slice(0, PAGES_SHOWN),
        other_pages: counted
          .filter((kept) => kept.path === "")
          .reduce((sum, kept) => sum + kept.count, 0),
      };
    },

    async getVisitLine(locationId) {
      const line = readsLocation(locationId) ? db.visitLines.get(locationId) : undefined;
      return line ? { location_id: locationId, ...line } : null;
    },

    // Mirrors replace_site_key(): an owner or an admin, and a new key has answered no check.
    async replaceSiteKey(locationId) {
      const location = db.locations.find((candidate) => candidate.id === locationId);
      const line = db.visitLines.get(locationId);
      if (!location || !line || !managesOrg(location.organization_id)) return null;
      Object.assign(line, {
        key: crypto.randomUUID().replaceAll("-", ""),
        key_made_at: db.now ?? timestamp(),
        checked_on: null,
      });
      return { location_id: locationId, ...line };
    },

    // Mirrors record_visit(): anyone holding the key, a page on the location's own site, a plan
    // that includes visits, and the day's ceilings.
    async recordVisit(visit) {
      const locationId = lineOf(visit.key, visit.host);
      const path = visit.path.split("?")[0]?.split("#")[0]?.slice(0, LONGEST_PATH) ?? "";
      if (!locationId || !path.startsWith("/")) return false;
      const day = today();
      const counted = db.visits.filter(
        (kept) => kept.location_id === locationId && kept.day === day,
      );
      if (counted.reduce((sum, kept) => sum + kept.count, 0) >= MOST_VISITS_A_DAY) return false;
      const pages = new Set(counted.map((kept) => kept.path).filter(Boolean));
      const under = pages.has(path) || pages.size < MOST_PAGES_A_DAY ? path : "";
      const kept = counted.find((row) => row.assistant === visit.assistant && row.path === under);
      if (kept) kept.count += 1;
      else {
        db.visits.push({
          location_id: locationId,
          day,
          assistant: visit.assistant,
          path: under,
          count: 1,
        });
      }
      return true;
    },

    // Mirrors check_visit_line().
    async checkVisitLine(line) {
      const locationId = lineOf(line.key, line.host);
      const kept = locationId ? db.visitLines.get(locationId) : undefined;
      if (!kept) return false;
      kept.checked_on = today();
      return true;
    },

    async getAuditByToken(token) {
      // Like the database function, this answers anyone who holds the token.
      const audit = db.audits.find((candidate) => candidate.token === token);
      if (!audit || audit.revoked_at !== null || audit.expires_at <= new Date().toISOString()) {
        return null;
      }
      const { business_name, website, city, region, prompts, samples, status } = audit;
      return {
        business_name,
        website,
        city,
        region,
        prompts,
        samples,
        status,
        parts: audit.parts,
        created_at: audit.created_at,
        expires_at: audit.expires_at,
      };
    },

    async getAudit(id) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      return db.audits.find((candidate) => candidate.id === id) ?? null;
    },

    async recordAuditPart(id, promptIndex, part) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const audit = db.audits.find((candidate) => candidate.id === id);
      if (!audit) throw new StoreError("unexpected", `audit ${id} not found`);
      audit.parts[String(promptIndex)] = part;
      audit.status = Object.keys(audit.parts).length >= audit.prompts.length ? "ready" : "queued";
      audit.error = null;
    },

    async failAudit(id, error) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const audit = db.audits.find((candidate) => candidate.id === id);
      if (audit) Object.assign(audit, { status: "failed", error });
    },

    async failStaleAudits(olderThan, error) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      const stale = db.audits.filter(
        (audit) => audit.status === "queued" && audit.created_at < olderThan,
      );
      for (const audit of stale) Object.assign(audit, { status: "failed", error });
      return stale.length;
    },

    async recordUsage(source, usage) {
      if (userId !== null) throw new StoreError("forbidden", "worker only");
      // As the database's now(), which is the month the spend route reads against.
      const created_at = db.now ?? new Date().toISOString();
      db.usage.push(...usage.map((row) => ({ ...source, ...row, created_at })));
    },

    async setLocationPoint(id, point) {
      // As the database's guard does: a signed-in caller's write leaves the point as it was.
      if (userId !== null) return;
      const location = db.locations.find((candidate) => candidate.id === id);
      if (location) Object.assign(location, point);
    },

    async markScanRunning(id, sampleData) {
      const scan = requireScan(id);
      if (inFlight(scan.location_id, id))
        throw new StoreError("conflict", "scans_one_in_flight_idx");
      Object.assign(scan, {
        status: "running",
        started_at: timestamp(),
        error: null,
        sample_data: sampleData,
      });
    },

    async getSiteCheck(locationId) {
      if (!readsLocation(locationId)) return null;
      const latest = db.scans
        .filter((scan) => scan.location_id === locationId && scan.status === "succeeded")
        .sort((a, b) => (b.finished_at ?? "").localeCompare(a.finished_at ?? ""))[0];
      return (latest && db.siteChecks.get(latest.id)) ?? null;
    },

    async getCitedPages(locationId) {
      if (!readsLocation(locationId)) return [];
      const latest = db.scans
        .filter(
          (scan) =>
            scan.location_id === locationId &&
            scan.status === "succeeded" &&
            (db.citedPages.get(scan.id) ?? null) !== null,
        )
        .sort((a, b) => (b.finished_at ?? "").localeCompare(a.finished_at ?? ""))[0];
      return (latest && db.citedPages.get(latest.id)) ?? [];
    },

    async completeScan(id, outcome) {
      const scan = requireScan(id);
      db.siteChecks.set(id, outcome.site ?? null);
      db.citedPages.set(id, outcome.cited_pages ?? null);
      Object.assign(scan, {
        status: "succeeded",
        visibility_score: outcome.score,
        error: null,
        finished_at: timestamp(),
        // As complete_scan() keeps it: the tier each surface was asked on.
        tiers: Object.fromEntries(
          outcome.results.map((result) => [result.surface, result.tier ?? "standard"]),
        ),
      });
      db.results = db.results
        .filter((result) => result.scan_id !== id)
        .concat(
          outcome.results.map((result) => ({
            ...result,
            // As the database keeps it: a result that does not say was asked on Standard, and
            // showed something.
            tier: result.tier ?? "standard",
            shown: result.shown ?? true,
            id: crypto.randomUUID(),
            scan_id: id,
            sampled_at: timestamp(),
          })),
        );
      const location = db.locations.find((candidate) => candidate.id === scan.location_id);
      if (location) location.last_scanned_at = timestamp();
      // As complete_scan() does: a rule that fires again reopens unless it was dismissed, one
      // that stopped is done, and nothing here touches when a member said the work was done.
      const fired = new Set(outcome.recommendations.map((recommendation) => recommendation.rule));
      for (const derived of outcome.recommendations) {
        const existing = db.recommendations.find(
          (candidate) =>
            candidate.location_id === scan.location_id && candidate.rule === derived.rule,
        );
        if (existing) {
          Object.assign(existing, derived, {
            scan_id: id,
            status: existing.status === "done" ? "open" : existing.status,
          });
        } else {
          db.recommendations.push({
            ...derived,
            id: crypto.randomUUID(),
            location_id: scan.location_id,
            scan_id: id,
            status: "open",
            acted_at: null,
            acted_by_action: null,
            created_at: timestamp(),
          });
        }
      }
      for (const recommendation of db.recommendations) {
        if (
          recommendation.location_id === scan.location_id &&
          recommendation.status === "open" &&
          !fired.has(recommendation.rule)
        ) {
          recommendation.status = "done";
        }
      }
      // As complete_scan() does: clear this location's alerts that ended, then keep the new
      // ones, each once while one for the same thing is current.
      const at = timestamp();
      for (const cleared of outcome.alerts?.clear ?? []) {
        const alert = db.alerts.find(
          (candidate) =>
            candidate.id === cleared.id &&
            candidate.location_id === scan.location_id &&
            candidate.cleared_at === null,
        );
        if (alert) Object.assign(alert, { cleared_at: at, clear_reason: cleared.reason });
      }
      for (const { subject, ...raised } of outcome.alerts?.raise ?? []) {
        const current = db.alerts.some(
          (candidate) =>
            candidate.location_id === scan.location_id &&
            candidate.kind === raised.kind &&
            candidate.subject === subject &&
            candidate.sample_data === scan.sample_data &&
            candidate.cleared_at === null,
        );
        if (current) continue;
        db.alerts.push({
          ...raised,
          id: crypto.randomUUID(),
          location_id: scan.location_id,
          subject,
          sample_data: scan.sample_data,
          scan_id: id,
          raised_at: at,
          cleared_at: null,
          clear_reason: null,
          dismissed_at: null,
          dismissed_by_email: null,
          told_at: null,
          cleared_told_at: null,
        });
      }
    },

    async failScan(id, error) {
      Object.assign(requireScan(id), { status: "failed", error, finished_at: timestamp() });
    },

    async failStaleScans(olderThan, error) {
      const stale = db.scans.filter(
        (scan) =>
          (scan.status === "queued" && scan.created_at < olderThan) ||
          (scan.status === "running" && (scan.started_at ?? scan.created_at) < olderThan),
      );
      for (const scan of stale) {
        Object.assign(scan, { status: "failed", error, finished_at: timestamp() });
      }
      return stale.length;
    },

    async listLocationsDueForScan(limit) {
      return db.locations
        .filter(
          (location) =>
            location.last_scanned_at === null &&
            !closing(location.organization_id) &&
            db.queries.some((query) => query.location_id === location.id && query.is_active),
        )
        .slice(0, limit)
        .map((location) => location.id);
    },

    async listMyRoles() {
      return Object.fromEntries(
        db.memberships
          .filter((m) => m.user_id === userId && !closing(m.organization_id))
          .map((m) => [m.organization_id, m.role]),
      );
    },

    // Mirrors organization_members().
    async listMembers(organizationId) {
      const organization = db.organizations.find((o) => o.id === organizationId);
      if (!organization || closing(organizationId) || !readsOrg(organizationId)) return null;
      return db.memberships
        .filter((m) => m.organization_id === organizationId)
        .map((m) => ({
          user_id: m.user_id,
          email: db.emails.get(m.user_id) ?? null,
          role: m.role,
          joined_at: joinedAt(m),
        }))
        .sort(
          (a, b) =>
            ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) ||
            a.joined_at.localeCompare(b.joined_at),
        );
    },

    async listInvitations(organizationId) {
      if (!(isOperator || ownsOrg(organizationId))) return [];
      return db.invitations
        .filter(
          (i) =>
            i.organization_id === organizationId &&
            (i.outcome === null || i.outcome === "declined"),
        )
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, MOST_INVITATIONS_LISTED);
    },

    // Mirrors my_invitations().
    async listMyInvitations() {
      const mine = myAddress();
      return db.invitations
        .filter((i) => i.email === mine && i.ended_at === null && i.expires_at > nowIso())
        .filter((i) => !closing(i.organization_id))
        .map((i) => ({
          id: i.id,
          organization_id: i.organization_id,
          organization_name: db.organizations.find((o) => o.id === i.organization_id)?.name ?? "",
          role: i.role,
          invited_by_email: i.invited_by_email,
          expires_at: i.expires_at,
        }));
    },

    // Mirrors invite_member().
    async inviteMember(organizationId, email, role) {
      if (!ownsOrg(organizationId) || userId === null) return null;
      const invited = email.trim().toLowerCase();
      if (
        db.memberships.some(
          (m) =>
            m.organization_id === organizationId &&
            db.emails.get(m.user_id)?.trim().toLowerCase() === invited,
        )
      ) {
        throw new StoreError("limit", "They are already in this organization.");
      }
      if (
        db.invitations.some(
          (i) => i.organization_id === organizationId && i.email === invited && i.ended_at === null,
        )
      ) {
        throw new StoreError(
          "limit",
          "That address is already invited. Send the invitation again instead.",
        );
      }
      const now = nowIso();
      if (
        db.invitations.some(
          (i) =>
            i.organization_id === organizationId &&
            i.email === invited &&
            Date.parse(i.sent_at) > Date.parse(now) - 3_600_000,
        )
      ) {
        throw new StoreError(
          "limit",
          "An invitation went to that address less than an hour ago. Try again later.",
        );
      }
      roomToInvite(organizationId);
      for (const declined of db.invitations) {
        if (
          declined.organization_id === organizationId &&
          declined.email === invited &&
          declined.outcome === "declined"
        ) {
          declined.outcome = "cancelled";
          declined.ended_at = now;
        }
      }
      const invitation: Invitation = {
        id: crypto.randomUUID(),
        organization_id: organizationId,
        email: invited,
        role,
        invited_by_email: db.emails.get(userId) ?? null,
        created_at: now,
        sent_at: now,
        expires_at: inDays(now, INVITATION_DAYS),
        ended_at: null,
        outcome: null,
      };
      db.invitations.push(invitation);
      return { ...invitation };
    },

    // Mirrors send_invitation_again().
    async sendInvitationAgain(organizationId, invitationId) {
      if (!ownsOrg(organizationId) || userId === null) return null;
      const kept = db.invitations.find(
        (i) =>
          i.id === invitationId &&
          i.organization_id === organizationId &&
          (i.ended_at === null || i.outcome === "declined"),
      );
      if (!kept) return null;
      const now = nowIso();
      if (Date.parse(kept.sent_at) > Date.parse(now) - 3_600_000) {
        throw new StoreError("limit", "It was sent less than an hour ago. Try again later.");
      }
      if (kept.ended_at !== null || kept.expires_at <= now) roomToInvite(organizationId);
      Object.assign(kept, {
        sent_at: now,
        expires_at: inDays(now, INVITATION_DAYS),
        ended_at: null,
        outcome: null,
        invited_by_email: db.emails.get(userId) ?? null,
      });
      return { ...kept };
    },

    // Mirrors cancel_invitation().
    async cancelInvitation(organizationId, invitationId) {
      if (!ownsOrg(organizationId)) return null;
      const kept = db.invitations.find(
        (i) =>
          i.id === invitationId &&
          i.organization_id === organizationId &&
          (i.ended_at === null || i.outcome === "declined"),
      );
      if (!kept) return null;
      Object.assign(kept, { outcome: "cancelled", ended_at: nowIso() });
      return { ...kept };
    },

    // Mirrors accept_invitation().
    async acceptInvitation(invitationId) {
      if (userId === null) return null;
      const kept = db.invitations.find(
        (i) => i.id === invitationId && i.email === myAddress() && i.ended_at === null,
      );
      if (!kept) return null;
      const now = nowIso();
      if (kept.expires_at <= now) {
        throw new StoreError("limit", "This invitation has expired. Ask for it to be sent again.");
      }
      if (closing(kept.organization_id)) {
        throw new StoreError("limit", "That organization is being closed.");
      }
      if (db.operators.has(userId) || db.testAccounts.has(userId)) {
        throw new StoreError("limit", "This account cannot join an organization.");
      }
      if (db.memberships.some((m) => m.user_id === userId)) {
        throw new StoreError(
          "limit",
          "You already belong to an organization. Leave it, or close it, before joining another.",
        );
      }
      db.memberships.push({
        organization_id: kept.organization_id,
        user_id: userId,
        role: kept.role,
      });
      db.joinedAt.set(`${kept.organization_id}:${userId}`, now);
      Object.assign(kept, { outcome: "accepted", ended_at: now });
      return { ...kept };
    },

    // Mirrors decline_invitation().
    async declineInvitation(invitationId) {
      const kept = db.invitations.find(
        (i) =>
          i.id === invitationId &&
          i.email === myAddress() &&
          i.ended_at === null &&
          i.expires_at > nowIso() &&
          !closing(i.organization_id),
      );
      if (!kept || userId === null) return null;
      Object.assign(kept, { outcome: "declined", ended_at: nowIso() });
      return { ...kept };
    },

    // Mirrors change_member_role().
    async changeMemberRole(organizationId, member, role) {
      if (!ownsOrg(organizationId)) return false;
      if (role !== "owner") keepAnOwner(organizationId, member);
      const kept = db.memberships.find(
        (m) => m.organization_id === organizationId && m.user_id === member,
      );
      if (!kept) return false;
      kept.role = role;
      return true;
    },

    // Mirrors remove_member().
    async removeMember(organizationId, member) {
      if (!ownsOrg(organizationId)) return false;
      keepAnOwner(organizationId, member);
      return removeMembership(organizationId, member);
    },

    // Mirrors leave_organization().
    async leaveOrganization(organizationId) {
      if (userId === null || !seesOrg(organizationId) || closing(organizationId)) return false;
      keepAnOwner(organizationId, userId);
      return removeMembership(organizationId, userId);
    },

    async listOwnerEmails(organizationId) {
      if (closing(organizationId)) return [];
      return db.memberships
        .filter((m) => m.organization_id === organizationId && m.role === "owner")
        .flatMap((m) => db.emails.get(m.user_id) ?? []);
    },
  };
}
