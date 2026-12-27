import type {
  AccountExport,
  AccountFacts,
  Action,
  ActionKind,
  Alert,
  AlertChanges,
  AlertsToTell,
  AllowanceClaim,
  AllowanceUse,
  AnalyticsVisitCount,
  AnswerRecord,
  AuditInput,
  AuditJob,
  AuditPart,
  BusinessDecision,
  BusinessReview,
  CitedPage,
  Connection,
  ConnectionChoice,
  ConnectionKind,
  ConnectionMatch,
  DerivedRecommendation,
  Draft,
  DraftKind,
  FetchCount,
  FoundGiven,
  FoundOutcome,
  Invitation,
  InvitedRole,
  LimitChange,
  LimitChangeNotice,
  Listing,
  Location,
  LocationActions,
  LocationAnalyticsVisits,
  LocationConnection,
  LocationFetches,
  LocationFoundAnswers,
  LocationInput,
  LocationReceipts,
  LocationVisits,
  MarketingChoice,
  MarketingPickup,
  MarketingUpdate,
  Member,
  MemberRole,
  MerchantChange,
  MerchantRenewal,
  MerchantSetup,
  MyInvitation,
  OperatorAudit,
  OperatorFacts,
  Organization,
  OrganizationLimits,
  OwnerTerms,
  OwnReviewSuspension,
  Plan,
  PlanAssistant,
  PlanSettings,
  PlatformRole,
  PriceChange,
  PriceChangeNotice,
  PrivacyAttention,
  PrivacyCase,
  PrivacyChange,
  PrivacyHelp,
  PrivacyPlace,
  PrivacyRecord,
  PrivacyStep,
  PrivacyStepped,
  PromptPage,
  ProviderUsage,
  ReceiptDrop,
  ReceiptSender,
  Recommendation,
  RecommendationStatus,
  ReviewAlert,
  ReviewAppealed,
  ReviewCapacity,
  ReviewChoice,
  ReviewConsent,
  ReviewIncidentStep,
  ReviewIncidentStepped,
  ReviewMonitor,
  ReviewNotices,
  ReviewPlace,
  ReviewStop,
  ReviewSuspension,
  ReviewSuspensionStep,
  ReviewSuspensionStepped,
  SampleHandoff,
  SampleInvitation,
  Scan,
  ScanResult,
  ScanTrigger,
  SeenBefore,
  SiteCheck,
  StandingPermission,
  StopReason,
  StoredAudit,
  SubscriptionFact,
  Surface,
  TaskPageFetches,
  TrackedQuery,
  TrackedQueryInput,
  UsageByMonth,
  VisitAssistant,
  VisitLine,
  WaitingActions,
} from "@nearcited/shared";

/** A scan as the operator's overview reads it: what happened, and what it found of the website. */
export type OperatorScan = OperatorFacts["scans"][number];
/** An audit as it is listed for the operator, before its token is turned into a link. */
export type ListedAudit = Omit<OperatorAudit, "link"> & { token: string };

/** What a set of usage is for: a scan of an organization's location, an audit, or a draft. */
export type UsageSource =
  | { organization_id: string; scan_id: string }
  | { audit_id: string }
  | { organization_id: string; draft_id: string };

/** What became of writing a draft, as the worker reports it. */
export type DraftOutcome =
  | {
      outcome: "written";
      text: string;
      kind: DraftKind;
      /** The model that wrote it. Null for generated sample text. */
      model: string | null;
      sample_data: boolean;
    }
  | { outcome: "failed" | "again"; why: string };

/** Where a location's Google results are checked from, as the worker found it. */
export type LocationPoint = Pick<Location, "latitude" | "longitude" | "point_source"> & {
  geocoded_from: string;
};

/** What the payment provider knows about an organization, as its owner's checkout needs it. */
export interface BillingState {
  organization_id: string;
  is_test: boolean;
  plan_key: string | null;
  /** Null until the organization has been through checkout. */
  stripe_customer_id: string | null;
  /** Null when it has never subscribed, or its subscription has ended. */
  stripe_subscription_id: string | null;
  /** The provider's own word for the subscription: active, past_due, canceled and so on. */
  status: string | null;
}

/** What the worker keeps of a subscription. */
export interface SubscriptionRecord {
  stripe_customer_id: string;
  /** Null once a subscription has ended and before another starts. */
  stripe_subscription_id: string | null;
  status: string | null;
}

/** One set of prices a plan has been sold at, with the payment provider's names for them. */
export interface PriceVersion {
  /** A month, in US cents, for the locations the plan includes. */
  price_cents: number;
  /** A month, in US cents, for each location beyond those. Null when no more could be added. */
  extra_location_price_cents: number | null;
  stripe_price_id: string;
  stripe_extra_location_price_id: string | null;
  /**
   * A month, in US cents, for each location paid for, on each assistant on Stronger. Null when
   * this version sells none.
   */
  stronger_price_cents: number | null;
  /**
   * The provider's price for Stronger on each assistant: the same amount, and a price of its own
   * for each, so the webhook can tell which assistant was paid for. Null with no stronger price.
   */
  stripe_stronger_price_ids: Record<PlanAssistant, string> | null;
}

/** An action its organization's owners are still to be told of, with where it belongs. */
export interface ActionToTell {
  action: Action;
  location_name: string;
  organization_id: string;
}

/** An action for the worker to propose. */
export interface NewAction {
  location_id: string;
  kind: ActionKind;
  connection_id: string | null;
  /** What it is about, so the same thing is not proposed twice. */
  subject: string;
  /** A fingerprint of what the proposal rests on. */
  basis: string;
  summary: string;
  seen: { text: string | null } | null;
  proposed_text: string | null;
  written_by: "rule" | "model";
  /** The task this does the work of, which is marked done when the action is carried out. */
  recommendation_id?: string | null;
  /**
   * Always waits for a member's yes, whatever permission is standing. A reply to a review of three
   * stars or fewer is proposed so.
   */
  always_asks?: boolean;
}

/** Standing permission as a location's Actions tab shows it. */
export type PermissionState = Pick<
  LocationActions,
  "permissions" | "permission_included" | "may_change_permission"
>;

/** A standing permission its organization's owners are still to be told was given, or ended. */
export interface PermissionToTell {
  permission: StandingPermission;
  organization_id: string;
  /** Not yet told it was given. */
  given_untold: boolean;
  /** Ended, and not yet told it ended. */
  ended_untold: boolean;
}

/** A ready customer contact no review request was proposed for yet, as only the worker reads it. */
export interface ContactToAsk {
  id: string;
  sample_data: boolean;
  organization_id: string;
  location_id: string;
  /** The full address. Only the worker reads it, to fingerprint it and to send to it. */
  address: string;
  /** The address as everyone else sees it (`maskAddress`). */
  masked: string;
  /** The day of the job, in the location's time zone, as `YYYY-MM-DD`. */
  job_day: string;
}

/**
 * What proposing a review request for a contact came to (`propose_review_request()`): proposed,
 * or approved by standing permission as it was made; or not, and why. `too_late`, `opted_out`,
 * `asked_before` and `allowance_used` delete the contact, and `allowance_used` counts it for the
 * location.
 */
export const REVIEW_REQUEST_PROPOSALS = [
  "proposed",
  "approved",
  "already_proposed",
  "not_ready",
  "not_included",
  "not_on",
  "too_late",
  "opted_out",
  "asked_before",
  "allowance_used",
  "no_wording",
  "not_proposed",
  "stopped",
] as const;
export type ReviewRequestProposal = (typeof REVIEW_REQUEST_PROPOSALS)[number];

/** A receipt address, as the worker reads it to receive a receipt: whose it is and whether it is on. */
export interface ReceiptAddressOwner {
  connection_id: string;
  organization_id: string;
  location_id: string;
  /** Not turned off, paused or being turned off. */
  on: boolean;
  /** A test organization, whose receipts are generated and never received. */
  is_test: boolean;
  website: string | null;
  time_zone: string | null;
  reply_to: string;
}

/** What a receipt said, as the worker read it, to keep for a location's review requests. */
export interface ReceivedReceipt {
  connection_id: string;
  sender: string;
  customer: string;
  /** `YYYY-MM-DD`, in the location's time zone. */
  job_day: string;
  /** Generated, for a test organization or a deployment on sample data. */
  sample: boolean;
}

/**
 * What became of a receipt kept: a contact `ready`, or `held` for a sender nobody confirmed; or
 * dropped and counted, from a declined sender or for review requests that are not on; or
 * `unknown` review requests.
 */
export const RECEIPT_OUTCOMES = ["ready", "held", "declined_sender", "not_on", "unknown"] as const;
export type ReceiptOutcome = (typeof RECEIPT_OUTCOMES)[number];

/** A sender waiting for an owner or admin, with a receipt held that the owners were not told of. */
export interface SenderToTell {
  sender: ReceiptSender;
  organization_id: string;
  location_name: string;
}

/** A connection to make: its sign-in is already sealed, to the ID given here. */
export interface NewConnection {
  id: string;
  organization_id: string;
  kind: ConnectionKind;
  label: string;
  sealed: string;
  /**
   * The location it was connected from, which must be the organization's own. The first sync
   * matches it there when the account reaches one thing.
   */
  for_location?: string | null;
}

/** Something a connection's sign-in reaches, with the hosts it measures. The hosts are not kept. */
export type ConnectionChoiceWithHosts = ConnectionChoice & { hosts: readonly string[] };

/** A Cloudflare zone matched to a location, as a read of the location's fetches needs it. */
export interface ZoneMatch {
  location_id: string;
  zone_id: string;
  /** The zone's domain. */
  zone: string;
  website: string | null;
  /** The last day (UTC) read through for this location. Null until its first read. */
  read_through: string | null;
}

/**
 * The days a write of a location's counts covers, and where they came from: a read through a
 * connection, or made up for sample data.
 */
export type CountsRead =
  { from: string; to: string; connection_id: string } | { from: string; to: string; sample: true };

/** A location's fetches as the database adds them up, before the page is told where from. */
export type AddedFetches = Pick<LocationFetches, "days" | "pages" | "other_pages" | "read_through">;

/** A Google Analytics property matched to a location, as a read of its sessions needs it. */
export interface PropertyMatch {
  location_id: string;
  property_id: string;
  /** The last day read through for this location. Null until its first read. */
  read_through: string | null;
}

/** A location's sessions as the database adds them up, before the page is told where from. */
export type AddedAnalyticsVisits = Pick<LocationAnalyticsVisits, "days" | "pages" | "other_pages">;

/** An answer subdomain to make for a location: the connection's ID, its name and its target. */
export interface NewAnswerSubdomain {
  id: string;
  location_id: string;
  /** The one word in front of the location's website's domain. The database makes the name. */
  label: string;
  /** The connection's own target under the pages domain. */
  target: string;
}

/**
 * An answer subdomain as the database keeps it, with its connection's standing. A member reads
 * all but `cloudflare_id` and `live_told_at` from the route, which leaves those out.
 */
export interface KeptAnswerSubdomain {
  connection_id: string;
  organization_id: string;
  location_id: string | null;
  hostname: string;
  target: string;
  record: AnswerRecord | null;
  checked_at: string | null;
  /** What Cloudflare calls the custom hostname, once one is registered. */
  cloudflare_id: string | null;
  registered_at: string | null;
  live_at: string | null;
  /** When the owners were emailed that it went live. */
  live_told_at: string | null;
  home_links: boolean | null;
  connected_at: string;
  status: Connection["status"];
  paused_at: string | null;
  removal_reason: Connection["removal_reason"];
  /** When its removal was finished. */
  removed_at: string | null;
}

/**
 * Review requests to turn on for a location: the connection's ID, the site asked for, where
 * replies go, and the owner's word that the list of customers is not confidential.
 */
export interface NewReviewRequests {
  id: string;
  location_id: string;
  site: string;
  reply_to: string;
  confirmed: boolean;
}

/** A location's review requests as the database keeps them, with their connection's standing. */
export interface KeptReviewRequests {
  connection_id: string;
  organization_id: string;
  location_id: string | null;
  /** The name in a receipt address, its subaddress (`receiptAddress`). */
  receipt_address: string;
  address_made_at: string;
  site: string;
  reply_to: string;
  /** When they were turned off and the receipt address let go. */
  released_at: string | null;
  connected_by_email: string | null;
  connected_at: string;
  status: Connection["status"];
  paused_at: string | null;
}

/**
 * An owner's ask to close the account, and how far the worker has got with it. It outlives the
 * organization: what the closing email needs is kept here until it has gone, and then only the
 * fingerprint of the owner's email is kept, for thirty days.
 */
export interface Closing {
  id: string;
  organization_id: string;
  /** Cleared once the closing is finished. */
  organization_name: string | null;
  /** Whose sign-in is deleted. Cleared once the closing is finished. */
  owner_id: string | null;
  /** Where the closing email goes. Cleared once it has gone. */
  owner_email: string | null;
  /** Everyone else in the organization, each sent a note. Cleared once they have been. */
  member_emails: string[];
  asked_at: string;
  /** When the subscription was seen to, whether or not there was one to cancel. */
  cancelled_at: string | null;
  had_subscription: boolean;
  /** The WordPress sites that could not be asked to take their password back. */
  left_at_sites: string[];
  /** The answer subdomains removed, whose DNS records the owner can now delete. */
  hostnames: string[];
  organization_deleted_at: string | null;
  account_deleted_at: string | null;
  /** When the owner's email went, and the note to everyone else, so neither goes twice. */
  told_at: string | null;
  noted_at: string | null;
  finished_at: string | null;
}

/** What the worker writes down as it goes, so that a retry picks up where it stopped. */
export type ClosingProgress = Partial<
  Pick<
    Closing,
    | "cancelled_at"
    | "had_subscription"
    | "left_at_sites"
    | "hostnames"
    | "organization_deleted_at"
    | "account_deleted_at"
    | "told_at"
    | "noted_at"
  >
>;

/**
 * The answer to an ask to close: the closing, or why not. `owners_only` for anyone but an owner,
 * `not_closable` for the operator and a test account, `name_mismatch` for a name that is not the
 * organization's.
 */
export type ClosingAsked =
  { closing_id: string } | { refused: "owners_only" | "not_closable" | "name_mismatch" };

/** A page served on an answer subdomain, as the worker reads it. */
export interface HostedPage {
  id: string;
  connection_id: string;
  location_id: string;
  recommendation_id: string | null;
  /** The action that published it. */
  action_id: string | null;
  slug: string;
  title: string;
  /** The page copy as it was approved. */
  copy: string;
  published_at: string;
  /** When it was taken back. Null while it is served. */
  taken_back_at: string | null;
}

/** What one check of an answer subdomain found. */
export interface AnswerSubdomainCheck {
  /** What the name points at. Null on sample data, where nothing is looked up. */
  record: AnswerRecord | null;
  /** The custom hostname registered at Cloudflare, once there is one. */
  cloudflare_id: string | null;
  /** True once Cloudflare serves it with its certificate. */
  live: boolean;
  /** Whether the business's home page links to it. Null where it was not read. */
  home_links: boolean | null;
}

/** A plan as the payment provider knows it: what it is sold at now, and what it has been. */
export interface PlanPrices {
  key: string;
  on_sale: boolean;
  included_locations: number;
  /** Whether the plan includes stronger models: its `stronger_models` allowance. */
  sells_stronger: boolean;
  /** What a new subscriber pays. Null for a plan that costs nothing, or is not set up yet. */
  current: PriceVersion | null;
  /** Every version it has been sold at, newest first, the current one among them. */
  versions: PriceVersion[];
}

/** "limit" is a usage cap reached. Its message is written for the user and safe to show. */
export type StoreErrorKind = "conflict" | "forbidden" | "limit" | "unexpected";

export class StoreError extends Error {
  constructor(
    readonly kind: StoreErrorKind,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "StoreError";
  }
}

/**
 * A result as a scan keeps it. Left out, as the database keeps it, it was asked on Standard and
 * showed something.
 */
export type NewScanResult = Omit<ScanResult, "id" | "scan_id" | "sampled_at" | "tier" | "shown"> &
  Partial<Pick<ScanResult, "tier" | "shown">>;

export interface CompletedScan {
  score: number | null;
  results: NewScanResult[];
  recommendations: DerivedRecommendation[];
  /** The on-page check this scan made, or null when it made none. Kept with the scan. */
  site?: SiteCheck | null;
  /** What the cited-page check found, a page for each site read, or null when it did not look. */
  cited_pages?: CitedPage[] | null;
  /** The alerts this scan shows have ended, and the ones its rules raise. */
  alerts?: AlertChanges;
}

/**
 * Everything the API and the scan worker need from the database.
 *
 * A store is bound to an identity. One made for a signed-in user only ever sees that user's
 * organizations, because Postgres enforces it; reads of someone else's rows come back empty
 * rather than erroring. One made with the secret key sees everything and is the only kind that
 * can call the worker methods.
 */
/** One visit as the route hands it over: who reported it, from where, and what it worked out. */
export interface VisitReport {
  /** The site's key, as the line on the site carries it. */
  key: string;
  /** The site the report came from, which has to be the location's own. */
  host: string;
  assistant: VisitAssistant;
  /** The page landed on. */
  path: string;
}

export interface Store {
  listOrganizations(): Promise<Organization[]>;
  createOrganization(name: string): Promise<Organization>;
  getOrganization(id: string): Promise<Organization | null>;

  /**
   * Renames an organization. Null when the caller may not: they are not in it, or are a plain
   * member, and only its owners and admins change it.
   */
  /**
   * The plans the caller may read, cheapest first: everything on sale, plus the one their own
   * organization is on if that has been taken off sale. Needs no sign-in.
   */
  listPlans(): Promise<Plan[]>;
  renameOrganization(id: string, name: string): Promise<Organization | null>;
  /** Read the caller's history, optionally accepting exactly the version shown. Owner only. */
  ownerTerms(id: string, acceptVersion?: string): Promise<OwnerTerms | null>;
  /** Verified owners only. No step enables delivery. */
  merchantSetup(locationId: string, change?: MerchantChange): Promise<MerchantSetup | null>;
  /** The caller's own renewal, or the location's prerequisites for the worker. */
  merchantRenewal(locationId: string): Promise<MerchantRenewal | null>;
  issueReviewLink(locationId: string, transactionId: string): Promise<string | null>;
  openReviewLink(token: string): Promise<ReviewChoice | null>;
  reviewCapacity(locationId: string): Promise<ReviewCapacity | null>;
  /** Expire unresolved deliveries and count organizations with repeated uncertainty. */
  settleSampleReviews(): Promise<number>;
  /**
   * Synthetic worker only. A reservation records verification without charging usage. The address
   * given to `prepare` is held for its code, then for the request it verified, and never read back
   * but by the handoff that wins.
   */
  sampleReviewPlace(token: string, change: ReviewPlace): Promise<boolean>;
  /**
   * Verified message fields only when this attempt reached the synthetic provider. An acceptance
   * also hands over the address and deletes it in the same step.
   */
  sampleReviewHandoff(action: string, simulation: SampleHandoff): Promise<SampleInvitation | null>;
  reviewConsent(token: string, fingerprint: string): Promise<ReviewConsent | null>;
  /**
   * What the mailbox behind `fingerprint` may see of one business, after an optional choice.
   * The caller must have verified that mailbox. Null where no business was identified. Worker only.
   */
  privacyCenter(
    fingerprint: string,
    place: PrivacyPlace,
    change?: PrivacyChange,
  ): Promise<PrivacyRecord | null>;
  /**
   * The privacy requests to work, the most urgent first, and those closed within the time an
   * appeal may be made. None says whose it is. Null for anyone but the operator.
   */
  privacyCases(): Promise<PrivacyCase[] | null>;
  /**
   * Takes one step on a privacy request, recorded with who took it, or says why it cannot be
   * taken yet. Null for anyone but the operator, and for a request that is not there.
   */
  privacyStep(id: string, change: PrivacyStep): Promise<PrivacyStepped | null>;
  /** What privacy requests need the owner's help with. Null for anyone but the owner. */
  privacyHelp(organizationId: string): Promise<PrivacyHelp | null>;
  /**
   * The suspensions of review requests in force, and those lifted in the last thirty days: appeals
   * waiting for an answer first. Given a location, only those in force that reach it, another
   * account's of the same business included. Null for anyone but the operator.
   */
  reviewSuspensions(locationId?: string): Promise<ReviewSuspension[] | null>;
  /**
   * Suspends review requests somewhere, or lifts a suspension or turns its appeal down, recorded
   * with who did it. Null for anyone but the operator, and for a place that is not there.
   */
  reviewSuspensionStep(change: ReviewSuspensionStep): Promise<ReviewSuspensionStepped | null>;
  /** The suspensions that reach a location. Null for anyone but an owner. */
  reviewSuspensionsAt(locationId: string): Promise<OwnReviewSuspension[] | null>;
  /** Takes an owner's appeal, or says why not. Null for anyone but an owner. */
  appealReviewSuspension(id: string, statement: string): Promise<ReviewAppealed | null>;
  /**
   * Opens an incident for each safeguard found failing, stops what it calls for, and answers with
   * those the operator has not been told of. `stopKey` is what a report from the email provider
   * would be recorded with, or null where none could be taken. Worker only.
   */
  watchReviews(stopKey: string | null): Promise<ReviewAlert[]>;
  /**
   * Ends what waits under a suspension an incident made. On its own, so that a failure here undoes
   * no suspension. Worker only.
   */
  containReviews(): Promise<void>;
  /** Records that the operator was told. Worker only. */
  reviewAlertsTold(ids: string[]): Promise<void>;
  /** Review requests in counts, and what is wrong with them. Null for anyone but the operator. */
  reviewMonitor(): Promise<ReviewMonitor | null>;
  /** The same, for the daily digest. Worker only. */
  reviewDigest(): Promise<ReviewMonitor>;
  /**
   * Reports an incident or takes one step on it, recorded with who did, or says why it cannot be
   * taken yet. Null for anyone but the operator, and for one that is not there.
   */
  reviewIncidentStep(change: ReviewIncidentStep): Promise<ReviewIncidentStepped | null>;
  /** What an owner is told about a location beside its suspensions. Null for anyone else. */
  reviewNoticesAt(locationId: string): Promise<ReviewNotices | null>;
  /** How many privacy requests are late or a suspected breach. Worker only. */
  privacyAttention(): Promise<PrivacyAttention>;
  /** Members see only status. Only an operator may submit a decision for this revision. */
  businessReview(locationId: string, decision?: BusinessDecision): Promise<BusinessReview | null>;
  /**
   * How many scans by hand count against the organization's plan this calendar month (UTC).
   * Null for an organization the caller cannot read.
   */
  getManualScansUsed(organizationId: string): Promise<number | null>;
  /** A location's actions, newest first, for whoever can read the location. */
  listLocationActions(locationId: string): Promise<Action[]>;
  /**
   * Whether a location's organization is held, for whoever can read the location, so the page
   * can say why an approved action is waiting. False for anyone else.
   */
  isLocationHeld(locationId: string): Promise<boolean>;
  /**
   * Every action that was carried out and whose owners have not been told, with when it was
   * done. For the operator, who reads them all.
   */
  listUntoldActions(): Promise<{ location_id: string; done_at: string }[]>;
  /** How many actions wait for a yes at each of an organization's locations. */
  countWaitingActions(organizationId: string): Promise<WaitingActions>;
  /**
   * A member's yes to an action, with the text changed or not. Null for anyone who is not a
   * member of the location's organization. Throws a limit when it is no longer waiting.
   */
  approveAction(id: string, text?: string): Promise<Action | null>;
  approveReviewRequests(locationId: string): Promise<number | null>;
  /** A member's no, with a reason or without. Null for anyone who is not a member. */
  declineAction(id: string, reason?: string): Promise<Action | null>;
  /**
   * Asks for a failed action again: a new action, approved by whoever asked, that points at the
   * one that failed. Null for anyone who is not a member.
   */
  retryAction(id: string): Promise<Action | null>;
  /**
   * An owner or admin gives standing permission for a kind of action, for the organization. Null
   * for anyone else, the operator included. Refused, as a limit, where the plan does not include
   * it, fewer than three count toward it, or one already stands.
   */
  giveStandingPermission(
    organizationId: string,
    kind: ActionKind,
  ): Promise<StandingPermission | null>;
  /**
   * An owner or admin switches standing permission for a kind off, and what it approved and is
   * not under way waits for a yes again. Null for anyone else. Refused where none stands.
   */
  endStandingPermission(
    organizationId: string,
    kind: ActionKind,
  ): Promise<StandingPermission | null>;
  /** Standing permission for a location's organization, for whoever can read the location. */
  getPermissionState(locationId: string): Promise<PermissionState | null>;
  /**
   * A member asks to have an action that was done taken back: a new action, already approved by
   * them, that puts back what was there before. Null for anyone who is not a member of the
   * location's organization. Throws a limit for one that was not done, one whose record of what
   * it replaced is gone, one of a thing with something open, and one changed since.
   */
  takeBackAction(id: string): Promise<Action | null>;
  /**
   * A location's alerts that the worker has not cleared, newest first, for whoever can read the
   * location. The dismissed ones are among them: a dismissed alert is still current, which is
   * what keeps the same thing from being raised again. Only those from scans of the given kind,
   * since sample scans and real ones never share a window.
   */
  listAlerts(locationId: string, sampleData: boolean): Promise<Alert[]>;
  /**
   * A member's dismissal of an alert. Null for anyone who is not a member of the location's
   * organization. One already dismissed, or already cleared, comes back as it was.
   */
  dismissAlert(id: string): Promise<Alert | null>;
  /** A location's drafts, one for each task that has had one asked for, for whoever can read it. */
  listDrafts(locationId: string): Promise<Draft[]>;
  /**
   * A member's ask for a draft of one task, the first or another. Null for anyone who is not a
   * member of the location's organization. Asking while one is being written is the same ask.
   * Throws a limit when the month has no room.
   */
  askDraft(recommendationId: string): Promise<Draft | null>;
  /** A location's listings, one for each site a member gave one on, for whoever can read it. */
  listListings(locationId: string): Promise<Listing[]>;
  /**
   * A member gives a location's listing on a site, the first time or in place of the one before.
   * Null for anyone who is not a member of the location's organization. Throws a limit when the
   * location holds as many as it may.
   */
  setListing(locationId: string, site: string, url: string): Promise<Listing | null>;
  /**
   * A member takes a location's listing on a site away. False when there was none, and for anyone
   * who is not a member of the location's organization.
   */
  removeListing(locationId: string, site: string): Promise<boolean>;
  /** Where a location's pages are, one for each page task a member gave one for, for whoever can read it. */
  listPromptPages(locationId: string): Promise<PromptPage[]>;
  /**
   * A member gives where the page for a page task is, the first time or in place of the one
   * before. Null for anyone who is not a member of the location's organization, and for a task
   * that is not a page's.
   */
  setPromptPage(recommendationId: string, url: string): Promise<PromptPage | null>;
  /**
   * A member takes where a task's page is away. False when there was none, and for anyone who is
   * not a member of the location's organization.
   */
  removePromptPage(recommendationId: string): Promise<boolean>;
  /**
   * Keeps where a page an action published is, for the task the action does. Worker only. False
   * where the action does no task, or the address is not one to follow over https.
   */
  keepPublishedPage(actionId: string, url: string): Promise<boolean>;
  /**
   * A location's visits from assistants over the last `days` days, today included, added up by
   * day and assistant and by page, for whoever can read the location. For anyone else there is
   * nothing to add up.
   */
  getLocationVisits(locationId: string, days: number): Promise<LocationVisits>;
  /** A location's line, for whoever can read the location. Null for anyone else. */
  getVisitLine(locationId: string): Promise<VisitLine | null>;
  /**
   * An owner or an admin gives a location a new site key. The old one then counts nothing. Null
   * for anyone else, a member, the operator and the worker included.
   */
  replaceSiteKey(locationId: string): Promise<VisitLine | null>;
  /** An organization's connections, removed ones included, newest first. */
  listConnections(organizationId: string): Promise<Connection[]>;
  /** Whether the caller may connect and remove for the organization: its owner or an admin. */
  managesConnections(organizationId: string): Promise<boolean>;
  /**
   * Makes a connection with its sealed sign-in. The caller chooses the ID, because the sign-in
   * is sealed to it. Null for anyone but the organization's owner or an admin.
   */
  createConnection(connection: NewConnection): Promise<Connection | null>;
  /**
   * Asks for a connection to be removed: it stops being used at once, and the worker finishes
   * the job. Null for anyone but an owner or admin of its organization.
   */
  requestConnectionRemoval(id: string): Promise<Connection | null>;
  /**
   * Says which of a connection's choices is a location's, replacing what was said before. Null
   * for anyone but an owner or admin of the connection's organization, and for a location that
   * is not that organization's. Throws a limit, with the reason, for a choice the account does
   * not reach or that is already taken.
   */
  matchConnectionLocation(
    connectionId: string,
    locationId: string,
    externalId: string,
  ): Promise<ConnectionMatch | null>;
  /** Takes a location's match away. False when there was none, or the caller may not. */
  unmatchConnectionLocation(connectionId: string, locationId: string): Promise<boolean>;
  /** The connected accounts a location is matched to, for whoever can read the location. */
  listLocationConnections(locationId: string): Promise<LocationConnection[]>;
  /**
   * Makes an answer subdomain for a location, as a connection matched to it with no sign-in.
   * Null for anyone but an owner or admin of its organization. Throws a `conflict` where another
   * connection holds the name, and a `limit` for anything else that stands in the way.
   */
  createAnswerSubdomain(subdomain: NewAnswerSubdomain): Promise<Connection | null>;
  /**
   * A location's answer subdomain: the one it has, or else the last one it had, which is then
   * removed. For whoever can read the location.
   */
  getLocationAnswerSubdomain(locationId: string): Promise<KeptAnswerSubdomain | null>;
  /**
   * Turns a location's review requests on, as a connection matched to it with no sign-in and a
   * new receipt address. Null for anyone but an owner or admin of its organization. Throws a
   * `limit` with the reason for anything that stands in the way.
   */
  turnOnReviewRequests(requests: NewReviewRequests): Promise<Connection | null>;
  /** A location's review requests while they are on, for whoever can read the location. */
  getLocationReviewRequests(locationId: string): Promise<KeptReviewRequests | null>;
  /**
   * Gives a location's review requests a new receipt address; the old one is nobody's from then
   * on. Null for anyone but an owner or admin, and where they are not on.
   */
  replaceReceiptAddress(locationId: string): Promise<KeptReviewRequests | null>;
  /**
   * A location's receipts for whoever can read it: its senders, its latest contacts masked
   * (`RECEIPTS_LISTED`, newest first), and how many receipts were dropped since `since`
   * (`YYYY-MM-DD`), by reason. Nothing carries a contact's full address.
   */
  getLocationReceipts(
    locationId: string,
    since: string,
  ): Promise<Omit<LocationReceipts, "can_manage">>;
  /**
   * Confirms a waiting sender, which makes what it sent that was held ready. Null for anyone but
   * an owner or admin of its organization, and for a sender not waiting.
   */
  confirmReceiptSender(id: string): Promise<ReceiptSender | null>;
  /**
   * Declines a waiting sender, which deletes what it sent that was held. Null as for confirming.
   */
  declineReceiptSender(id: string): Promise<ReceiptSender | null>;
  /** Whose a receipt address is, by its name (`receiptName`). Worker only. */
  findReceiptAddress(name: string): Promise<ReceiptAddressOwner | null>;
  /** Keeps what a receipt said, as a contact held or ready, or counts it dropped. Worker only. */
  receiveReceipt(receipt: ReceivedReceipt): Promise<ReceiptOutcome>;
  /** Counts a receipt dropped for a location today. Worker only. */
  recordReceiptDrop(locationId: string, reason: ReceiptDrop): Promise<void>;
  /**
   * Deletes every contact held seven days with nobody confirming its sender. Returns how many.
   * Worker only.
   */
  dropExpiredHeldContacts(): Promise<number>;
  /**
   * Deletes every contact whose request failed or was never made once the week after the job is
   * over. The rest went as their request ended. The fingerprints stay, except those past their own
   * term. Returns how many. Worker only.
   */
  dropSpentContacts(): Promise<number>;
  /**
   * Deletes every address typed for a simulated review request that is past its deadline or whose
   * business review no longer stands. Returns how many. Worker only.
   */
  dropReviewAddresses(): Promise<number>;
  /**
   * The ready customer contacts no review request was proposed for yet, where the plan includes
   * review requests and the location's are on, oldest first. Worker only.
   */
  listContactsToAsk(): Promise<ContactToAsk[]>;
  /**
   * Proposes asking one contact for a review: `fingerprint` is the keyed fingerprint of its
   * address, `summary` the sentence a member is shown and `wording` the email as its owner
   * approved it, or null where the location has no review form left to send anyone to. Worker
   * only.
   */
  proposeReviewRequest(
    contactId: string,
    fingerprint: string,
    summary: string,
    wording: string | null,
  ): Promise<ReviewRequestProposal>;
  /**
   * The customer a review request asks, by the request: the full address, whose contact it is and
   * whether it was made up. Null once the contact is deleted. Worker only.
   */
  getContactToSend(
    actionId: string,
  ): Promise<{ address: string; organization_id: string; sample_data: boolean } | null>;
  /**
   * What an organization's record says of an address, by its keyed fingerprint: the request that
   * last asked it, whether that was within twelve months, and whether it may not be asked: it
   * opted out of the organization, or bounced hard or complained, which counts for every one.
   * Worker only.
   */
  getAskingRecord(
    organizationId: string,
    fingerprint: string,
  ): Promise<{ asked_by: string | null; asked_recently: boolean; opted_out: boolean }>;
  /** Records that a review request asked its address, once the email went. Worker only. */
  markAsked(actionId: string, fingerprint: string): Promise<void>;
  /**
   * Records that an address opted out of an organization's review requests, by its keyed
   * fingerprint. Nothing for an organization that is not there. Worker only.
   */
  optOutAddress(organizationId: string, fingerprint: string): Promise<void>;
  /** Anonymous client with a dedicated write capability. No mailbox lookup. */
  recordReviewStop(key: string, message: ReviewStop): Promise<void>;
  marketingChoice(key: string, receipt: string, submit: boolean): Promise<MarketingChoice>;
  marketingRelay(
    key: string,
    secret: string,
    update: MarketingUpdate,
  ): Promise<MarketingPickup | null>;
  /**
   * Records that an address bounced hard or complained about a review request, by its keyed
   * fingerprint: no organization asks it again. Worker only.
   */
  stopAddress(fingerprint: string, reason: StopReason): Promise<void>;
  /**
   * Counts an opening of the question on the way to a review form, for the deployment this month
   * (UTC). Worker only.
   */
  recordFoundOpened(): Promise<void>;
  /**
   * Counts a found answer for a review request, by its action: unless `sample`, once more for the
   * deployment this month as going on to the form, whatever becomes of the answer, and the first
   * time for the action only, for its location in the location's month, as sample data where
   * `sample`. Says what became of it (`FoundOutcome`). Worker only.
   */
  recordFoundAnswer(
    actionId: string,
    given: FoundGiven,
    options: { sample: boolean },
  ): Promise<FoundOutcome>;
  /**
   * A location's found answers over the months shown (`FOUND_MONTHS_SHOWN`, this one included, in
   * the location's time zone), of sample data or not, for whoever can read the location. For
   * anyone else there are none.
   */
  getLocationFoundAnswers(
    locationId: string,
    sampleData: boolean,
  ): Promise<LocationFoundAnswers["months"]>;
  firstReviewInvitationAt(locationId: string): Promise<string | null>;
  /** The senders waiting with a receipt held that their owners were not told of. Worker only. */
  listSendersToTell(): Promise<SenderToTell[]>;
  /** Keeps that the owners were told these senders wait. Worker only. */
  markSendersTold(ids: string[]): Promise<void>;
  /**
   * How much of each counted allowance an organization has used this calendar month (UTC), by
   * kind. A kind with none used is absent, and so is everything where the caller cannot read the
   * organization.
   */
  getAllowanceUse(organizationId: string): Promise<AllowanceUse>;
  /** The plans the caller may read, with the payment provider's names for their prices. */
  listPlanPrices(): Promise<PlanPrices[]>;
  /**
   * What the payment provider knows about an organization. Only its owner's call is answered:
   * for anyone else, the operator included, it returns null.
   */
  getBillingState(organizationId: string): Promise<BillingState | null>;
  /**
   * Everything an organization holds, for its owner to download. Only an owner's call is
   * answered: for anyone else, the operator included, it returns null.
   */
  exportOrganization(organizationId: string): Promise<AccountExport | null>;
  /**
   * Asks for the organization to be closed, as its owner, who types its name. Marks it closing and
   * every connection of it for removal, and keeps what the worker needs. Asking again for one
   * already closing gives the same closing.
   */
  requestClosing(organizationId: string, name: string): Promise<ClosingAsked>;
  /** The caller's own role in each of their organizations, by its ID. */
  listMyRoles(): Promise<Record<string, MemberRole>>;
  /** Who is in an organization. A member's call and the operator's; null for anyone else. */
  listMembers(organizationId: string): Promise<Member[] | null>;
  /**
   * The organization's waiting, declined and expired invitations, read through the policy that
   * answers its owners and the operator.
   */
  listInvitations(organizationId: string): Promise<Invitation[]>;
  /** The invitations waiting for the caller's own address. */
  listMyInvitations(): Promise<MyInvitation[]>;
  /**
   * Invites an address as an admin or a member. Only an owner's call is answered: null for anyone
   * else, the operator included. A limit (already in, already invited, twenty waiting) throws.
   */
  inviteMember(
    organizationId: string,
    email: string,
    role: InvitedRole,
  ): Promise<Invitation | null>;
  /** Sends an invitation again, for fourteen days from now, at most once an hour. Owner only. */
  sendInvitationAgain(organizationId: string, invitationId: string): Promise<Invitation | null>;
  /** Cancels an invitation, or removes a declined or expired one from the list. Owner only. */
  cancelInvitation(organizationId: string, invitationId: string): Promise<Invitation | null>;
  /**
   * Accepts an invitation to the caller's own address, joining with its role. Null where it is
   * not theirs or no longer waiting; expired, closing and one organization already throw.
   */
  acceptInvitation(invitationId: string): Promise<Invitation | null>;
  /** Declines an invitation to the caller's own address. */
  declineInvitation(invitationId: string): Promise<Invitation | null>;
  /** Gives someone another role, owner included. Owner only; never leaves no owner. */
  changeMemberRole(organizationId: string, userId: string, role: MemberRole): Promise<boolean>;
  /** Removes someone from the organization. Owner only; never leaves no owner. */
  removeMember(organizationId: string, userId: string): Promise<boolean>;
  /** The caller leaves the organization, unless they are its last owner. */
  leaveOrganization(organizationId: string): Promise<boolean>;
  /** A closing, as the worker reads it. Worker only. */
  getClosing(id: string): Promise<Closing | null>;
  /**
   * Takes a closing to work on, unless it is finished or another worker took it in the last ten
   * minutes. Worker only.
   */
  claimClosing(id: string): Promise<boolean>;
  /** Lets go of a closing a try did not finish, for the next to take at once. Worker only. */
  releaseClosing(id: string): Promise<void>;
  /** Writes down how far a closing has got. Worker only. */
  recordClosingProgress(id: string, progress: ClosingProgress): Promise<void>;
  /** Deletes an organization that is closing, and everything under it. Worker only. */
  deleteClosedOrganization(organizationId: string): Promise<boolean>;
  /** Deletes a sign-in, whether or not it is still there. Worker only. */
  deleteAccount(userId: string): Promise<void>;
  /**
   * Marks a closing finished and clears what it kept for its email and who it was for, leaving
   * the fingerprint. Worker only. False when it was already finished.
   */
  finishClosing(id: string): Promise<boolean>;
  /**
   * The closings asked for before `before`, not finished and nobody on since then: the first 100.
   * Worker only.
   */
  listStalledClosings(before: string): Promise<string[]>;
  /** Forgets the closings finished before `before`, fingerprint and all. Worker only. */
  dropFinishedClosings(before: string): Promise<number>;
  /**
   * Sets which assistants an organization is checked on, within what its plan covers. Only its
   * owner's call changes anything: for anyone else it returns null. Throws a limit, with a
   * message for the owner, when the choice is not one the plan allows.
   */
  chooseAssistants(id: string, surfaces: readonly Surface[]): Promise<Organization | null>;
  /**
   * Changes an organization's limits. Only the operator's call changes anything: for anyone else,
   * and for an organization that does not exist, it returns null.
   */
  setOrganizationLimits(id: string, limits: OrganizationLimits): Promise<Organization | null>;
  listLocations(organizationId: string): Promise<Location[]>;

  /** What the account is to the product itself, or null. An account reads its own. */
  getPlatformRole(userId: string): Promise<PlatformRole | null>;

  // The operator's reads. Each returns every row the caller may read, which for the operator is
  // every row there is and for anyone else only their own, so a route must check the role first.
  listEveryOrganization(): Promise<Organization[]>;
  listEveryLocation(): Promise<Location[]>;
  /** Which organizations have a subscription, as far as the caller may read. */
  listEverySubscription(): Promise<SubscriptionFact[]>;
  /**
   * Changes what a plan allows, and copies it onto every organization on the plan. Only the
   * operator's call changes anything: for anyone else, and for a plan that does not exist, it
   * returns null.
   */
  setPlan(key: string, settings: PlanSettings): Promise<Plan | null>;
  /**
   * Sets what a new subscriber pays for a plan, keeping the version. The provider's prices are
   * made first and named here. Only the operator's call changes anything: for anyone else, and
   * for a plan that does not exist, it returns null.
   */
  setPlanPrices(key: string, version: PriceVersion): Promise<Plan | null>;
  /** How many active prompts and keywords each location has, by location ID. */
  countActiveQueries(): Promise<Record<string, number>>;
  /** Scans created since `since`, an ISO timestamp, each with the on-page check it made. */
  listScansSince(since: string): Promise<OperatorScan[]>;
  /** Only the operator reads the latest scan per organization, whatever its age. */
  listLatestOrganizationScans(): Promise<OperatorFacts["latestScans"]>;
  /** Every audit, newest first, with the token that makes its link. */
  /**
   * What was used at the providers since `since` (an ISO timestamp), added up by calendar month
   * in UTC. Everything for the operator; nothing for anyone else.
   */
  listUsageByMonth(since: string): Promise<UsageByMonth[]>;
  listEveryAudit(): Promise<ListedAudit[]>;
  /**
   * Makes a shareable audit, still to be queued. Only the operator's call makes one: for anyone
   * else it returns null.
   */
  createAudit(input: AuditInput): Promise<ListedAudit | null>;
  /** Every account, from the one function that may read the sign-in table. */
  listAccounts(): Promise<AccountFacts["accounts"][number][]>;
  listEveryMembership(): Promise<{ user_id: string; organization_id: string }[]>;
  /** Every account's platform role, by account ID. */
  listPlatformRoles(): Promise<Record<string, PlatformRole>>;
  createLocation(organizationId: string, input: LocationInput): Promise<Location>;
  getLocation(id: string): Promise<Location | null>;
  /**
   * Keeps the point a location's Google results are checked from and what was looked up to find
   * it; null coordinates keep that nothing was found. Worker only: the database keeps what a
   * signed-in caller writes to these as it was, so nothing a request sends decides the point.
   */
  setLocationPoint(id: string, point: LocationPoint): Promise<void>;
  /** Replaces every field a user may set. Null when the caller cannot see the location. */
  /**
   * Brings a location paused by the plan back into use. When the plan has no room, `insteadOf`
   * names the location in use that is paused in its place; without one that is a limit error.
   * Null for a location the caller cannot reach.
   */
  activateLocation(id: string, insteadOf?: string | null): Promise<Location | null>;
  updateLocation(id: string, input: LocationInput): Promise<Location | null>;
  deleteLocation(id: string): Promise<boolean>;

  listQueries(locationId: string): Promise<TrackedQuery[]>;
  createQuery(locationId: string, input: TrackedQueryInput): Promise<TrackedQuery>;
  /** Retires a prompt or restores it. Its results are kept either way. */
  setQueryActive(id: string, active: boolean): Promise<TrackedQuery | null>;

  /** Throws a conflict when the location already has a scan queued or running. */
  createScan(locationId: string, trigger: ScanTrigger, requestedBy: string | null): Promise<Scan>;
  listScans(locationId: string, limit: number): Promise<Scan[]>;
  getScan(id: string): Promise<Scan | null>;
  listScanResults(scanId: string): Promise<ScanResult[]>;
  /**
   * The results of a location's most recent successful scans, one array per scan, newest first.
   * Only scans of the given kind: sample scans and real ones are never mixed in one window.
   */
  listRecentResults(
    locationId: string,
    scans: number,
    sampleData: boolean,
  ): Promise<ScanResult[][]>;

  /** The price change announced for a plan and still open, or null. Anyone signed in may ask. */
  getOpenPriceChange(planKey: string): Promise<PriceChange | null>;
  /**
   * Announces that a plan's current subscribers move to its present prices from `effectiveAt`.
   * Only the operator's call does anything: for anyone else, and for a plan that does not
   * exist, it returns null. Throws a limit, with the reason, when the day gives too little
   * notice, and a conflict when one is already open.
   */
  announcePriceChange(planKey: string, effectiveAt: string): Promise<PriceChange | null>;
  /** Calls off a plan's open price change before it takes effect. Null when there is none. */
  callOffPriceChange(planKey: string): Promise<PriceChange | null>;
  /** The organizations on a plan that have a subscription, as far as the caller may read. */
  listPlanSubscribers(planKey: string): Promise<string[]>;
  /** Every open price change, and what each has done so far. The operator's, and the worker's. */
  listOpenPriceChanges(): Promise<PriceChange[]>;
  listPriceChangeNotices(priceChangeId: string): Promise<PriceChangeNotice[]>;

  /** The reduction announced for a plan and not yet made, or null. Anyone signed in may ask. */
  getOpenLimitChange(planKey: string): Promise<LimitChange | null>;
  /**
   * Announces that what a plan allows goes down on `effectiveAt`. `to` is the plan's limits as
   * they would be; only what is lower than now is kept. Only the operator's call does anything:
   * for anyone else, and for a plan that does not exist, it returns null. Throws a limit, with
   * the reason, when the day gives too little notice or nothing is lower.
   */
  announceLimitChange(
    planKey: string,
    to: Pick<
      PlanSettings,
      | "max_queries_per_location"
      | "assistants"
      | "scan_every_days"
      | "max_manual_scans_per_month"
      | "emails_report"
      | "allowances"
    >,
    effectiveAt: string,
  ): Promise<LimitChange | null>;
  /** Calls off a plan's announced reduction before its day. Null when there is none. */
  callOffLimitChange(planKey: string): Promise<LimitChange | null>;
  /** The organizations on a plan, test ones left out, as far as the caller may read. */
  listPlanOrganizations(planKey: string): Promise<string[]>;
  /** Every reduction announced and not yet made. The operator's, and the worker's. */
  listOpenLimitChanges(): Promise<LimitChange[]>;
  /** The newest reduction for a plan that was made at once, if it was within the last hour. */
  getLatestMadeLimitChange(planKey: string): Promise<LimitChange | null>;
  listLimitChangeNotices(limitChangeId: string): Promise<LimitChangeNotice[]>;

  /**
   * A location's successful scans either side of a moment: the last `scansBefore` created before
   * it, and those created since, at most `scansSince` of the newest. One array per scan, newest
   * first, and only scans of the given kind.
   */
  listResultsAround(
    locationId: string,
    at: string,
    scansBefore: number,
    scansSince: number,
    sampleData: boolean,
  ): Promise<{ before: ScanResult[][]; since: ScanResult[][] }>;

  /** The on-page check from a location's latest successful scan, or null when it made none. */
  getSiteCheck(locationId: string): Promise<SiteCheck | null>;

  /**
   * What the cited-page check found on the latest successful scan of a location that looked.
   * Empty when none did, or the latest that did had no directory task's page to read.
   */
  getCitedPages(locationId: string): Promise<CitedPage[]>;

  listRecommendations(locationId: string): Promise<Recommendation[]>;
  setRecommendationStatus(id: string, status: RecommendationStatus): Promise<Recommendation | null>;
  /**
   * Records that a member did the work a recommendation points at, or takes that back. The time
   * is the database's. Null when the caller cannot see the recommendation. Refused for one an
   * action did the work of: that mark stays.
   */
  setRecommendationActed(id: string, acted: boolean): Promise<Recommendation | null>;

  /**
   * A shareable audit by the token in its link, or null when there is none, or it has been
   * revoked or has expired. Works for any caller, signed in or not: holding the link is the
   * permission.
   */
  getAuditByToken(token: string): Promise<StoredAudit | null>;
  /**
   * Counts one visit from an assistant to a location's own site, for whoever holds the site's
   * key: any caller, signed in or not. False, and nothing counted, for a key that is nobody's, a
   * page that is not on the location's own site, a plan without visits, and a day that has
   * reached its ceiling.
   */
  recordVisit(visit: VisitReport): Promise<boolean>;
  /**
   * Notes that a location's line answered from its own site today, for whoever holds the site's
   * key. False for a key that is nobody's, another site, and a plan without visits. Counts
   * nothing.
   */
  checkVisitLine(line: Pick<VisitReport, "key" | "host">): Promise<boolean>;

  // Worker only: these need the secret key.
  getAudit(id: string): Promise<AuditJob | null>;
  recordAuditPart(id: string, promptIndex: number, part: AuditPart): Promise<void>;
  failAudit(id: string, error: string): Promise<void>;
  /**
   * Fails every audit that is still queued and was created before `olderThan`, an ISO timestamp.
   * Returns how many. The prompts that did report are kept.
   */
  failStaleAudits(olderThan: string, error: string): Promise<number>;
  /**
   * Proposes an action. Null when nothing was proposed: one for the same thing is waiting or on
   * its way, or one was declined and what it rests on has not changed. Worker only.
   */
  proposeAction(action: NewAction): Promise<Action | null>;
  /** One action, for whoever may read its location. The worker reads any. */
  getAction(id: string): Promise<Action | null>;
  /**
   * Takes an approved action to carry out, and with it one from the month's allowance where its
   * kind is counted. Says which try this is, counting from one, or zero when nothing is to be
   * carried out: it is not approved, the worker is already on it, its organization is held, or
   * the month had no room, in which case the action is now failed. Worker only.
   */
  claimAction(id: string): Promise<number>;
  /**
   * Keeps what became of carrying an action out. `again` lets go of it for another try. One that
   * ends `failed` or `out_of_date` gives back what it took from the month, and one that is
   * `done` marks the task it does the work of. False when it was not approved. Worker only.
   */
  finishAction(
    id: string,
    outcome: "done" | "failed" | "out_of_date" | "again",
    why?: string,
  ): Promise<boolean>;
  /**
   * The actions an organization's owners have not been told of: carried out and untold, or
   * waiting for a yes and not yet mentioned. Each with its location's name and its organization.
   * Worker only.
   */
  listActionsToTell(): Promise<ActionToTell[]>;
  /**
   * Keeps that the owners were told: of what was done, or of what is waiting. Worker only.
   */
  markActionsTold(ids: string[], which: "done" | "waiting", at: string): Promise<void>;
  /**
   * The standing permissions whose organization's owners have not been told they were given, or
   * that they ended. Worker only.
   */
  listPermissionsToTell(): Promise<PermissionToTell[]>;
  /** Keeps that the owners were told a permission was given, or that it ended. Worker only. */
  markPermissionsTold(ids: string[], which: "given" | "ended", at: string): Promise<void>;
  /**
   * Whether nothing more may be carried out for an organization: one of its actions has gone
   * 36 hours without its owners being told. Worker only.
   */
  isOrganizationHeld(organizationId: string): Promise<boolean>;
  /** Lapses every proposal that has waited its fourteen days. Returns how many. Worker only. */
  lapseActions(): Promise<number>;
  /**
   * Drops what each action replaced once it may be kept no longer, and lapses a proposal still
   * waiting on it. Returns how many were dropped. Worker only.
   */
  dropExpiredSeen(): Promise<number>;
  /**
   * The actions approved before `before` that nobody is carrying out: their message was lost, or
   * the worker that took one has been on it since before then and is taken to have died. Worker
   * only.
   */
  listStalledActions(before: string): Promise<string[]>;
  /** One draft, whoever it belongs to. Worker only. */
  getDraft(id: string): Promise<Draft | null>;
  /**
   * Takes a draft to write, and with it one from the month's allowance unless this ask holds one
   * already. Says which try this is, counting from one, or zero when there is nothing to write:
   * nobody is asking, a worker is already on it, or the month had no room, in which case the ask
   * is now failed. Worker only.
   */
  claimDraft(id: string): Promise<number>;
  /**
   * Keeps what became of writing a draft. `written` keeps the text. `failed` leaves the text from
   * before and gives back what the ask took from the month. `again` lets go of it for another
   * try. False when nobody was asking. Worker only.
   */
  finishDraft(id: string, outcome: DraftOutcome): Promise<boolean>;
  /**
   * The drafts asked for before `before` that nobody is writing: their message was lost, or the
   * worker that took one has been on it since before then and is taken to have died. Worker only.
   */
  listStalledDrafts(before: string): Promise<string[]>;
  /** What one of the sample account's listings says. Worker only. */
  getSampleLine(connectionId: string, externalId: string): Promise<string | null>;
  setSampleLine(connectionId: string, externalId: string, line: string | null): Promise<void>;
  /** One connection, for whoever may read its organization. The worker reads any. */
  getConnection(id: string): Promise<Connection | null>;
  /**
   * A connection's sign-in, as the Worker sealed it. Worker only: no member and no operator can
   * read one. Null when there is none.
   */
  getConnectionSecret(id: string): Promise<string | null>;
  /**
   * Finishes a removal that was asked for: deletes the sign-in and marks the connection removed.
   * Worker only. False when none was waiting.
   */
  finishConnectionRemoval(id: string): Promise<boolean>;
  /** The connections asked to be removed before `before` and not finished. Worker only. */
  listStalledRemovals(before: string): Promise<string[]>;
  /**
   * The working connections to sync now: never synced, or last synced most of a day ago,
   * longest-waiting first. Worker only.
   */
  listConnectionsDueForSync(limit: number): Promise<string[]>;
  /**
   * The working connections made between `after` and `before` that have never been synced: the
   * ones whose first sync was lost. Worker only.
   */
  listConnectionsAwaitingFirstSync(after: string, before: string): Promise<string[]>;
  /**
   * Keeps what a sync found: what the sign-in reaches. It also mends a connection that had only
   * kept failing. Worker only. False for any other connection that is not working, which is
   * left as it is.
   */
  recordConnectionSync(id: string, choices: ConnectionChoice[]): Promise<boolean>;
  /**
   * Keeps that a sync failed. A refused sign-in breaks the connection at once; any other failure
   * counts one for the day, and the third day in a row breaks it. Says where it stands and
   * whether this broke it. Null for a connection that is neither working nor broken. Worker only.
   */
  recordConnectionFailure(
    id: string,
    refused: boolean,
  ): Promise<{ status: Connection["status"]; newly_broken: boolean } | null>;
  /** Keeps that a broken connection's owners and admins were told, or reminded. Worker only. */
  markConnectionTold(id: string, which: "told" | "reminded", at: string): Promise<void>;
  /**
   * The broken connections whose owners were told before `before` and have not been reminded.
   * Worker only.
   */
  listBrokenConnectionsToRemind(before: string): Promise<string[]>;
  /**
   * The broken connections whose owners have not been told: the email could not be sent when it
   * broke, or there was nobody to send it to. Worker only.
   */
  listBrokenConnectionsUntold(): Promise<string[]>;
  /**
   * Starts the removal of every connection paused for thirty days, and returns them for the
   * worker to finish. Worker only.
   */
  expirePausedConnections(): Promise<string[]>;
  /** The page served at an address on an answer subdomain now, if one is. Worker only. */
  getHostedPage(connectionId: string, slug: string): Promise<HostedPage | null>;
  /**
   * Serves a page on the answer subdomain of an approved action's connection, for the task it
   * does, and returns where it is. Null where the action is not one approved to publish a page.
   * Throws a `conflict` where another page is served at that address. Worker only.
   */
  publishHostedPage(
    actionId: string,
    page: Pick<HostedPage, "slug" | "title" | "copy">,
  ): Promise<string | null>;
  /** Takes back the page an action published. False where it served none. Worker only. */
  takeBackHostedPage(actionId: string): Promise<boolean>;
  /**
   * How often each known fetcher read each of a location's hosted pages since a day, added up for
   * the task each page does, for whoever can read the location.
   */
  listLocationPageFetches(locationId: string, since: string): Promise<TaskPageFetches[]>;
  /**
   * Keeps the zones a Cloudflare connection's token reaches, and matches each to the location of
   * the organization whose website it holds, taking away a match that no longer fits. Leaves where
   * the connection stands to `recordConnectionSync`. Returns every match it has. Empty for a
   * connection that is not a working or failing Cloudflare one. Worker only.
   */
  matchCloudflareZones(connectionId: string, zones: ConnectionChoice[]): Promise<ZoneMatch[]>;
  /**
   * Keeps a location's fetches for a run of days, replacing whatever was kept for those days, and
   * for a zone's read that it was read through the last of them. Only known fetchers, under at
   * most fifty pages a day. Nothing is written for a zone no longer matched to the location.
   * Returns how many counts were kept. Worker only.
   */
  recordSiteFetches(
    locationId: string,
    read: CountsRead,
    counts: readonly FetchCount[],
  ): Promise<number>;
  /**
   * A location's fetches of its own site since a day, of sample data or not, added up, for whoever
   * can read the location. For anyone else there is nothing to add up.
   */
  getLocationFetches(locationId: string, since: string, sampleData: boolean): Promise<AddedFetches>;
  /**
   * Keeps the properties a Google Analytics connection's sign-in reaches, and matches each to the
   * location of the organization whose website it measures, taking away a match that no longer
   * fits. Leaves where the connection stands to `recordConnectionSync`. Returns every match it has.
   * Empty for a connection that is not a working or failing Google Analytics one. Worker only.
   */
  matchAnalyticsProperties(
    connectionId: string,
    properties: readonly ConnectionChoiceWithHosts[],
  ): Promise<PropertyMatch[]>;
  /**
   * Keeps a location's sessions for a run of days, replacing whatever was kept for those days, and
   * for a property's read that it was read through the last of them. Only known assistants, under
   * at most fifty pages a day. Nothing is written for a property no longer matched to the location.
   * Returns how many counts were kept. Worker only.
   */
  recordAnalyticsVisits(
    locationId: string,
    read: CountsRead,
    counts: readonly AnalyticsVisitCount[],
  ): Promise<number>;
  /**
   * A location's sessions from assistants since a day, of sample data or not, added up, for whoever
   * can read the location. For anyone else there is nothing to add up.
   */
  getLocationAnalyticsVisits(
    locationId: string,
    since: string,
    sampleData: boolean,
  ): Promise<AddedAnalyticsVisits>;
  /** The paused answer subdomains whose owners have not been told of this pause. Worker only. */
  listPausedAnswerSubdomainsUntold(): Promise<string[]>;
  /** Keeps that an answer subdomain's owners were told it is paused. Worker only. */
  markAnswerSubdomainPauseTold(connectionId: string): Promise<void>;
  /** A connection's answer subdomain, whatever its standing. Worker only. */
  getAnswerSubdomain(connectionId: string): Promise<KeptAnswerSubdomain | null>;
  /** Keeps what a check of an answer subdomain found, as a sync. Worker only. */
  recordAnswerSubdomainCheck(connectionId: string, check: AnswerSubdomainCheck): Promise<boolean>;
  /** Keeps that an answer subdomain's owners were told it is live. Worker only. */
  markAnswerSubdomainTold(connectionId: string): Promise<void>;
  /**
   * The working answer subdomains not yet live, made in the last thirty days and not checked
   * since `before`: those still waiting for their record or their certificate. Worker only.
   */
  listAnswerSubdomainsToCheck(before: string): Promise<string[]>;
  /**
   * Starts the removal of every answer subdomain that has not started working in thirty days, and
   * returns them for the worker to finish. Worker only.
   */
  expireUnclaimedAnswerSubdomains(): Promise<string[]>;
  /**
   * The addresses of an organization's owners and admins: who is told when a connection breaks.
   * Worker only.
   */
  listManagerEmails(organizationId: string): Promise<string[]>;
  /**
   * Takes `amount` of one kind of allowance from an organization's month, if there is room, and
   * says what happened. Null when there is no such organization. Worker only: a member cannot
   * use up an allowance without the work it is for being done.
   */
  claimAllowance(
    organizationId: string,
    kind: string,
    amount?: number,
  ): Promise<AllowanceClaim | null>;
  /**
   * Puts an organization on a plan and copies the plan's limits onto it. `locations` is how many
   * it has paid for, when that is more than the plan includes. `stronger` is the assistants its
   * subscription pays a stronger model on: left out they stay as they are, and none is kept on a
   * plan that does not include stronger models. Null when there is no such organization. Worker
   * only: nothing a member sends decides their plan.
   */
  applyPlan(
    organizationId: string,
    planKey: string,
    locations?: number,
    stronger?: readonly PlanAssistant[],
  ): Promise<Organization | null>;
  /** What is kept of an organization's subscription, or null when it has never had one. Worker only. */
  getSubscription(organizationId: string): Promise<SubscriptionRecord | null>;
  /** Keeps what the payment provider last said about an organization's subscription. Worker only. */
  recordSubscription(organizationId: string, subscription: SubscriptionRecord): Promise<void>;
  /**
   * Claims the thanks for a subscription starting, so it is said once however many times the
   * provider reports it. True for the first caller for that subscription and false after, and
   * false for an organization with no subscription kept. Worker only.
   */
  claimSubscriptionStart(organizationId: string, subscriptionId: string): Promise<boolean>;
  /** A price change by its ID, open or not. Worker only. */
  getPriceChange(id: string): Promise<PriceChange | null>;
  /**
   * Keeps what a price change has just done for an organization: the fields given are set and
   * the rest left as they were. Worker only.
   */
  recordPriceChangeNotice(
    priceChangeId: string,
    organizationId: string,
    done: Partial<Omit<PriceChangeNotice, "price_change_id" | "organization_id">>,
  ): Promise<void>;
  /** Marks a price change's reminders as queued, or the change as finished. Worker only. */
  markPriceChange(id: string, what: "reminded" | "completed", at: string): Promise<void>;
  /** A reduction by its ID, made or not. Worker only. */
  getLimitChange(id: string): Promise<LimitChange | null>;
  /** Keeps that an organization was just told something about a reduction. Worker only. */
  recordLimitChangeNotice(
    limitChangeId: string,
    organizationId: string,
    done: Partial<Omit<LimitChangeNotice, "limit_change_id" | "organization_id">>,
  ): Promise<void>;
  /** Marks a reduction's reminders as queued. Worker only. */
  markLimitChangeReminded(id: string, at: string): Promise<void>;
  /**
   * Makes a reduction whose day has come, for the plan and everyone on it. False when there was
   * nothing to make yet. Worker only.
   */
  applyLimitChange(id: string): Promise<boolean>;
  /**
   * Keeps what a scan, or one prompt of an audit, used at the providers. Worker only. Called
   * whether or not the scan went on to succeed: what was asked was charged for either way.
   */
  recordUsage(source: UsageSource, usage: readonly ProviderUsage[]): Promise<void>;
  /** Throws a conflict when a different scan for the same location is already in flight. */
  markScanRunning(id: string, sampleData: boolean): Promise<void>;
  /**
   * Writes a finished scan in one go: its results and score, the recommendations its rules
   * produced, and the alerts it cleared and raised. Worker only.
   */
  completeScan(id: string, outcome: CompletedScan): Promise<void>;
  failScan(id: string, error: string): Promise<void>;
  /**
   * Fails every scan that has been queued since before `olderThan`, or running since before it.
   * Returns how many. `olderThan` is an ISO timestamp.
   */
  failStaleScans(olderThan: string, error: string): Promise<number>;
  /**
   * What the written answers of a location's scans named and cited before its latest ones:
   * every business as it was written, and every page's address up to its path. `skip` is how
   * many of the newest finished scans to leave out. It reads the whole record, so it is asked
   * for only when a scan holds something that might be a first sighting. Worker only.
   */
  listSeenBefore(locationId: string, sampleData: boolean, skip: number): Promise<SeenBefore>;
  /**
   * What a location's owners have not been told of yet, for the report a scheduled scan sends:
   * alerts raised, still open and not dismissed, and drops they were told of that ended because
   * the business was named again. Only those from scans of the given kind.
   */
  listAlertsToTell(locationId: string, sampleData: boolean): Promise<AlertsToTell>;
  /**
   * Keeps that an organization's owners were told: of the alerts in `raised` that they were
   * raised, and of those in `named_again` that they ended. Worker only.
   */
  markAlertsTold(told: { raised: string[]; named_again: string[] }, at: string): Promise<void>;
  listLocationsDueForScan(limit: number): Promise<string[]>;
  listOwnerEmails(organizationId: string): Promise<string[]>;
}
