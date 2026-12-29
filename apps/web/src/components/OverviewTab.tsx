import {
  type Allowances,
  type LocationActions,
  type LocationDetail,
  needsBusinessBlock,
} from "@nearcited/shared";
import { useMutation } from "@tanstack/react-query";
import { api } from "../lib/api";
import { formatDate, scanCount } from "../lib/format";
import { notScannedNotice, windowChip } from "../lib/overview";
import { namedInsteadCard, noScoreReason, windowRate } from "../lib/summary";
import type { Tab } from "../lib/tabs";
import type { TrendPoint } from "../lib/trend";
import { ActionPlan } from "./ActionPlan";
import { Alerts } from "./Alerts";
import { BusinessBlock } from "./BusinessBlock";
import { ErrorNote } from "./ErrorNote";
import { NamedInstead } from "./NamedInstead";
import { WaitingCard, WebsiteCard } from "./OverviewSide";
import { ScoreCard, VisibilityHero } from "./ScoreCard";
import { Tasks } from "./Tasks";

interface OverviewTabProps {
  detail: LocationDetail;
  /** The location's scores scan by scan, oldest first, for the score card. */
  trend: TrendPoint[];
  /** What waits for a yes here and what was done, as the Actions tab reads it. */
  actions: LocationActions | undefined;
  /** What the organization's plan includes. Undefined until the organization has loaded. */
  allowances: Allowances | undefined;
  /** True while the operator is reading a customer's account, where nothing is changed. */
  readOnly: boolean;
  onChanged: () => unknown;
  onOpenTab: (tab: Tab) => void;
  /** Opens the location's details, where there is anyone to add them. */
  onOpenSettings: (() => void) | undefined;
}

/**
 * A location's Overview: the score first, at full width, then what changed and what to do about
 * it, with what waits for a yes, who is named instead and what the website shows beside them.
 */
export function OverviewTab({
  detail,
  trend,
  actions,
  allowances,
  readOnly,
  onChanged,
  onOpenTab,
  onOpenSettings,
}: OverviewTabProps) {
  const {
    location,
    queries,
    latest_scan: scan,
    window: scanWindow,
    recommendations,
    site,
    action_plan: steps,
    tasks,
    alerts,
    details_fix: detailsFix,
    drafts,
  } = detail;
  const results = scan?.status === "succeeded" ? scan.results : [];
  const namedCard = namedInsteadCard(scanWindow);
  const noScore =
    scan?.status === "succeeded" && scan.visibility_score === null
      ? noScoreReason(scanWindow)
      : null;
  // The action plan covers what the sources and the website check found, with the evidence
  // attached, so those recommendations are not listed a second time below it.
  const inPlan = (rule: string) =>
    rule.startsWith("source:") ||
    rule.startsWith("site:") ||
    rule.startsWith("page:") ||
    rule === "own_site_uncited";
  const open = recommendations.filter(
    (recommendation) => recommendation.status === "open" && !inPlan(recommendation.rule),
  );

  if (trend.length === 0 && results.length === 0) {
    return (
      <FirstScan hasPrompts={queries.some((query) => query.is_active)} onOpenTab={onOpenTab} />
    );
  }

  const stopped = notScannedNotice(queries, location.last_scanned_at, formatDate);

  return (
    <div className="ov">
      {stopped && (
        <div className="not-scanned" role="status">
          <p>{stopped.text}</p>
          {!readOnly && (
            <div className="paused-choices">
              <button type="button" onClick={() => onOpenTab("prompts")}>
                Add a prompt
              </button>
              {stopped.restore && (
                <button type="button" className="secondary" onClick={() => onOpenTab("settings")}>
                  Restore a prompt or keyword
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {noScore ? (
        <VisibilityHero score={null} line={<p className="muted">{noScore}</p>} />
      ) : (
        <ScoreCard
          trend={trend}
          named={windowRate(scanWindow.cells)}
          windowLabel={windowChip(scanWindow)}
        />
      )}
      <div className="ov-columns">
        <div className="ov-main">
          <Alerts alerts={alerts} onChanged={onChanged} readOnly={readOnly} onOpenTab={onOpenTab} />
          {steps.length > 0 ? (
            <ActionPlan
              locationId={location.id}
              steps={steps}
              onOpenTab={onOpenTab}
              readOnly={readOnly}
              websiteFix={
                needsBusinessBlock(site) && (
                  <BusinessBlock
                    location={location}
                    onOpenSettings={onOpenSettings}
                    fix={detailsFix}
                    onMarked={readOnly ? undefined : onChanged}
                  />
                )
              }
              footnote={
                <>
                  Worked out by rule from the answers of the last {scanCount(scanWindow.scans)} and
                  the latest check of your website. Each step says what was seen, so later scans
                  show whether it moved.
                  {/* The ticks are the reader's own, so whoever is only reading has none. */}
                  {!readOnly && " Ticks are kept in this browser."}
                </>
              }
            />
          ) : (
            <section className="card ov-card" aria-labelledby="plan-title">
              <h2 id="plan-title">What to do next</h2>
              <p className="muted">
                Nothing yet. Steps appear here once the answers and the website check give a reason
                for one.
              </p>
            </section>
          )}
          {tasks.length > 0 && (
            <Tasks
              tasks={tasks}
              location={location}
              drafts={drafts}
              onChanged={onChanged}
              readOnly={readOnly}
            />
          )}
          {open.length > 0 && (
            <Recommendations items={open} onChanged={onChanged} readOnly={readOnly} />
          )}
        </div>
        <div className="ov-side">
          <WaitingCard actions={actions} onOpenTab={onOpenTab} />
          {namedCard && <NamedInstead card={namedCard} />}
          <WebsiteCard detail={detail} allowances={allowances} onOpenTab={onOpenTab} />
        </div>
      </div>
    </div>
  );
}

/** The Overview of a location that has never been scanned. */
function FirstScan({
  hasPrompts,
  onOpenTab,
}: {
  hasPrompts: boolean;
  onOpenTab: (tab: Tab) => void;
}) {
  return (
    <section className="ov-empty" aria-labelledby="first-title">
      <span className="ov-empty-mark" aria-hidden="true">
        +
      </span>
      <h2 id="first-title">No scans yet</h2>
      <p className="muted">
        {hasPrompts
          ? "Run a scan to see how often this location is named, who is named instead, and what to do about it."
          : "Add a prompt a customer would ask an assistant, then run a scan."}
      </p>
      {!hasPrompts && (
        <button type="button" onClick={() => onOpenTab("prompts")}>
          Add prompts <span aria-hidden="true">→</span>
        </button>
      )}
    </section>
  );
}

/** Recommendations the plan does not cover: bookkeeping, and assistants that never named it. */
function Recommendations({
  items,
  onChanged,
  readOnly,
}: {
  items: LocationDetail["recommendations"];
  onChanged: () => unknown;
  /** True while the operator is reading a customer's account: the list is shown, not acted on. */
  readOnly: boolean;
}) {
  const update = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "done" | "dismissed" }) =>
      api.setRecommendationStatus(id, status),
    onSuccess: onChanged,
  });

  return (
    <section className="ov-section" aria-labelledby="also-title">
      <h3 id="also-title">Also worth doing</h3>
      <ul className="ov-list">
        {items.map((item) => (
          <li key={item.id} className="card also">
            <div>
              <h3>{item.title}</h3>
              <p>{item.detail}</p>
            </div>
            {!readOnly && (
              <div className="row-actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={update.isPending}
                  onClick={() => update.mutate({ id: item.id, status: "done" })}
                >
                  Mark done
                </button>
                <button
                  type="button"
                  className="link"
                  disabled={update.isPending}
                  onClick={() => update.mutate({ id: item.id, status: "dismissed" })}
                >
                  Dismiss
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <ErrorNote error={update.error} />
    </section>
  );
}
