import {
  CRITICAL_INCIDENTS,
  HIGH_INCIDENTS,
  type Location,
  type ReviewIncident,
  type ReviewIncidentStep,
  type ReviewIncidentStepped,
} from "@nearcited/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useState } from "react";
import { api } from "../lib/api";
import type { Ask } from "../lib/dialog";
import { formatDate } from "../lib/format";
import { ADVISORIES, COUNTS, INCIDENTS, isCritical, rate, stepsLeft } from "../lib/review-monitor";
import { Asking } from "./Dialog";
import { ErrorNote } from "./ErrorNote";

const MONITOR = ["operator-review-monitor"];
export const useReviewMonitor = () =>
  useQuery({ queryKey: MONITOR, queryFn: api.reviewMonitor, refetchInterval: 60_000 });

/** One step, with its error under what asked for it. A step that stops requests is asked about. */
function useStep(): {
  busy: boolean;
  take: (change: ReviewIncidentStep) => void;
  ask: (ask: Ask, change: ReviewIncidentStep) => void;
  result: ReviewIncidentStepped | undefined;
  dialog: ReactNode;
} {
  const client = useQueryClient();
  const [asking, setAsking] = useState<{ ask: Ask; change: ReviewIncidentStep } | null>(null);
  const step = useMutation({
    mutationFn: api.workReviewIncident,
    onSettled: () =>
      Promise.all(
        [MONITOR, ["operator-review-suspensions"]].map((queryKey) =>
          client.invalidateQueries({ queryKey }),
        ),
      ),
  });
  return {
    busy: step.isPending,
    take: step.mutate,
    ask: (ask, change) => setAsking({ ask, change }),
    result: step.data,
    dialog: (
      <>
        <ErrorNote error={step.error} />
        {asking && (
          <Asking
            open
            ask={asking.ask}
            destructive
            onClose={() => setAsking(null)}
            onConfirm={() => step.mutate(asking.change)}
          />
        )}
      </>
    ),
  };
}

/** How review requests are doing, for the operator: what is wrong, what to look at, the counts. */
export function ReviewMonitor() {
  const { data, isPending, error } = useReviewMonitor();
  const { busy, take, dialog } = useStep();
  return (
    <section className="card op-card" aria-labelledby="op-monitor-title">
      <div className="op-head">
        <h2 id="op-monitor-title">Review request safeguards</h2>
        <p className="op-sub">
          A failed safeguard stops requests on its own and emails you. Counts cover the last 30
          days.
        </p>
      </div>
      {isPending && <p className="status">Loading</p>}
      <ErrorNote error={error} />
      {data && (
        <>
          {data.incidents.length === 0 && <p className="muted">No incidents.</p>}
          {data.incidents.map((incident) => (
            <Incident key={incident.id} incident={incident} />
          ))}
          <ReportIncident />
          {data.advisories.length > 0 && (
            <div>
              <h3>Worth a look</h3>
              <ul className="op-watch">
                {data.advisories.map((item) => (
                  <li key={`${item.kind} ${item.organization} ${item.location_id}`}>
                    {ADVISORIES[item.kind]}
                    {item.organization &&
                      `: ${item.location ? `${item.location}, ` : ""}${item.organization}`}
                  </li>
                ))}
              </ul>
              {data.quarter && (
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => take({ step: "quarter" })}
                >
                  Record the quarterly review
                </button>
              )}
              {dialog}
            </div>
          )}
          <dl className="op-facts">
            <Fact label="Verified locations ready" value={data.businesses.active} />
            <Fact label="Verified locations paused" value={data.businesses.paused} />
            <Fact label="Verified locations suspended" value={data.businesses.suspended} />
            {COUNTS.map(({ key, label }) => (
              <Fact key={key} label={label} value={data.requests[key]} />
            ))}
            <Fact label="Bounced" value={rate(data.rates.bounces, data.rates.sent)} />
            <Fact label="Reported as spam" value={rate(data.rates.complaints, data.rates.sent)} />
            <Fact label="Marketing stops not carried out" value={data.failed_stops} />
            <Fact label="Overdue deletions" value={data.overdue_deletions} />
            <Fact
              label="Privacy requests open"
              value={
                data.privacy.next_due_at
                  ? `${data.privacy.open}, next due ${formatDate(data.privacy.next_due_at)}`
                  : data.privacy.open
              }
            />
          </dl>
        </>
      )}
    </section>
  );
}

const Fact = ({ label, value }: { label: string; value: ReactNode }) => (
  <>
    <dt>{label}</dt>
    <dd>{value}</dd>
  </>
);

const DATES: { key: keyof ReviewIncident & `${string}_at`; label: string }[] = [
  { key: "opened_at", label: "Found" },
  { key: "contained_at", label: "Requests stopped" },
  { key: "alerted_at", label: "You were told" },
  { key: "owner_at", label: "Owner told" },
  { key: "counsel_at", label: "Counsel told" },
  { key: "assessed_at", label: "Notice decided" },
  { key: "notified_at", label: "People told" },
  { key: "fixed_at", label: "Fixed" },
  { key: "retested_at", label: "Retest passed" },
  { key: "closed_at", label: "Closed" },
];
const ACTIONS = {
  owner: "Record that the owner was told",
  counsel: "Record that counsel was told",
  notified: "Record that people were told",
  fixed: "Record the fix",
  retested: "Record a passing retest",
  close: "Close the incident",
} as const;

function Incident({ incident }: { incident: ReviewIncident }) {
  const { busy, take, result, dialog } = useStep();
  const { id, severity, organization, location, scope } = incident;
  const [next] = stepsLeft(incident);
  const place =
    scope === "service"
      ? "Every business"
      : (location ? [location, organization] : [organization ?? "A closed account"])
          .filter(Boolean)
          .join(", ");
  const references = result?.references;
  return (
    <details className="op-request">
      <summary>
        <span className="op-who">{INCIDENTS[incident.kind]}</span>
        <span>{place}</span>
        {!incident.closed_at && (
          <span className={severity === "critical" ? "tag danger" : "tag"}>
            {severity === "critical" ? "Suspended" : "Paused"}
          </span>
        )}
        <span className="small muted">
          {incident.closed_at
            ? `Closed ${formatDate(incident.closed_at)}`
            : `Found ${formatDate(incident.opened_at)}`}
        </span>
      </summary>
      <div className="op-request-body">
        <dl className="op-facts">
          <Fact label="Reference" value={id} />
          {DATES.map(({ key, label }) => {
            const at = incident[key];
            return at && <Fact key={key} label={label} value={formatDate(at)} />;
          })}
          {incident.notify && (
            <Fact label="Anyone to tell" value={incident.notify === "required" ? "Yes" : "No"} />
          )}
          {references && <Fact label="Requests" value={references.join(", ") || "None recorded"} />}
        </dl>
        {next === "assess" ? (
          <div className="op-request-form">
            <button
              type="button"
              disabled={busy}
              onClick={() => take({ step: "assess", id, notify: "required" })}
            >
              People must be told
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => take({ step: "assess", id, notify: "not_required" })}
            >
              Nobody must be told
            </button>
          </div>
        ) : (
          next && (
            <button type="button" disabled={busy} onClick={() => take({ step: next, id })}>
              {ACTIONS[next]}
            </button>
          )
        )}
        {incident.references > 0 && !references && (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => take({ step: "look", id })}
          >
            Show which requests
          </button>
        )}
        {!incident.closed_at && (
          <p className="op-sub">
            {severity === "critical"
              ? "Closing it starts nothing. Lift the suspension below once it is closed."
              : "Closing it ends the pause."}{" "}
            Keep what you found and decided in the private incident file, under this reference.
          </p>
        )}
        {dialog}
      </div>
    </details>
  );
}

/** Reports what no check can see, such as an email to the wrong person. */
export function ReportIncident({ location }: { location?: Location }) {
  const { busy, ask, dialog } = useStep();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const chosen = new FormData(event.currentTarget).get("kind");
    const kind = [...CRITICAL_INCIDENTS, ...HIGH_INCIDENTS].find((known) => known === chosen);
    if (!kind) return;
    const everyone = isCritical(kind) || !location;
    ask(
      {
        title: isCritical(kind)
          ? "Suspend review requests for every business?"
          : everyone
            ? "Pause review requests for every business?"
            : "Pause review requests at this location?",
        confirm: isCritical(kind) ? "Report and suspend" : "Report and pause",
        body: isCritical(kind)
          ? "Requests that are waiting are cancelled for good. You can lift it once the incident is closed."
          : "Nothing more is offered or sent until you close the incident. Waiting requests expire if their time passes first.",
      },
      { step: "report", kind, ...(!everyone && { location_id: location.id }) },
    );
  };
  return (
    <>
      <form className="op-request-form" onSubmit={submit}>
        <label className="field">
          Report an incident
          <select name="kind">
            {[...CRITICAL_INCIDENTS, ...HIGH_INCIDENTS].map((kind) => (
              <option key={kind} value={kind}>
                {INCIDENTS[kind]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="danger" disabled={busy}>
          Report
        </button>
      </form>
      {dialog}
    </>
  );
}
