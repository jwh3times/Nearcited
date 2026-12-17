import {
  allowanceFacts,
  checkedAssistants,
  describeLowered,
  type MemberRole,
  type Organization,
  OrganizationInputSchema,
  PLAN_ASSISTANTS,
  type PlanAssistant,
  type PlatformRole,
  STRONGER_MODELS_ALLOWANCE,
  SURFACE_LABELS,
  type SubscriptionChange,
  surfaceWithTier,
  type Tier,
  tierOf,
} from "@nearcited/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, Fragment, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Dialog } from "../components/Dialog";
import { ErrorNote } from "../components/ErrorNote";
import { Field } from "../components/Field";
import { Members } from "../components/Members";
import { OwnerAgreement, useOwnerTerms } from "../components/OwnerAgreement";
import { api } from "../lib/api";
import {
  billingWarning,
  formatDay,
  formatPrice,
  locationCount,
  strongerChange,
  strongerPrice,
} from "../lib/billing";
import { useFormErrors } from "../lib/form";
import { listOf } from "../lib/format";
import { supabase } from "../lib/supabase";

interface AccountSettingsProps {
  organization: Organization;
  email: string | null;
  /** What the signed-in account is to the product itself. Null for nearly everyone. */
  platformRole: PlatformRole | null;
  /** The signed-in person's role in the organization. */
  role: MemberRole | undefined;
  userId: string;
}

/**
 * The organization and the account behind it: its name, what its plan allows and how much of
 * that is used, the way to its billing and to everything it holds for its owner, and who is
 * signed in.
 */
export function AccountSettings({
  organization,
  email,
  platformRole,
  role,
  userId,
}: AccountSettingsProps) {
  const needsTerms = role === "owner" && !organization.is_test;
  const { accepted } = useOwnerTerms(needsTerms ? organization.id : undefined, userId);
  const canChange = !needsTerms || accepted;
  const locations = useQuery({
    queryKey: ["locations", organization.id],
    queryFn: () => api.listLocations(organization.id),
  });
  const every = organization.scan_every_days;
  const plans = useQuery({ queryKey: ["plans"], queryFn: api.plans, staleTime: 300_000 });
  const plan = plans.data?.find((candidate) => candidate.key === organization.plan_key);
  const queryClient = useQueryClient();
  // Checkout sends the owner back here before its webhook has moved the plan, so keep asking
  // until the subscription shows.
  const returning = useSearchParams()[0].get("billing");
  const account = useQuery({
    queryKey: ["account", organization.id],
    queryFn: () => api.organizationAccount(organization.id),
    refetchInterval: (query) => {
      if (returning === "subscribed" && query.state.data?.billing?.subscribed === false)
        return 3000;
      // A change made a moment ago: the webhook moves the plan within a few seconds.
      return returning === "changed" && query.state.dataUpdateCount < 8 ? 3000 : false;
    },
  });
  const billing = account.data?.billing ?? null;
  // The plans and the way back from checkout are offered to the owner, and a test organization
  // pays for nothing.
  // Billing is told to an owner alone.
  const ownsBilling = billing !== null && !organization.is_test;
  // The operator and a test account take nothing away.
  const mayTakeItsData = ownsBilling && platformRole === null;
  // The plan, its limits and what is paused all come from elsewhere, so read them again
  // whenever billing has been.
  // biome-ignore lint/correctness/useExhaustiveDependencies: billing being read again is the trigger
  useEffect(() => {
    if (account.dataUpdatedAt) queryClient.invalidateQueries({ queryKey: ["me"] });
  }, [account.dataUpdatedAt]);

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <p className="small muted">{organization.name}</p>
          <h1>Account settings</h1>
        </div>
      </div>

      {ownsBilling && <Returning billing={billing} returning={returning} />}

      <div className="set">
        <div className="set-main">
          {needsTerms && <OwnerAgreement organization={organization} userId={userId} />}
          {canChange && (
            <>
              <RenameOrganization key={organization.id} organization={organization} />
              <Members organization={organization} role={role} userId={userId} />
            </>
          )}
        </div>

        <div className="set-side">
          <section className="card set-card" aria-labelledby="acct-plan-title">
            <div className="set-head">
              <h2 id="acct-plan-title" className="set-title">
                Your plan{plan ? `: ${plan.name}` : ""}
              </h2>
              {ownsBilling && (
                <Link to="/pricing" className="acct-plans">
                  {billing.subscribed ? "Change plan or locations" : "See plans and prices"}
                </Link>
              )}
            </div>
            <dl className="acct-facts">
              <dt>Locations</dt>
              <dd>
                {locations.data ? `${locations.data.length} of ` : ""}
                {organization.max_locations}
              </dd>
              <dt>Prompts and keywords</dt>
              <dd>{organization.max_queries_per_location} per location</dd>
              <dt>Scheduled scans</dt>
              <dd>{every === 1 ? "Daily" : `Every ${every} days`}</dd>
              <dt>Scans run by hand</dt>
              <dd>
                {account.data ? `${account.data.manual_scans_used} of ` : ""}
                {organization.max_manual_scans_per_month} this month
              </dd>
              <dt>Report by email</dt>
              <dd>{organization.emails_report ? "After each scheduled scan" : "Not included"}</dd>
              {allowanceFacts(
                organization.allowances,
                organization.max_locations,
                account.data?.allowance_use ?? null,
              )
                // Stronger is said beside the assistants it is on, below.
                .filter((fact) => fact.key !== STRONGER_MODELS_ALLOWANCE)
                .map((fact) => (
                  <Fragment key={fact.key}>
                    <dt>{fact.name}</dt>
                    <dd>{fact.value}</dd>
                  </Fragment>
                ))}
              <dt>Checked on</dt>
              <dd>
                {organization.surfaces
                  ? listOf(
                      organization.surfaces.map((surface) =>
                        surfaceWithTier(surface, tierOf(organization, surface)),
                      ),
                    )
                  : "Everything that is set up"}
              </dd>
            </dl>
            {canChange &&
              !billing?.cancels_at &&
              plan &&
              plan.assistants < PLAN_ASSISTANTS.length && (
                <AssistantChooser
                  key={organization.id}
                  organization={organization}
                  strongerOffered={billing?.stronger_offered ?? []}
                />
              )}
            {canChange &&
              !billing?.cancels_at &&
              billing?.paying?.stronger_price_cents &&
              billing.stronger_offered.length > 0 && (
                <StrongerChooser
                  organization={organization}
                  priceCents={billing.paying.stronger_price_cents}
                  offered={billing.stronger_offered}
                  locations={billing.locations}
                  renewsAt={billing.renews_at}
                  waiting={billing.pending !== null}
                />
              )}
            {account.data?.limit_change && (
              <div role="status">
                <p>What this plan includes changes on {formatDay(account.data.limit_change.at)}:</p>
                <ul className="plan-facts">
                  {describeLowered(account.data.limit_change.lowered).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                <p>
                  Excess locations and prompts pause and stay readable. Most paused connections
                  expire after 30 days. Hosted pages can remain visible for 30 days and redirect for
                  another 90 days before removal.
                </p>
              </div>
            )}
            <Billing
              canChange={canChange}
              organization={organization}
              billing={billing}
              loaded={account.isSuccess}
              planName={(key) =>
                plans.data?.find((candidate) => candidate.key === key)?.name ?? key
              }
            />
            <ErrorNote error={account.error} />
          </section>

          {mayTakeItsData && <YourData organization={organization} />}

          <section className="card set-card" aria-labelledby="acct-signed-title">
            <h2 id="acct-signed-title" className="set-side-title">
              Signed in
            </h2>
            <p className="acct-email">{email ?? "No email on file"}</p>
            <button type="button" className="secondary" onClick={() => supabase?.auth.signOut()}>
              Sign out
            </button>
          </section>
        </div>
      </div>
    </main>
  );
}

/**
 * Coming back from checkout or from changing plan: said at the top of the page, where it is seen
 * first.
 */
function Returning({ billing, returning }: { billing: OwnersBilling; returning: string | null }) {
  if (returning === "cancelled") {
    return (
      <p className="acct-banner" role="status">
        Checkout was cancelled. Nothing changed.
      </p>
    );
  }
  const thanks =
    returning === "subscribed"
      ? billing.subscribed
        ? "Thank you. Your subscription has started."
        : "Thank you. Your plan will change here in a moment."
      : returning === "changed"
        ? "Thank you. Your new plan shows here in a moment."
        : null;
  if (thanks === null) return null;
  return (
    <p className="acct-banner ok" role="status">
      <span aria-hidden="true">✓ </span>
      {thanks}
    </p>
  );
}

/**
 * The owner's way to take everything the organization holds with them, at any time, and to close
 * the account.
 */
function YourData({ organization }: { organization: Organization }) {
  const download = useMutation({
    mutationFn: () => api.downloadEverything(organization.id),
    onSuccess: ({ file, name }) => {
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      // Let the browser start saving it before the address goes.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
  });
  return (
    <section className="card set-card" aria-labelledby="acct-data-title">
      <h2 id="acct-data-title" className="set-side-title">
        Your data
      </h2>
      <p className="set-sub">
        Download organization records as spreadsheets and JSON. The export excludes customer
        contacts and sign-ins.
      </p>
      <button
        type="button"
        className="secondary"
        disabled={download.isPending}
        onClick={() => download.mutate()}
      >
        {download.isPending ? "Preparing the download" : "Download organization data"}
      </button>
      <ErrorNote error={download.error} />
      <CloseAccount organization={organization} />
    </section>
  );
}

/**
 * Closing the account: what goes and what stays, said in a dialog before anything is done, and
 * the name typed out to say the owner means it. The worker does the closing; the owner is signed
 * out at once.
 */
function CloseAccount({ organization }: { organization: Organization }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const close = useMutation({
    mutationFn: () => api.closeAccount(organization.id, typed),
    onSuccess: async () => {
      await supabase?.auth.signOut();
      navigate("/closed", { replace: true });
    },
  });
  const named = typed.trim() === organization.name.trim();
  // Kept, it starts over: what was typed is not left there for next time. A request already
  // sent goes on, and the dialog says so if it is opened again.
  const keep = () => {
    setOpen(false);
    setTyped("");
    if (!close.isPending) close.reset();
  };
  const submit = () => {
    if (named && !close.isPending) close.mutate();
  };

  return (
    <div className="acct-closing">
      <button type="button" className="danger" onClick={() => setOpen(true)}>
        Close this account
      </button>
      <Dialog
        open={open}
        title="Close this account"
        confirm={close.isPending ? "Closing" : "Close the account"}
        dismiss="Keep it"
        destructive
        ready={named}
        busy={close.isPending}
        onConfirm={submit}
        onCancel={keep}
      >
        <form
          className="acct-close-form"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            submit();
          }}
        >
          <p>
            Closing cuts off access to {organization.name} while we delete its active records, then
            your sign-in. It cannot be undone. Download your records first.
          </p>
          <ul>
            <li>A paid plan is cancelled at once. The rest of this month is not refunded.</li>
            <li>
              We remove connections and stop serving your answer subdomain. Check access at Google
              and WordPress. Delete your zone token at Cloudflare.
            </li>
            <li>What Nearcited added to your WordPress site stays there until you remove it.</li>
            <li>
              Everyone else in the organization keeps their own sign-in and is sent a short note.
            </li>
            <li>
              Backups can outlast deletion. Provider usage, plan changes, Stripe payments and
              fingerprints for bounced mail and complaints remain. We keep your email fingerprint
              for 30 days after closure to prevent a second free first scan.
            </li>
          </ul>
          <Field
            label={`Type ${organization.name} to confirm`}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
          />
          <ErrorNote error={close.error} />
        </form>
      </Dialog>
    </div>
  );
}

/** What billing the owner is told: never anyone else. */
type OwnersBilling = NonNullable<Awaited<ReturnType<typeof api.organizationAccount>>["billing"]>;

interface BillingProps {
  canChange: boolean;
  organization: Organization;
  /** Null for anyone but the owner. */
  billing: OwnersBilling | null;
  loaded: boolean;
  planName: (key: string) => string;
}

/**
 * The way to the plans and to the payment provider's account pages. Only the owner is offered
 * either: a member reads what the plan allows and is told who decides.
 */
function Billing({ organization, billing, loaded, planName, canChange }: BillingProps) {
  const queryClient = useQueryClient();
  const portal = useMutation({
    mutationFn: () => api.billingPortal(organization.id),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  const keep = useMutation({
    mutationFn: () => api.keepCurrentPlan(organization.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["account", organization.id] }),
  });

  if (!loaded) return null;
  if (organization.is_test) return <p>A test organization pays for nothing.</p>;
  if (!billing) return <p>The owner of this organization manages its plan and billing.</p>;

  const warning = billingWarning(billing.status);
  return (
    <div className="acct-billing">
      {billing.pending && (
        <>
          <p role="status">
            Changes to {planName(billing.pending.plan_key)} with{" "}
            {locationCount(billing.pending.locations)}
            {billing.pending.stronger.length > 0 &&
              ` and a stronger model on ${listOf(billing.pending.stronger.map((s) => SURFACE_LABELS[s]))}`}{" "}
            on {formatDay(billing.pending.at)}, at {formatPrice(billing.pending.monthly_cents)} a
            month before tax. Until then nothing changes.
          </p>
          <button
            type="button"
            className="secondary"
            disabled={!canChange || keep.isPending}
            onClick={() => keep.mutate()}
          >
            {keep.isPending ? "Keeping" : "Keep my current plan"}
          </button>
          <ErrorNote error={keep.error} />
        </>
      )}
      {billing.cancels_at && (
        <p role="status">
          Your paid plan ends on {formatDay(billing.cancels_at)}
          {billing.renews_at ? "." : " and will not renew."} You then move to the free plan. Extra
          locations and prompts pause. Most paused connections expire after 30 days. Hosted pages
          can stay visible for 30 days and redirect for another 90 days before removal.
        </p>
      )}
      {billing.subscribed && !billing.pending && billing.renews_at && (
        <p>
          Paying{billing.paying ? ` ${formatPrice(billing.paying.monthly_cents)} a month` : ""} for{" "}
          {billing.locations ? locationCount(billing.locations) : "this plan"}, before tax. Renews
          on {formatDay(billing.renews_at)}.
        </p>
      )}
      {billing.price_change && (
        <p role="status">
          The price of your plan is changing. From your first renewal on or after{" "}
          {formatDay(billing.price_change.at)} it will be{" "}
          {formatPrice(billing.price_change.monthly_cents)} a month before tax, for the locations
          you pay for now.
        </p>
      )}
      {warning && (
        <p className="error" role="alert">
          {warning}
        </p>
      )}
      {!billing.available && !billing.subscribed && (
        <p>Subscriptions are not available here yet.</p>
      )}
      {billing.has_customer && (
        <>
          <button
            type="button"
            className="secondary"
            disabled={portal.isPending}
            onClick={() => portal.mutate()}
          >
            {portal.isPending ? "Opening billing" : "Manage billing"}
          </button>
          <p>Payment method, invoices and cancelling are on Stripe's pages.</p>
          <ErrorNote error={portal.error} />
        </>
      )}
    </div>
  );
}

function RenameOrganization({ organization }: { organization: Organization }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(organization.name);
  const form$ = useFormErrors(OrganizationInputSchema, { name });
  const rename = useMutation({
    mutationFn: () => api.renameOrganization(organization.id, name),
    onSuccess: async (renamed) => {
      setName(renamed.name);
      // The app bar and every page read the name from here.
      await queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (form$.check()) rename.mutate();
  }

  return (
    <form
      onSubmit={submit}
      className="card set-card"
      aria-labelledby="acct-organization-title"
      noValidate
    >
      <div>
        <h2 id="acct-organization-title" className="set-title">
          Organization
        </h2>
        <p className="set-sub">
          The business or agency your locations belong to. The name is only a label: changing it
          keeps every location, scan and report.
        </p>
      </div>
      <Field
        label="Organization name"
        required
        maxLength={120}
        value={name}
        error={form$.error("name")}
        onBlur={() => form$.touch("name")}
        onChange={(event) => {
          setName(event.target.value);
          rename.reset();
        }}
      />
      <button type="submit" disabled={rename.isPending || name.trim() === organization.name}>
        {rename.isPending ? "Saving" : "Save name"}
      </button>
      {rename.isSuccess && (
        <p className="set-saved" role="status">
          Saved.
        </p>
      )}
      <ErrorNote error={rename.error} />
    </form>
  );
}

/**
 * For a plan that checks one assistant: which one. The choice can be changed at any time. What
 * the other assistant said before is kept, and the new one starts with no scans behind it. A
 * stronger model paid for goes with the switch, where the other assistant has one.
 */
function AssistantChooser({
  organization,
  strongerOffered,
}: {
  organization: Organization;
  strongerOffered: readonly PlanAssistant[];
}) {
  const queryClient = useQueryClient();
  const current = PLAN_ASSISTANTS.find((surface) => organization.surfaces?.includes(surface));
  const other = PLAN_ASSISTANTS.find((surface) => surface !== current);
  const paysStronger = current !== undefined && tierOf(organization, current) === "stronger";
  const choose = useMutation({
    mutationFn: (surface: (typeof PLAN_ASSISTANTS)[number]) =>
      api.chooseAssistants(organization.id, [surface]),
    // The app bar, the location pages and this card all read the organization from here.
    onSuccess: () => queryClient.invalidateQueries(),
  });

  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be laid out as a pill group */}
      <div className="segmented" role="group" aria-label="Assistant to check">
        {PLAN_ASSISTANTS.map((surface) => (
          <button
            key={surface}
            type="button"
            aria-pressed={current === surface}
            disabled={choose.isPending}
            onClick={() => current !== surface && choose.mutate(surface)}
          >
            {SURFACE_LABELS[surface]}
          </button>
        ))}
      </div>
      <p>
        Your plan checks one assistant, and you choose which. If you switch, earlier results are
        kept and the new assistant's score starts from its first scan.
      </p>
      {paysStronger && other && (
        <p>
          {strongerOffered.includes(other)
            ? `Your stronger model goes with the switch, at no extra charge.`
            : `There is no stronger model for ${SURFACE_LABELS[other]}, so it is checked on Standard if you switch. What you pay for the stronger model stops at the end of this period.`}
        </p>
      )}
      <ErrorNote error={choose.error} />
    </>
  );
}

/** One assistant put on one tier. */
interface TierChoice {
  surface: PlanAssistant;
  tier: Tier;
}

interface StrongerChooserProps {
  organization: Organization;
  /**
   * A month, in US cents, for each location paid for, on each assistant on Stronger, at the prices
   * the owner pays.
   */
  priceCents: number;
  /** The assistants Stronger can be had on now. */
  offered: readonly PlanAssistant[];
  locations: number | null;
  renewsAt: string | null;
  /** True while another change waits for the period to end, which a new one replaces. */
  waiting: boolean;
}

/**
 * For each assistant the organization is checked on: Standard, the model everyone is checked
 * with, or Stronger, paid for on top of the plan. What it comes to is shown before anything
 * changes. The tier moves once the payment provider says the change was made.
 */
function StrongerChooser({
  organization,
  priceCents,
  offered,
  locations,
  renewsAt,
  waiting,
}: StrongerChooserProps) {
  const navigate = useNavigate();
  const paid = organization.stronger_surfaces;
  const choices = checkedAssistants(organization).filter((surface) => offered.includes(surface));
  const [asked, setAsked] = useState<TierChoice | null>(null);
  const input = (to: TierChoice) => ({
    plan_key: organization.plan_key ?? "",
    ...(locations ? { locations } : {}),
    stronger: strongerChange(paid, to.surface, to.tier),
  });
  const preview = useMutation({
    mutationFn: (to: TierChoice) => api.previewSubscriptionChange(organization.id, input(to)),
  });
  const change = useMutation({
    mutationFn: (to: TierChoice) => api.changeSubscription(organization.id, input(to)),
    onSuccess: () => {
      setAsked(null);
      preview.reset();
      navigate("/settings?billing=changed");
    },
  });
  if (choices.length === 0) return null;

  return (
    <div className="set-inner">
      <h3 className="acct-inner-title">Stronger models</h3>
      <p className="set-hint">
        {strongerPrice(
          choices.map((surface) => SURFACE_LABELS[surface]),
          priceCents,
          locations,
        )}{" "}
        Its score starts again from its first scan on the new model, and earlier results are kept.
      </p>
      {choices.map((surface) => {
        const tier = tierOf(organization, surface);
        return (
          <div key={surface} className="acct-tier">
            <span>{SURFACE_LABELS[surface]}</span>
            {/* biome-ignore lint/a11y/useSemanticElements: a fieldset cannot be laid out as a pill group */}
            <div
              className="segmented"
              role="group"
              aria-label={`Model for ${SURFACE_LABELS[surface]}`}
            >
              {(["standard", "stronger"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={tier === option}
                  disabled={preview.isPending || change.isPending}
                  onClick={() => {
                    if (tier === option) return;
                    setAsked({ surface, tier: option });
                    preview.mutate({ surface, tier: option });
                  }}
                >
                  {option === "standard" ? "Standard" : "Stronger"}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      {asked && preview.data && (
        <ConfirmTier
          surface={asked.surface}
          change={preview.data}
          renewsAt={renewsAt}
          waiting={waiting}
          confirming={change.isPending}
          onConfirm={() => change.mutate(asked)}
          onBack={() => {
            setAsked(null);
            preview.reset();
            change.reset();
          }}
        />
      )}
      <ErrorNote error={preview.error ?? change.error} />
    </div>
  );
}

/** What a change of tier comes to, said before it is made: what is charged, and when. */
function ConfirmTier({
  surface,
  change,
  renewsAt,
  waiting,
  confirming,
  onConfirm,
  onBack,
}: {
  surface: PlanAssistant;
  change: SubscriptionChange;
  renewsAt: string | null;
  waiting: boolean;
  confirming: boolean;
  onConfirm: () => void;
  onBack: () => void;
}) {
  const name = SURFACE_LABELS[surface];
  const monthly = `${formatPrice(change.monthly_cents)} a month before tax`;
  return (
    <div className="acct-confirm" role="status">
      {change.kind === "upgrade" ? (
        <p>
          <strong>A stronger model on {name}, starting now.</strong> Your card is charged{" "}
          {formatPrice(Math.max(0, change.due_now_cents ?? 0))} today for the rest of this period,
          tax included. {renewsAt ? `From ${formatDay(renewsAt)} you pay` : "After that you pay"}{" "}
          {monthly}.
        </p>
      ) : (
        <p>
          <strong>
            {name} back on Standard from{" "}
            {change.effective_at ? formatDay(change.effective_at) : "your next period"}.
          </strong>{" "}
          Nothing is charged now and the stronger model stays until then. After that you pay{" "}
          {monthly}.
        </p>
      )}
      {waiting && <p>This replaces the change that is waiting for the end of the period.</p>}
      <div className="set-actions">
        <button type="button" disabled={confirming} onClick={onConfirm}>
          {confirming
            ? "Changing"
            : change.kind === "upgrade"
              ? "Confirm and pay"
              : "Confirm the change"}
        </button>
        <button type="button" className="secondary" disabled={confirming} onClick={onBack}>
          Back
        </button>
      </div>
    </div>
  );
}
