import {
  LIFT_REASONS,
  type Location,
  REJECT_REASONS,
  type ReviewSuspension,
  type ReviewSuspensionStep,
  SUSPENSION_REASONS,
} from "@nearcited/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useState } from "react";
import { api } from "../lib/api";
import type { Ask } from "../lib/dialog";
import { formatDate } from "../lib/format";
import { LIFTS, REASONS, TURNED_DOWN } from "../lib/suspensions";
import { Asking } from "./Dialog";
import { ErrorNote } from "./ErrorNote";
import { ReportIncident, useReviewMonitor } from "./ReviewMonitor";

const SUSPENSIONS = ["operator-review-suspensions"];
const useAll = () =>
  useQuery({ queryKey: SUSPENSIONS, queryFn: api.reviewSuspensions, refetchInterval: 60_000 });

/** One step, asked about first, with its error under what asked for it. */
function useStep(): {
  busy: boolean;
  ask: (ask: Ask, change: ReviewSuspensionStep) => void;
  dialog: ReactNode;
} {
  const client = useQueryClient();
  const [asking, setAsking] = useState<{ ask: Ask; change: ReviewSuspensionStep } | null>(null);
  const step = useMutation({
    mutationFn: api.workReviewSuspension,
    onSettled: () =>
      Promise.all(
        [SUSPENSIONS, ["operator-review-monitor"]].map((queryKey) =>
          client.invalidateQueries({ queryKey }),
        ),
      ),
  });
  return {
    busy: step.isPending,
    ask: (ask, change) => setAsking({ ask, change }),
    dialog: (
      <>
        <ErrorNote error={step.error} />
        {asking && (
          <Asking
            open
            ask={asking.ask}
            destructive={asking.change.step === "suspend"}
            onClose={() => setAsking(null)}
            onConfirm={() => step.mutate(asking.change)}
          />
        )}
      </>
    ),
  };
}

const ENDS =
  "Requests that are waiting are cancelled for good and their addresses deleted. Customers keep their links to the review form and their privacy choices.";

/** Every suspension in force or lately lifted, for the operator, with the appeals to answer first. */
export function ReviewSuspensions() {
  const all = useAll();
  const { busy, ask, dialog } = useStep();
  const list = all.data?.suspensions;
  const everywhere = list?.some((s) => s.scope === "service" && s.lifted_at === null);
  return (
    <section className="card op-card" aria-labelledby="op-suspensions-title">
      <div className="op-head-row">
        <div className="op-head">
          <h2 id="op-suspensions-title">Review request suspensions</h2>
          <p className="op-sub">
            Appeals to answer come first. To suspend one customer, open their location’s Settings.
          </p>
        </div>
        {list && !everywhere && (
          <button
            type="button"
            className="danger"
            disabled={busy}
            onClick={() =>
              ask(
                {
                  title: "Suspend review requests for every business?",
                  confirm: "Suspend everyone",
                  body: `Use this for an incident. ${ENDS}`,
                },
                { step: "suspend", scope: "service", reason: "incident" },
              )
            }
          >
            Suspend everyone
          </button>
        )}
      </div>
      {all.isPending && <p className="status">Loading</p>}
      <ErrorNote error={all.error} />
      {dialog}
      {list?.length === 0 && <p className="muted">Nothing is suspended.</p>}
      {list?.map((item) => (
        <Suspension key={item.id} item={item} />
      ))}
    </section>
  );
}

const placeOf = (item: ReviewSuspension) =>
  item.scope === "service"
    ? "Every business"
    : item.scope === "organization"
      ? (item.organization ?? "Organization")
      : `${item.location ?? "A removed location"}, ${item.organization ?? "organization"}`;

function Suspension({ item }: { item: ReviewSuspension }) {
  const { busy, ask, dialog } = useStep();
  const open = item.appeals.find((appeal) => !appeal.decided_at);
  const final = useReviewMonitor().data?.ended.includes(item.id);
  return (
    <details className="op-request">
      <summary>
        <span className="op-who">{placeOf(item)}</span>
        <span>{REASONS[item.reason]}</span>
        {final && <span className="tag danger">Access ended</span>}
        {open && <span className="tag">Appeal</span>}
        {open?.overdue && <span className="tag danger">Late</span>}
        <span className="small muted">
          {item.lifted_at
            ? `Lifted ${formatDate(item.lifted_at)}`
            : open
              ? `Answer by ${formatDate(open.due_at)}`
              : `Suspended ${formatDate(item.suspended_at)}`}
        </span>
      </summary>
      <div className="op-request-body">
        <dl className="op-facts">
          <dt>Reference</dt>
          <dd>{item.id}</dd>
          <dt>Suspended</dt>
          <dd>{formatDate(item.suspended_at)}</dd>
          {item.lifted_at && item.lift_reason && (
            <>
              <dt>Lifted</dt>
              <dd>
                {formatDate(item.lifted_at)}: {LIFTS[item.lift_reason]}
              </dd>
            </>
          )}
        </dl>
        {item.appeals.map((appeal) => (
          <div key={appeal.submitted_at}>
            <p className="small muted">
              Appeal of {formatDate(appeal.submitted_at)}
              {appeal.decided_at &&
                `, ${appeal.outcome === "rejected" ? "turned down" : "accepted"} ${formatDate(appeal.decided_at)}`}
            </p>
            <p className="appeal-words">{appeal.statement}</p>
          </div>
        ))}
        {!item.lifted_at && (
          <>
            <Choice
              label="Lift it because"
              options={final ? (["in_error"] as const) : LIFT_REASONS}
              words={LIFTS}
              action="Lift the suspension"
              busy={busy}
              onChoose={(reason) =>
                ask(
                  {
                    title: "Lift this suspension?",
                    confirm: "Lift the suspension",
                    body: "The owner sees the date and reason. Nothing cancelled comes back: each customer needs a new link after a new visit, and chooses again. Any other suspension stays.",
                  },
                  { step: "reinstate", id: item.id, reason },
                )
              }
            />
            {open && (
              <Choice
                label="Turn the appeal down because"
                options={REJECT_REASONS}
                words={TURNED_DOWN}
                action="Turn it down"
                busy={busy}
                onChoose={(reason) =>
                  ask(
                    {
                      title: "Turn this appeal down?",
                      confirm: "Turn it down",
                      body: "The suspension stays. The owner sees the date and reason, and can appeal again with new evidence.",
                    },
                    { step: "reject", id: item.id, reason },
                  )
                }
              />
            )}
          </>
        )}
        {dialog}
      </div>
    </details>
  );
}

/** A reason to choose, with its button beside it. */
function Choice<T extends string>({
  label,
  options,
  words,
  action,
  busy,
  onChoose,
}: {
  label: string;
  options: readonly T[];
  words: Record<T, string>;
  action: string;
  busy: boolean;
  onChoose: (reason: T) => void;
}) {
  return (
    <form
      className="op-request-form"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const chosen = new FormData(event.currentTarget).get("reason");
        const reason = options.find((option) => option === chosen);
        if (reason) onChoose(reason);
      }}
    >
      <label className="field">
        {label}
        <select name="reason">
          {options.map((option) => (
            <option key={option} value={option}>
              {words[option]}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="secondary" disabled={busy}>
        {action}
      </button>
    </form>
  );
}

/** For the operator, on a customer's location: what suspends it, and suspending it or its owner. */
export function SuspendReviews({ location }: { location: Location }) {
  const all = useQuery({
    queryKey: [...SUSPENSIONS, location.id],
    queryFn: () => api.reviewSuspensionsReaching(location.id),
    refetchInterval: 60_000,
  });
  const { busy, ask, dialog } = useStep();
  const [scope, setScope] = useState<"location" | "organization">("location");
  const active = all.data?.suspensions ?? [];
  return (
    <section className="card set-card" aria-label="Suspend review requests">
      <h2 className="set-title">Suspend review requests</h2>
      <p role="status">
        {all.data &&
          (active.length === 0
            ? "Not suspended"
            : `Suspended: ${active
                .map(
                  (s) =>
                    REASONS[s.reason].toLowerCase() +
                    (s.organization_id === null || s.organization_id === location.organization_id
                      ? ""
                      : ` (made against ${s.organization})`),
                )
                .join("; ")}`)}
      </p>
      <p className="set-sub">
        Lift a suspension or answer an appeal on the Operator page. It also stops the same verified
        business under another account.
      </p>
      <ErrorNote error={all.error} />
      <label className="field">
        Where
        <select
          value={scope}
          onChange={(event) =>
            setScope(event.target.value === "organization" ? "organization" : "location")
          }
        >
          <option value="location">This location</option>
          <option value="organization">Every location of this organization</option>
        </select>
      </label>
      <Choice
        label="Reason"
        options={SUSPENSION_REASONS}
        words={REASONS}
        action="Suspend"
        busy={busy}
        onChoose={(reason) =>
          ask(
            {
              title:
                scope === "location"
                  ? "Suspend review requests at this location?"
                  : "Suspend review requests at every location of this organization?",
              confirm: "Suspend",
              body: `${ENDS} The owner sees the reason and can appeal.`,
            },
            scope === "location"
              ? { step: "suspend", scope, location_id: location.id, reason }
              : { step: "suspend", scope, organization_id: location.organization_id, reason },
          )
        }
      />
      {dialog}
      <ReportIncident location={location} />
    </section>
  );
}
