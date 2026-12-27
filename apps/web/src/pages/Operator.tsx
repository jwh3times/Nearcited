import {
  type AccountStage,
  type AttentionItem,
  type AttentionKind,
  type OperatorOrganization,
  SURFACE_LABELS,
  type Surface,
} from "@nearcited/shared";
import { useQuery } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { Link } from "react-router";
import { ErrorNote } from "../components/ErrorNote";
import { Labelled } from "../components/Labelled";
import { NewAudit } from "../components/NewAudit";
import { OperatorPlans } from "../components/OperatorPlans";
import { PrivacyRequests } from "../components/PrivacyRequests";
import { ReviewMonitor } from "../components/ReviewMonitor";
import { ReviewSuspensions } from "../components/ReviewSuspensions";
import { Spend } from "../components/Spend";
import { api } from "../lib/api";
import { formatDate, listOf } from "../lib/format";
import { readThroughBase } from "../lib/viewing";

/** What each kind of item is called, in the reader's words. */
const KIND_LABELS: Record<AttentionKind, string> = {
  organization_failing: "Scans keep failing",
  scan_failed: "Scan failed",
  scan_stuck: "Scan stuck",
  scan_missed: "Scan missed",
  site_unloaded: "Website not loaded",
  site_blocked: "Website shuts assistants out",
  audit_failed: "Audit failed",
  action_untold: "Owners not told of an action",
  no_prompts: "Nothing to scan",
  stronger_unavailable: "Paying for a stronger model there is none of",
};

const SCAN_WORDS = {
  succeeded: "Succeeded",
  failed: "Failed",
  queued: "Queued",
  running: "Running",
} as const;

/** How a scan's state is drawn: green once it worked, the danger colour when it did not. */
const SCAN_TONES = {
  succeeded: "op-good",
  failed: "op-bad",
  queued: undefined,
  running: undefined,
} as const;

/**
 * The operator's first screen: what is wrong now, how much is going on, and every organization.
 * Nothing here changes a customer's account but a privacy request, a suspension or an incident of
 * review requests, each worked one recorded step at a time. The one thing made here is an audit, which belongs to no customer.
 */
export function Operator() {
  const overview = useQuery({
    queryKey: ["operator-overview"],
    queryFn: api.operatorOverview,
    // Things break while the page is open. A minute is often enough to notice.
    refetchInterval: 60_000,
  });

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <p className="small muted">Every organization, and what running them costs</p>
          <h1>Operator</h1>
        </div>
        <Link className="page-link" to="/operator/legal-drafts">
          Legal drafts
        </Link>
      </div>

      {overview.isPending && <p className="status">Loading</p>}
      <ErrorNote error={overview.error} />

      {overview.data && (
        <>
          <section className="op-section" aria-labelledby="op-attention-title">
            <div className="op-head">
              <h2 id="op-attention-title">Needs attention</h2>
              <p className="op-sub">What is wrong now. An item leaves when it is fixed.</p>
            </div>
            {overview.data.attention.length === 0 ? (
              <p className="card notice">Nothing needs looking at.</p>
            ) : (
              <ul className="op-attention">
                {overview.data.attention.map((item, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the list is rebuilt whole each time
                  <Attention key={index} item={item} />
                ))}
              </ul>
            )}
          </section>

          <PrivacyRequests />

          <ReviewMonitor />

          <ReviewSuspensions />

          <section aria-label="Totals">
            <dl className="op-tiles">
              <Total label="Organizations" value={overview.data.totals.organizations} />
              <Total label="Locations" value={overview.data.totals.locations} />
              <Total
                label="Scans, last 24 hours"
                value={overview.data.totals.scans_24h.total}
                failed={overview.data.totals.scans_24h.failed}
              />
              <Total
                label="Scans, last 7 days"
                value={overview.data.totals.scans_7d.total}
                failed={overview.data.totals.scans_7d.failed}
              />
            </dl>
          </section>

          <div className="op-pair">
            <Spend />
            <OperatorPlans />
          </div>

          <section className="card op-card" aria-labelledby="op-organizations-title">
            <h2 id="op-organizations-title">Organizations</h2>
            <Organizations rows={overview.data.organizations} empty="No organizations yet." />
          </section>

          <div className="op-pair">
            <Accounts />
            <Audits />
          </div>

          <section className="card op-card" aria-labelledby="op-deployment-title">
            <h2 id="op-deployment-title">This deployment</h2>
            <dl className="op-facts">
              <dt>Scans</dt>
              <dd>
                {overview.data.deployment.sample_data
                  ? "Generated sample data, for everyone"
                  : "Live"}
              </dd>
              {Object.entries(overview.data.deployment.models).map(([surface, model]) => (
                <Fragment key={surface}>
                  <dt>{SURFACE_LABELS[surface as Surface] ?? surface} model</dt>
                  <dd>
                    <code>{model}</code>
                  </dd>
                </Fragment>
              ))}
              <dt>Deployed commit</dt>
              <dd>
                {overview.data.deployment.commit ? (
                  <code>{overview.data.deployment.commit}</code>
                ) : (
                  "Not recorded"
                )}
              </dd>
            </dl>
          </section>

          <section className="card op-card" aria-labelledby="op-test-title">
            <div className="op-head">
              <h2 id="op-test-title">Test organizations</h2>
              <p className="op-sub">
                Made by test accounts. Their scans are generated, and they are never counted above.
              </p>
            </div>
            <Organizations rows={overview.data.test_organizations} empty="None." />
          </section>
        </>
      )}
    </main>
  );
}

function Attention({ item }: { item: AttentionItem }) {
  const account = item.organization_id ? readThroughBase(item.organization_id) : null;
  const to = account && item.location_id ? `${account}/locations/${item.location_id}` : account;
  const who = [item.organization_name, item.location_name].filter(Boolean).join(" · ");
  return (
    <li className="op-alert">
      <span className="tag danger">{KIND_LABELS[item.kind]}</span>
      {to ? (
        <Link to={to} className="op-who">
          {who}
        </Link>
      ) : (
        who && <span className="op-who">{who}</span>
      )}
      <span className="small muted">{item.detail}</span>
      {item.at && <span className="small muted">{formatDate(item.at)}</span>}
    </li>
  );
}

function Total({ label, value, failed }: { label: string; value: number; failed?: number }) {
  return (
    <div className="op-tile">
      <dt>{label}</dt>
      <dd className="op-big">{value}</dd>
      {failed !== undefined && (
        <dd className={failed > 0 ? "op-bad" : "op-good"}>
          {failed === 0 ? "None failed" : `${failed} failed`}
        </dd>
      )}
    </div>
  );
}

function Organizations({ rows, empty }: { rows: OperatorOrganization[]; empty: string }) {
  if (rows.length === 0) return <p className="muted">{empty}</p>;
  const columns =
    "minmax(11rem,1.6fr) 7.5rem minmax(9rem,1fr) 5.5rem minmax(9rem,1.2fr) minmax(7rem,0.8fr)";
  return (
    <div className="gtable-scroll">
      <div className="gtable stacks" style={{ "--cols": columns, "--min": "53rem" } as never}>
        <div className="gtable-head">
          <span>Organization</span>
          <span>Locations</span>
          <span>Last scan</span>
          <span>Failed, 7 days</span>
          <span>Scanned</span>
          <span>Stronger model</span>
        </div>
        {rows.map((row) => (
          <Link key={row.id} to={readThroughBase(row.id)} className="gtable-row">
            <span className="stack-tight">
              <span className="loc-name ellipsis">{row.name}</span>
              <span className="small muted">
                {row.is_yours ? "Yours · " : ""}
                {row.plan_key ? `${row.plan_key} plan` : "set by hand"} · since{" "}
                {formatDate(row.created_at)}
              </span>
            </span>
            <Labelled label="Locations">
              <span className="stack-tight">
                <span className="mono">
                  {row.locations} of {row.max_locations}
                </span>
                {row.locations_at_prompt_limit > 0 && (
                  <span className="small muted">
                    {row.locations_at_prompt_limit} at prompt limit
                  </span>
                )}
              </span>
            </Labelled>
            <Labelled label="Last scan">
              {row.last_scan ? (
                <span className="stack-tight">
                  <span className={SCAN_TONES[row.last_scan.status]}>
                    {SCAN_WORDS[row.last_scan.status]}
                  </span>
                  <span className="small muted">{formatDate(row.last_scan.at)}</span>
                </span>
              ) : (
                <span className="muted">Never</span>
              )}
            </Labelled>
            <Labelled label="Failed, 7 days">
              <span className={row.failed_7d > 0 ? "mono op-bad" : "mono muted"}>
                {row.failed_7d}
              </span>
            </Labelled>
            <Labelled label="Scanned" wide>
              <span className="small">
                {row.scan_every_days === 1 ? "Daily" : `Every ${row.scan_every_days} days`}
                {" on "}
                {row.surfaces
                  ? listOf(row.surfaces.map((surface) => SURFACE_LABELS[surface]))
                  : "everything set up"}
              </span>
            </Labelled>
            <Labelled label="Stronger model">
              <span className={row.stronger_surfaces.length > 0 ? "small" : "small muted"}>
                {row.stronger_surfaces.length > 0
                  ? listOf(row.stronger_surfaces.map((surface) => SURFACE_LABELS[surface]))
                  : "None"}
              </span>
            </Labelled>
          </Link>
        ))}
      </div>
    </div>
  );
}

const STAGE_LABELS: Record<AccountStage, string> = {
  signed_up: "Signed up",
  organization: "Made an organization",
  location: "Added a location",
  scanned: "Had a scan succeed",
  active: "Scanned in the last 7 days",
};

/** Who has signed up, and how far each of them got. */
function Accounts() {
  const accounts = useQuery({ queryKey: ["operator-accounts"], queryFn: api.operatorAccounts });
  const columns = "minmax(10rem,1.6fr) 6rem 6.5rem minmax(8rem,1.2fr)";
  const started = accounts.data?.funnel[0]?.count ?? 0;

  return (
    <section className="card op-card op-half" aria-labelledby="op-accounts-title">
      <div className="op-head">
        <h2 id="op-accounts-title">Accounts</h2>
        <p className="op-sub">Each stage counts everyone who got at least that far.</p>
      </div>
      {accounts.isPending && <p className="status">Loading</p>}
      <ErrorNote error={accounts.error} />
      {accounts.data && (
        <>
          <ol className="op-funnel">
            {accounts.data.funnel.map(({ stage, count }) => (
              <li key={stage} className="op-stage">
                <span className="op-funnel-row">
                  <span>{STAGE_LABELS[stage]}</span>
                  <strong className="display">{count}</strong>
                </span>
                <span className="bar ink">
                  <i style={{ width: `${started === 0 ? 0 : (count / started) * 100}%` }} />
                </span>
              </li>
            ))}
          </ol>
          {accounts.data.accounts.length === 0 ? (
            <p className="muted">Nobody has signed up yet.</p>
          ) : (
            <div className="gtable-scroll">
              <div
                className="gtable stacks"
                style={{ "--cols": columns, "--min": "33rem" } as never}
              >
                <div className="gtable-head">
                  <span>Account</span>
                  <span>Signed up</span>
                  <span>Last signed in</span>
                  <span>Got as far as</span>
                </div>
                {accounts.data.accounts.map((account) => (
                  <div key={account.user_id} className="gtable-row">
                    <span className="stack-tight">
                      <span className="ellipsis">{account.email ?? "No email"}</span>
                      <span className="small muted ellipsis">
                        {account.platform_role === "operator" && "Operator · "}
                        {account.platform_role === "test" && "Test account · "}
                        {account.organization_id ? (
                          <Link to={readThroughBase(account.organization_id)}>
                            {account.organization_name}
                          </Link>
                        ) : (
                          "No organization"
                        )}
                      </span>
                    </span>
                    <Labelled label="Signed up">
                      <span className="small">{formatDate(account.created_at)}</span>
                    </Labelled>
                    <Labelled label="Last signed in">
                      <span className="small">
                        {account.last_sign_in_at ? formatDate(account.last_sign_in_at) : "Never"}
                      </span>
                    </Labelled>
                    <Labelled label="Got as far as" wide>
                      <span className="small">{STAGE_LABELS[account.stage]}</span>
                    </Labelled>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

const AUDIT_WORDS = { queued: "Still asking", ready: "Ready", failed: "Failed" } as const;
const AUDIT_TAGS = { queued: "tag", ready: "tag ok", failed: "tag danger" } as const;

/** Every shareable audit. They belong to no organization, so this is the only list they are on. */
function Audits() {
  const audits = useQuery({
    queryKey: ["operator-audits"],
    queryFn: api.operatorAudits,
    // An audit takes a minute or two to be asked. This is how "Still asking" becomes "Ready".
    refetchInterval: (query) =>
      query.state.data?.some((audit) => audit.status === "queued" && audit.link) ? 10_000 : false,
  });
  const [making, setMaking] = useState(false);
  const columns = "minmax(8rem,1.5fr) 6.5rem 5.5rem 5.5rem 3.5rem";

  return (
    <section className="card op-card op-half" aria-labelledby="op-audits-title">
      <div className="op-head-row">
        <div className="op-head">
          <h2 id="op-audits-title">Audits</h2>
          <p className="op-sub">Reports made for businesses that have not signed up.</p>
        </div>
        {!making && (
          <button type="button" className="secondary" onClick={() => setMaking(true)}>
            New audit
          </button>
        )}
      </div>
      {making && <NewAudit onDone={() => setMaking(false)} />}
      {audits.isPending && <p className="status">Loading</p>}
      <ErrorNote error={audits.error} />
      {audits.data?.length === 0 && <p className="muted">No audits have been made.</p>}
      {audits.data && audits.data.length > 0 && (
        <div className="gtable-scroll">
          <div className="gtable stacks" style={{ "--cols": columns, "--min": "33rem" } as never}>
            <div className="gtable-head">
              <span>Business</span>
              <span>Status</span>
              <span>Made</span>
              <span>Available until</span>
              <span>Report</span>
            </div>
            {audits.data.map((audit) => (
              <div key={audit.id} className="gtable-row">
                <span className="stack-tight">
                  <span className="ellipsis">{audit.business_name}</span>
                  <span className="small muted">
                    {[audit.city, audit.region].filter(Boolean).join(", ")}
                  </span>
                </span>
                <Labelled label="Status">
                  <span className={audit.revoked_at ? "tag" : AUDIT_TAGS[audit.status]}>
                    {audit.revoked_at ? "Withdrawn" : AUDIT_WORDS[audit.status]}
                  </span>
                </Labelled>
                <Labelled label="Made">
                  <span className="small">{formatDate(audit.created_at)}</span>
                </Labelled>
                <Labelled label="Available until">
                  <span className="small">{formatDate(audit.expires_at)}</span>
                </Labelled>
                <Labelled label="Report">
                  {audit.link ? (
                    <a
                      href={audit.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="small op-open"
                    >
                      Open<span aria-hidden="true"> ↗</span>
                    </a>
                  ) : (
                    <span className="small muted">Gone</span>
                  )}
                </Labelled>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
