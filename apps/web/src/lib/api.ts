import {
  type ActionKind,
  ActionSchema,
  AlertSchema,
  AnswerSubdomainSchema,
  ApiErrorSchema,
  type AssistantChoice,
  type AuditFormValues,
  BillingRedirectSchema,
  type BusinessDecision,
  BusinessReviewSchema,
  type CheckoutInput,
  type ConnectionInput,
  ConnectionMatchSchema,
  ConnectionSchema,
  DraftSchema,
  type GoogleReturn,
  GoogleStartSchema,
  InvitationSchema,
  type InvitedRole,
  InvitedSchema,
  LimitChangeSchema,
  ListingSchema,
  LocationActionsSchema,
  LocationAnalyticsVisitsSchema,
  type LocationDetail,
  LocationDetailSchema,
  LocationFetchesSchema,
  type LocationFormValues,
  LocationFoundAnswersSchema,
  LocationHostedPagesSchema,
  LocationLineSchema,
  LocationReceiptsSchema,
  LocationReviewRequestsSchema,
  LocationSchema,
  LocationVisitsSchema,
  MarketingChoiceSchema,
  type MemberRole,
  MembersSchema,
  type MerchantChange,
  MerchantRenewalSchema,
  MerchantSetupSchema,
  MeSchema,
  OperatorAccountsSchema,
  OperatorAuditSchema,
  OperatorOverviewSchema,
  OperatorPlanSchema,
  OperatorSpendSchema,
  OptOutAnswerSchema,
  OrganizationAccountSchema,
  OrganizationConnectionsSchema,
  type OrganizationLimits,
  OrganizationSchema,
  OwnerTermsSchema,
  OwnReviewSuspensionsSchema,
  type PlanChangeInput,
  PlanImpactSchema,
  type PlanPricesInput,
  PlanSchema,
  type PlanSettings,
  PriceChangeSchema,
  PrivacyCasesSchema,
  PrivacyHelpSchema,
  type PrivacyStep,
  PrivacySteppedSchema,
  PromptPageSchema,
  PublicAuditSchema,
  ReceiptSenderSchema,
  RecommendationSchema,
  type RecommendationStatus,
  ReviewAppealedSchema,
  ReviewApprovalResultSchema,
  ReviewCapacitySchema,
  type ReviewIncidentStep,
  ReviewIncidentSteppedSchema,
  ReviewLinkSchema,
  ReviewMonitorSchema,
  ReviewNoticesSchema,
  ReviewRequestSettingsSchema,
  type ReviewRequestsInput,
  type ReviewSuspensionStep,
  ReviewSuspensionSteppedSchema,
  ReviewSuspensionsSchema,
  ScanSchema,
  StandingPermissionSchema,
  type StartCheckout,
  SubscriptionChangeSchema,
  TERMS_VERSION,
  type TrackedQueryInput,
  TrackedQuerySchema,
  WaitingActionsSchema,
  type WordPressApproved,
  WordPressCheckSchema,
} from "@nearcited/shared";
import type { z } from "zod";
import { supabase } from "./supabase";

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  const session = (await supabase?.auth.getSession())?.data.session;
  const response = await fetch(`/api${path}`, {
    method,
    headers: {
      ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.ok) return response;

  const parsed = ApiErrorSchema.safeParse(await response.json().catch(() => null));
  throw parsed.success
    ? new ApiRequestError(response.status, parsed.data.error.code, parsed.data.error.message)
    : new ApiRequestError(response.status, "unknown", `The server returned ${response.status}.`);
}

/** Every response is parsed against the shared schema, so a drifted API fails here, not in a component. */
async function json<S extends z.ZodType>(
  schema: S,
  method: string,
  path: string,
  body?: unknown,
): Promise<z.output<S>> {
  return schema.parse(await (await send(method, path, body)).json());
}

export const api = {
  /** A shareable audit. The one call that needs no sign-in. */
  getAudit: (token: string) =>
    json(PublicAuditSchema, "GET", `/audits/${encodeURIComponent(token)}`),
  /**
   * A customer's click on the link to opt out of a business's review requests. Needs no sign-in:
   * the link's own signature is the say-so.
   */
  marketingChoice: (token: string, submit = false) =>
    json(
      MarketingChoiceSchema,
      submit ? "POST" : "GET",
      `/opt-out/${encodeURIComponent(token)}/marketing`,
    ),
  cancelReview: (token: string) => send("POST", `/opt-out/${encodeURIComponent(token)}/cancel`),
  optOut: (token: string) =>
    json(OptOutAnswerSchema, "POST", `/opt-out/${encodeURIComponent(token)}`),
  /** The price list. Needs no sign-in. */
  plans: () => json(PlanSchema.array(), "GET", "/plans"),
  me: () => json(MeSchema, "GET", "/me"),
  createOrganization: (name: string) =>
    json(OrganizationSchema, "POST", "/organizations", { name }),
  /** The operator's first screen. Answers 404 to anyone else. */
  operatorOverview: () => json(OperatorOverviewSchema, "GET", "/operator/overview"),
  /** What the providers were paid, by month. Dollars only: the rates stay on the server. */
  operatorSpend: () => json(OperatorSpendSchema, "GET", "/operator/spend"),
  operatorAccounts: () => json(OperatorAccountsSchema, "GET", "/operator/accounts"),
  operatorAudits: () => json(OperatorAuditSchema.array(), "GET", "/operator/audits"),
  /** Makes a shareable audit and queues it. Refused where scans return sample data. */
  createAudit: (input: AuditFormValues) =>
    json(OperatorAuditSchema, "POST", "/operator/audits", input),
  /** An organization the operator is reading through. */
  operatorOrganization: (id: string) =>
    json(OrganizationSchema, "GET", `/operator/organizations/${id}`),
  /** Every plan, on sale or not, with who is on it. */
  operatorPlans: () => json(OperatorPlanSchema.array(), "GET", "/operator/plans"),
  /** Who a change to a plan would reach. Changes nothing. */
  planImpact: (key: string, settings: PlanSettings) =>
    json(PlanImpactSchema, "POST", `/operator/plans/${key}/impact`, settings),
  /** Changes what a plan allows, for every organization on it at once. */
  setPlan: (key: string, change: PlanChangeInput) =>
    json(PlanSchema, "PUT", `/operator/plans/${key}`, change),
  /** Calls off a plan's announced reduction, and tells everyone who was told. */
  callOffLimitChange: (key: string) =>
    json(LimitChangeSchema, "DELETE", `/operator/plans/${key}/limit-change`),
  /** Sets what a new subscriber pays for a plan. Current subscribers keep their price. */
  setPlanPrices: (key: string, prices: PlanPricesInput) =>
    json(PlanSchema, "PUT", `/operator/plans/${key}/prices`, prices),
  /** Announces a plan's present prices to its current subscribers, from a day. Emails them. */
  announcePriceChange: (key: string, effective_on: string) =>
    json(PriceChangeSchema, "POST", `/operator/plans/${key}/price-change`, { effective_on }),
  /** Calls off a plan's announced price change, and tells everyone who was told. */
  callOffPriceChange: (key: string) =>
    json(PriceChangeSchema, "DELETE", `/operator/plans/${key}/price-change`),
  /** The one thing the operator changes on a customer's account. */
  setOrganizationLimits: (id: string, limits: OrganizationLimits) =>
    json(OrganizationSchema, "PUT", `/operator/organizations/${id}/limits`, limits),
  /** Which assistants the organization is checked on, within what its plan covers. */
  chooseAssistants: (id: string, surfaces: AssistantChoice["surfaces"]) =>
    json(OrganizationSchema, "PUT", `/organizations/${id}/assistants`, { surfaces }),
  /** This month's use, and for the owner alone where billing stands. */
  organizationAccount: (id: string) =>
    json(OrganizationAccountSchema, "GET", `/organizations/${id}/account`),
  /** Everything the organization holds, as a ZIP, with the name to save it under. Owner only. */
  downloadEverything: async (id: string) => {
    const response = await send("GET", `/organizations/${id}/export`);
    const named = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "");
    return { file: await response.blob(), name: named?.[1] ?? "nearcited.zip" };
  },
  /** An owner's ask to close the account, the organization's name typed out. The worker closes it. */
  closeAccount: async (id: string, name: string) => {
    await send("POST", `/organizations/${id}/close`, { name });
  },
  /** Where the payment provider's checkout is, for the owner to be sent to. Charges nothing. */
  checkout: (id: string, input: StartCheckout) =>
    json(BillingRedirectSchema, "POST", `/organizations/${id}/checkout`, input),
  /** Where the payment provider's account pages are: payment method, invoices, cancelling. */
  billingPortal: (id: string) =>
    json(BillingRedirectSchema, "POST", `/organizations/${id}/billing-portal`),
  /** What changing plan or the number of locations would come to. Changes nothing. */
  previewSubscriptionChange: (id: string, input: CheckoutInput) =>
    json(SubscriptionChangeSchema, "POST", `/organizations/${id}/subscription/preview`, input),
  /** Makes the change: an upgrade now, charging the card; a downgrade when the period ends. */
  changeSubscription: (id: string, input: CheckoutInput) =>
    json(SubscriptionChangeSchema, "PUT", `/organizations/${id}/subscription`, input),
  /** Drops a change that was waiting for the period to end. */
  keepCurrentPlan: (id: string) => send("DELETE", `/organizations/${id}/subscription/pending`),
  /** What is waiting for a yes at a location, and the record of what was done. */
  locationActions: (locationId: string) =>
    json(LocationActionsSchema, "GET", `/locations/${locationId}/actions`),
  approveReviewRequests: (id: string) =>
    json(ReviewApprovalResultSchema, "POST", `/locations/${id}/review-approvals`, {}),
  /** How many actions wait for a yes, by location. */
  waitingActions: (organizationId: string) =>
    json(WaitingActionsSchema, "GET", `/organizations/${organizationId}/actions/waiting`),
  /** A yes to one action. `text` is sent only when the reader changed it. */
  approveAction: (id: string, text?: string) =>
    json(ActionSchema, "POST", `/actions/${id}/approve`, text === undefined ? {} : { text }),
  declineAction: (id: string, reason?: string) =>
    json(ActionSchema, "POST", `/actions/${id}/decline`, reason ? { reason } : {}),
  /** Asks for a failed action again. */
  retryAction: (id: string) => json(ActionSchema, "POST", `/actions/${id}/retry`),
  /** Asks for what an action did to be taken back: a new action, approved by whoever asked. */
  takeBackAction: (id: string) => json(ActionSchema, "POST", `/actions/${id}/take-back`),
  /** Standing permission for one kind of action, for the organization. Owner or admin only. */
  giveStandingPermission: (organizationId: string, kind: ActionKind) =>
    json(
      StandingPermissionSchema,
      "POST",
      `/organizations/${organizationId}/standing-permissions`,
      {
        kind,
      },
    ),
  /** Ends standing permission for one kind of action. Owner or admin only. */
  endStandingPermission: (organizationId: string, kind: ActionKind) =>
    json(
      StandingPermissionSchema,
      "DELETE",
      `/organizations/${organizationId}/standing-permissions/${kind}`,
    ),
  /** Who is in an organization, and for an owner the invitations it has out. */
  members: (organizationId: string) =>
    json(MembersSchema, "GET", `/organizations/${organizationId}/members`),
  /** Invites an address as an admin or a member. Owner only. */
  invite: (organizationId: string, email: string, role: InvitedRole) =>
    json(InvitedSchema, "POST", `/organizations/${organizationId}/invitations`, { email, role }),
  sendInvitationAgain: (organizationId: string, invitationId: string) =>
    json(
      InvitedSchema,
      "POST",
      `/organizations/${organizationId}/invitations/${invitationId}/send`,
    ),
  /** Cancels an invitation, or removes a declined or expired one from the list. */
  cancelInvitation: (organizationId: string, invitationId: string) =>
    send("DELETE", `/organizations/${organizationId}/invitations/${invitationId}`),
  changeRole: (organizationId: string, userId: string, role: MemberRole) =>
    send("PATCH", `/organizations/${organizationId}/members/${userId}`, { role }),
  removeMember: (organizationId: string, userId: string) =>
    send("DELETE", `/organizations/${organizationId}/members/${userId}`),
  leaveOrganization: (organizationId: string) =>
    send("POST", `/organizations/${organizationId}/leave`),
  acceptInvitation: (id: string) => json(InvitationSchema, "POST", `/invitations/${id}/accept`),
  declineInvitation: (id: string) => send("POST", `/invitations/${id}/decline`),
  /** Takes an alert off the page. It is raised again only once it has ended and begun afresh. */
  dismissAlert: (id: string) => json(AlertSchema, "POST", `/alerts/${id}/dismiss`),
  /** What an organization has connected, what it could connect, and whether the reader may. */
  connections: (organizationId: string) =>
    json(OrganizationConnectionsSchema, "GET", `/organizations/${organizationId}/connections`),
  /** Where to send an owner or admin to sign in with Google. */
  startGoogleAnalytics: (organizationId: string) =>
    json(
      GoogleStartSchema,
      "POST",
      `/organizations/${organizationId}/connections/google-analytics/start`,
    ),
  /** Connects a Google Analytics account with what Google handed back. */
  connectGoogleAnalytics: (organizationId: string, back: GoogleReturn) =>
    json(
      ConnectionSchema,
      "POST",
      `/organizations/${organizationId}/connections/google-analytics`,
      back,
    ),
  /** Asks a location's website whether it is a WordPress that can be connected. */
  checkWordPress: (locationId: string) =>
    json(WordPressCheckSchema, "POST", `/locations/${locationId}/wordpress/check`),
  /** Connects a location's WordPress site with what WordPress handed back. */
  connectWordPress: (locationId: string, approved: WordPressApproved) =>
    json(ConnectionSchema, "POST", `/locations/${locationId}/wordpress`, approved),
  /** A location's hosted pages: what stands in the way, and its answer subdomain. */
  hostedPages: (locationId: string) =>
    json(LocationHostedPagesSchema, "GET", `/locations/${locationId}/hosted-pages`),
  /** Makes a location's answer subdomain from the one word in front of its domain. */
  makeAnswerSubdomain: (locationId: string, label: string) =>
    json(AnswerSubdomainSchema, "POST", `/locations/${locationId}/hosted-pages`, { label }),
  issueReviewLink: (id: string, transaction_id: string) =>
    json(ReviewLinkSchema, "POST", `/locations/${id}/review-links`, {
      transaction_id,
      completed: true,
    }),
  reviewCapacity: (id: string) =>
    json(ReviewCapacitySchema.nullable(), "GET", `/locations/${id}/review-capacity`),
  merchantRenewal: (id: string) =>
    json(MerchantRenewalSchema.nullable(), "GET", `/locations/${id}/merchant-renewal`),
  merchantSetup: (id: string) =>
    json(MerchantSetupSchema.nullable(), "GET", `/locations/${id}/merchant-setup`),
  advanceMerchant: (id: string, change: MerchantChange) =>
    json(MerchantSetupSchema, "PUT", `/locations/${id}/merchant-setup`, change),
  businessReview: (id: string) =>
    json(BusinessReviewSchema, "GET", `/locations/${id}/business-review`),
  decideBusiness: (id: string, input: BusinessDecision) =>
    json(BusinessReviewSchema, "PUT", `/operator/locations/${id}/business-review`, input),
  /** A location's review requests: whether they are on, and what can be chosen. */
  reviewRequests: (locationId: string) =>
    json(LocationReviewRequestsSchema, "GET", `/locations/${locationId}/review-requests`),
  /** Turns a location's review requests on, which approves the wording as it stands. */
  turnOnReviewRequests: (locationId: string, input: ReviewRequestsInput) =>
    json(ReviewRequestSettingsSchema, "POST", `/locations/${locationId}/review-requests`, input),
  /** Gives a location's review requests a new receipt address. */
  replaceReceiptAddress: (locationId: string) =>
    json(ReviewRequestSettingsSchema, "POST", `/locations/${locationId}/review-requests/address`),
  /** A location's receipts: who sends them, the contacts kept, masked, and how many were dropped. */
  receipts: (locationId: string) =>
    json(LocationReceiptsSchema, "GET", `/locations/${locationId}/receipts`),
  /** Confirms a sender of receipts as the business's own tool. Owner or admin only. */
  confirmReceiptSender: (senderId: string) =>
    json(ReceiptSenderSchema, "POST", `/receipt-senders/${senderId}/confirm`),
  /** Declines a sender of receipts: what it sent that was held is deleted. Owner or admin only. */
  declineReceiptSender: (senderId: string) =>
    json(ReceiptSenderSchema, "POST", `/receipt-senders/${senderId}/decline`),
  connect: (organizationId: string, input: ConnectionInput) =>
    json(ConnectionSchema, "POST", `/organizations/${organizationId}/connections`, input),
  /** Asks for a connection to be removed. The worker finishes it shortly after. */
  removeConnection: (id: string) => json(ConnectionSchema, "DELETE", `/connections/${id}`),
  /** Says which of the things a connection reaches is a location's. */
  matchConnectionLocation: (connectionId: string, locationId: string, externalId: string) =>
    json(ConnectionMatchSchema, "PUT", `/connections/${connectionId}/locations/${locationId}`, {
      external_id: externalId,
    }),
  unmatchConnectionLocation: (connectionId: string, locationId: string) =>
    send("DELETE", `/connections/${connectionId}/locations/${locationId}`).then(() => undefined),
  /** What privacy requests need the owner's help with. Owners only. */
  privacyHelp: (id: string) => json(PrivacyHelpSchema, "GET", `/organizations/${id}/privacy-help`),
  /** The privacy requests to work. Operator only, as is each step on one. */
  privacyRequests: () => json(PrivacyCasesSchema, "GET", "/operator/privacy-requests"),
  workPrivacyRequest: (id: string, change: PrivacyStep) =>
    json(PrivacySteppedSchema, "POST", `/operator/privacy-requests/${id}`, change),
  /** What suspends a location's review requests. Owners only, as is an appeal. */
  reviewSuspensionsAt: (id: string) =>
    json(OwnReviewSuspensionsSchema, "GET", `/locations/${id}/review-suspensions`),
  appealSuspension: (id: string, statement: string) =>
    json(ReviewAppealedSchema, "POST", `/review-suspensions/${id}/appeals`, { statement }),
  /** Whether review requests are paused or ended at a location. Owners only. */
  reviewNoticesAt: (id: string) =>
    json(ReviewNoticesSchema, "GET", `/locations/${id}/review-notices`),
  /** How review requests are doing. Operator only, as is each step on an incident. */
  reviewMonitor: () => json(ReviewMonitorSchema, "GET", "/operator/review-monitor"),
  workReviewIncident: (change: ReviewIncidentStep) =>
    json(ReviewIncidentSteppedSchema, "POST", "/operator/review-incidents", change),
  /** Every suspension of review requests. Operator only, as is each step on one. */
  reviewSuspensions: () => json(ReviewSuspensionsSchema, "GET", "/operator/review-suspensions"),
  /** Those in force that reach a location, wherever they were made. */
  reviewSuspensionsReaching: (locationId: string) =>
    json(ReviewSuspensionsSchema, "GET", `/operator/review-suspensions?location_id=${locationId}`),
  workReviewSuspension: (change: ReviewSuspensionStep) =>
    json(ReviewSuspensionSteppedSchema, "POST", "/operator/review-suspensions", change),
  ownerTerms: (id: string) => json(OwnerTermsSchema, "GET", `/organizations/${id}/terms`),
  acceptTerms: (id: string) =>
    json(OwnerTermsSchema, "POST", `/organizations/${id}/terms`, { version: TERMS_VERSION }),
  renameOrganization: (id: string, name: string) =>
    json(OrganizationSchema, "PATCH", `/organizations/${id}`, { name }),
  listLocations: (organizationId: string) =>
    json(LocationSchema.array(), "GET", `/organizations/${organizationId}/locations`),
  createLocation: (organizationId: string, input: LocationFormValues) =>
    json(LocationSchema, "POST", `/organizations/${organizationId}/locations`, input),
  getLocation: (id: string): Promise<LocationDetail> =>
    json(LocationDetailSchema, "GET", `/locations/${id}`),
  /** The whole form goes back: the API replaces every field a user may set that it is sent. */
  updateLocation: (id: string, input: LocationFormValues) =>
    json(LocationSchema, "PATCH", `/locations/${id}`, input),
  deleteLocation: (id: string) => send("DELETE", `/locations/${id}`),
  createQuery: (locationId: string, input: TrackedQueryInput) =>
    json(TrackedQuerySchema, "POST", `/locations/${locationId}/queries`, input),
  setQueryActive: (id: string, is_active: boolean) =>
    json(TrackedQuerySchema, "PATCH", `/queries/${id}`, { is_active }),
  /** Brings a location the plan paused back into use, in place of `insteadOf` when there is no room. */
  activateLocation: (locationId: string, insteadOf: string | null) =>
    json(LocationSchema, "POST", `/locations/${locationId}/activate`, { instead_of: insteadOf }),
  startScan: (locationId: string) => json(ScanSchema, "POST", `/locations/${locationId}/scans`),
  listScans: (locationId: string) =>
    json(ScanSchema.array(), "GET", `/locations/${locationId}/scans`),
  setRecommendationStatus: (id: string, status: RecommendationStatus) =>
    json(RecommendationSchema, "PATCH", `/recommendations/${id}`, { status }),
  setRecommendationActed: (id: string, acted: boolean) =>
    json(RecommendationSchema, "PATCH", `/recommendations/${id}`, { acted }),
  /** Asks for a draft of one task, the first or another. The worker writes it on its own time. */
  askDraft: (locationId: string, taskId: string) =>
    json(DraftSchema, "POST", `/locations/${locationId}/tasks/${taskId}/draft`),
  /** Gives the address of a location's own page on a site, the first time or in place of another. */
  setListing: (locationId: string, site: string, url: string) =>
    json(ListingSchema, "PUT", `/locations/${locationId}/listings/${site}`, { url }),
  removeListing: (locationId: string, site: string) =>
    send("DELETE", `/locations/${locationId}/listings/${site}`).then(() => undefined),
  /** Says where the page for a page task is, the first time or in place of another. */
  setPromptPage: (locationId: string, taskId: string, url: string) =>
    json(PromptPageSchema, "PUT", `/locations/${locationId}/tasks/${taskId}/page`, { url }),
  removePromptPage: (locationId: string, taskId: string) =>
    send("DELETE", `/locations/${locationId}/tasks/${taskId}/page`).then(() => undefined),
  /** A location's line: the key its site carries, the line to paste, and when it last answered. */
  getLine: (locationId: string) => json(LocationLineSchema, "GET", `/locations/${locationId}/line`),
  /** A location's visits from assistants over the last thirty days, added up. */
  getVisits: (locationId: string) =>
    json(LocationVisitsSchema, "GET", `/locations/${locationId}/visits`),
  /** A location's sessions from assistants, from its Google Analytics property, and where from. */
  getAnalyticsVisits: (locationId: string) =>
    json(LocationAnalyticsVisitsSchema, "GET", `/locations/${locationId}/analytics-visits`),
  /** What customers who followed a review request said for "How did you find us?", by month. */
  getFoundAnswers: (locationId: string) =>
    json(LocationFoundAnswersSchema, "GET", `/locations/${locationId}/found-answers`),
  /** A location's fetches by known fetchers over the last thirty days, and where they come from. */
  getFetches: (locationId: string) =>
    json(LocationFetchesSchema, "GET", `/locations/${locationId}/fetches`),
  /** Gives a location a new site key. The line on the site counts nothing until pasted again. */
  replaceSiteKey: (locationId: string) =>
    json(LocationLineSchema, "POST", `/locations/${locationId}/line/key`),
};
