import {
  ACTION_KIND_DOING,
  type Action,
  type KindPermission,
  type LocationActions,
  NOTICE_HOLD_HOURS,
  REVIEW_EXCLUSIONS,
} from "@nearcited/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  actionState,
  actionText,
  approvableTogether,
  approveAllLabel,
  END_ASK,
  editable,
  giveAsk,
  isInvitation,
  isMarkup,
  isPage,
  kindTag,
  mayTakeBack,
  NOTHING_WAS_THERE,
  pageAddress,
  permissionShown,
  readyLine,
  replacedLabel,
  standingLine,
  TAKE_BACK_ASK,
  TAKE_BACK_SAYS,
  whatItReplaced,
  writtenBy,
} from "../lib/actions";
import { api } from "../lib/api";
import { formatDay } from "../lib/billing";
import { Asking } from "./Dialog";
import { ErrorNote } from "./ErrorNote";

interface ActionsProps {
  actions: LocationActions;
  /** The location's organization, whose standing permission this is. */
  organizationId: string;
  onChanged: () => void;
  /** True while the operator is reading a customer's account: they answer nothing. */
  readOnly?: boolean;
}

/**
 * What Nearcited would do for this location and is waiting for a yes, and the record of what
 * became of everything it proposed before. Nothing here is done until a member says so.
 */
export function Actions({ actions, organizationId, onChanged, readOnly }: ActionsProps) {
  const shown = actions.permissions.filter(
    (permission) => permissionShown(permission, actions) !== null,
  );
  const takenBack = (action: Action) =>
    actions.record.some((later) => later.takes_back === action.id && later.status !== "failed");
  const anyToTakeBack =
    !readOnly && actions.record.some((action) => mayTakeBack(action, takenBack(action)));
  return (
    <div className="acts">
      {actions.held && (
        <p className="acts-held" role="alert">
          Nothing more is being carried out for your organization for now. Something was done more
          than {NOTICE_HOLD_HOURS} hours ago and its owners have not been told of it yet. What you
          have approved is kept, and is carried out once they have been.
        </p>
      )}
      <div className="acts-columns">
        <section className="acts-main" aria-label="Waiting for your yes">
          <div className="acts-head">
            <h2>Waiting for your yes</h2>
            <p className="small muted">
              Nothing here is done until someone in your organization approves it.
            </p>
          </div>
          {actions.waiting.length === 0 && <p className="muted">Nothing is waiting.</p>}
          <ApproveAll
            requests={approvableTogether(actions.waiting)}
            onChanged={onChanged}
            readOnly={readOnly}
          />
          {actions.waiting
            .filter((action) => !isInvitation(action))
            .map((action) => (
              <Proposal key={action.id} action={action} onChanged={onChanged} readOnly={readOnly} />
            ))}
        </section>

        {shown.length > 0 && (
          <section className="acts-side" aria-label="Standing permission">
            <div className="acts-head">
              <h2>Standing permission</h2>
              <p className="small muted">
                An owner's or admin's yes in advance, for every location.
              </p>
            </div>
            {shown.map((permission) => (
              <Permission
                key={permission.kind}
                permission={permission}
                organizationId={organizationId}
                mayChange={actions.may_change_permission && !readOnly}
                onChanged={onChanged}
              />
            ))}
          </section>
        )}
      </div>

      {actions.record.length > 0 && (
        <section className="card acts-history" aria-label="What happened">
          <div className="acts-head">
            <h2>What happened</h2>
            <p className="small muted">Everything that was proposed and what became of it.</p>
          </div>
          <div className="acts-rows">
            {actions.record.map((action) => (
              <Recorded
                key={action.id}
                action={action}
                takenBack={takenBack(action)}
                onChanged={onChanged}
                readOnly={readOnly}
              />
            ))}
          </div>
          {anyToTakeBack && <p className="acts-foot">{TAKE_BACK_SAYS}</p>}
        </section>
      )}
    </div>
  );
}

/**
 * Standing permission for one kind of action: offered to an owner or admin once three were
 * approved as proposed and done, or standing, with who gave it and a switch to end it.
 */
function Permission({
  permission,
  organizationId,
  mayChange,
  onChanged,
}: {
  permission: KindPermission;
  organizationId: string;
  /** Whether the reader may give or end it: an owner or admin, not the operator reading. */
  mayChange: boolean;
  onChanged: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const give = useMutation({
    mutationFn: () => api.giveStandingPermission(organizationId, permission.kind),
    onSuccess: onChanged,
  });
  const end = useMutation({
    mutationFn: () => api.endStandingPermission(organizationId, permission.kind),
    onSuccess: onChanged,
  });
  const doing = ACTION_KIND_DOING[permission.kind];
  return (
    <article
      className={`card act${permission.standing ? "" : " act-offer"}`}
      aria-label={`Standing permission to ${doing}`}
    >
      {permission.standing ? (
        <>
          <span className="tag ok">On</span>
          <h3 className="act-name">Done without asking: {doing}</h3>
          <p className="small muted">{standingLine(permission.standing, formatDay)}</p>
          {mayChange && (
            <div className="button-row">
              <button
                type="button"
                className="secondary"
                disabled={end.isPending}
                onClick={() => setAsking(true)}
              >
                {end.isPending ? "Switching off" : "Switch it off"}
              </button>
            </div>
          )}
          <Asking
            ask={END_ASK}
            open={asking}
            destructive
            onClose={() => setAsking(false)}
            onConfirm={() => end.mutate()}
          />
        </>
      ) : (
        <>
          <h3 className="act-name">Stop asking: {doing}?</h3>
          <p className="small muted">
            Three of these were approved as proposed and carried out. Nearcited can do the next ones
            without waiting for a yes, at every location of your organization, and tell your owners
            afterwards. You can switch it off at any time.
          </p>
          <div className="button-row">
            <button type="button" disabled={give.isPending} onClick={() => setAsking(true)}>
              {give.isPending ? "Giving permission" : "Do these without asking"}
            </button>
          </div>
          <Asking
            ask={giveAsk(permission.kind)}
            open={asking}
            onClose={() => setAsking(false)}
            onConfirm={() => give.mutate()}
          />
        </>
      )}
      <ErrorNote error={give.error ?? end.error} />
    </article>
  );
}

/** One action waiting for an answer: what it would do, what it replaces, and the two answers. */
function Proposal({
  action,
  onChanged,
  readOnly,
}: {
  action: Action;
  onChanged: () => void;
  readOnly?: boolean;
}) {
  const [text, setText] = useState(action.proposed_text ?? "");
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const changed = action.proposed_text !== null && text.trim() !== action.proposed_text;
  const approve = useMutation({
    mutationFn: () => api.approveAction(action.id, changed ? text : undefined),
    onSuccess: onChanged,
  });
  const decline = useMutation({
    mutationFn: () => api.declineAction(action.id, reason.trim() || undefined),
    onSuccess: onChanged,
  });
  const busy = approve.isPending || decline.isPending;
  const code = isMarkup(action);

  return (
    <article className="card act" aria-label={action.summary}>
      <div className="act-top">
        <span className="tag">{kindTag(action.kind)}</span>
        <span className="small muted">{actionState(action, formatDay)}</span>
      </div>
      <h3 className="act-name lead">{action.summary}</h3>
      <div className={`act-pair${code ? " code" : ""}`}>
        <div className="act-now">
          <span className="act-label">What is there now</span>
          <div className="act-was">
            <Shown action={action} text={action.seen?.text ?? null} empty="Nothing" />
          </div>
        </div>
        {action.proposed_text !== null &&
          (readOnly || !editable(action) ? (
            <div className="act-would">
              {!readOnly && (
                <span className="act-label">What it would put there. {writtenBy(action)}.</span>
              )}
              <Shown action={action} text={action.proposed_text} empty="" block />
            </div>
          ) : (
            <label className="act-would">
              <span className="act-label">What it would say. {writtenBy(action)}.</span>
              <textarea
                rows={isPage(action) ? 14 : 3}
                value={text}
                disabled={busy}
                onChange={(event) => setText(event.target.value)}
              />
              {isPage(action) && (
                <span className="small muted">
                  The first line is the page's title, and a line starting “## ” is a heading. It is
                  published at {pageAddress(action, text)}, with your business's name, address and
                  phone number added at the end.
                </span>
              )}
            </label>
          ))}
      </div>
      {!readOnly && !declining && (
        <div className="button-row">
          <button
            type="button"
            disabled={busy || (action.proposed_text !== null && text.trim() === "")}
            onClick={() => approve.mutate()}
          >
            {approve.isPending ? "Approving" : changed ? "Approve as changed" : "Approve"}
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => setDeclining(true)}
          >
            Decline
          </button>
        </div>
      )}
      {!readOnly && declining && (
        <div className="act-decline">
          <label>
            <span className="act-label">
              Why not, if you want to say. It is kept with the record.
            </span>
            <input
              type="text"
              maxLength={200}
              value={reason}
              disabled={busy}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <div className="button-row">
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() => decline.mutate()}
            >
              {decline.isPending ? "Declining" : "Decline it"}
            </button>
            <button
              type="button"
              className="act-back"
              disabled={busy}
              onClick={() => setDeclining(false)}
            >
              Back
            </button>
          </div>
        </div>
      )}
      <ErrorNote error={approve.error ?? decline.error} />
    </article>
  );
}

/** Only the server chooses the set. Serialize exclusions with approval while the list refreshes. */
function ApproveAll({
  requests,
  onChanged,
  readOnly,
}: {
  requests: Action[];
  onChanged: () => void;
  readOnly?: boolean;
}) {
  const id = requests[0]?.location_id ?? "";
  const client = useQueryClient();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const { data: capacity } = useQuery({
    queryKey: ["review-capacity", id],
    queryFn: () => api.reviewCapacity(id),
    enabled: !!id && !readOnly,
    refetchInterval: 30000,
  });
  const decision = useMutation({
    mutationFn: async (exclude: string | null) => {
      if (exclude) await api.declineAction(exclude, reasons[exclude]);
      else await api.approveReviewRequests(id);
    },
    onSettled: async () => {
      onChanged();
      await client.invalidateQueries({ queryKey: ["review-capacity", id] });
    },
  });
  if (!id) return null;
  return (
    <>
      <div className="acts-ready">
        <div className="acts-ready-text">
          <strong>{readyLine(requests.length)}</strong>
          <span className="small muted">
            Simulation only. No email will be sent. Approval covers every eligible request waiting
            here and still requires customer consent. Exclude only for a documented reason,
            regardless of the review you expect.
          </span>
          {capacity?.waiting.map((slot) => (
            <span key={slot.scheduled_at}>
              {slot.remaining} places left across the organization for{" "}
              {new Date(slot.scheduled_at).toUTCString()}
            </span>
          ))}
        </div>
        {!readOnly && (
          <button type="button" disabled={decision.isPending} onClick={() => decision.mutate(null)}>
            {approveAllLabel}
          </button>
        )}
        <ErrorNote error={decision.error} />
      </div>
      {requests.map((action) => (
        <article key={action.id} className="card act">
          <h3 className="act-name">{action.summary}</h3>
          <p>
            Approve before 10 a.m. local time the day after the transaction (
            {new Date(action.lapses_at).toUTCString()}).
          </p>
          {!readOnly && (
            <div className="button-row">
              <select
                aria-label="Exclusion reason"
                disabled={decision.isPending}
                value={reasons[action.id] ?? ""}
                onChange={(e) => setReasons({ ...reasons, [action.id]: e.target.value })}
              >
                <option value="">Choose an exclusion reason</option>
                {REVIEW_EXCLUSIONS.map((reason) => (
                  <option key={reason}>{reason}</option>
                ))}
              </select>
              <button
                type="button"
                className="secondary"
                disabled={decision.isPending || !reasons[action.id]}
                onClick={() => decision.mutate(action.id)}
              >
                Exclude request
              </button>
            </div>
          )}
        </article>
      ))}
    </>
  );
}

/** How a record's mark reads at a glance: done, on its way, failed, or answered no or lapsed. */
const TONES: Record<Action["status"], string> = {
  proposed: "waiting",
  approved: "waiting",
  done: "done",
  failed: "failed",
  declined: "off",
  lapsed: "off",
};

/** One action that has been answered or has lapsed: what it was, and what became of it. */
function Recorded({
  action,
  takenBack,
  onChanged,
  readOnly,
}: {
  action: Action;
  /** Whether it has been taken back, or is being, so there is nothing more to take back. */
  takenBack: boolean;
  onChanged: () => void;
  readOnly?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const retry = useMutation({ mutationFn: () => api.retryAction(action.id), onSuccess: onChanged });
  const takeBack = useMutation({
    mutationFn: () => api.takeBackAction(action.id),
    onSuccess: onChanged,
  });
  const text = actionText(action);
  const replaced = whatItReplaced(action, formatDay);
  const tone = action.review_delivery
    ? {
        accepted: "waiting",
        unknown: "waiting",
        expired: "off",
        delivered: "done",
        late: "done",
        failed: "failed",
      }[action.review_delivery]
    : TONES[action.status];
  const failed = tone === "failed";
  return (
    <article className="act-row" aria-label={action.summary}>
      <span className={`act-dot ${tone}`} aria-hidden="true" />
      <div className="act-row-body">
        <h3 className="act-name">{action.summary}</h3>
        {text !== null && <Shown action={action} text={text} empty="" block />}
        {text === null && action.takes_back !== null && (
          <p>It took away what the earlier action had put there.</p>
        )}
        <p className={`act-status${failed ? " failed" : ""}`}>{actionState(action, formatDay)}</p>
        {replaced !== null && (
          <details className="act-replaced">
            <summary>{replacedLabel(action)}</summary>
            {action.seen_dropped_at === null ? (
              <Shown
                action={action}
                text={action.seen?.text ?? null}
                empty={NOTHING_WAS_THERE}
                block
              />
            ) : (
              <p>{replaced}</p>
            )}
          </details>
        )}
        <ErrorNote error={retry.error ?? takeBack.error} />
      </div>
      {failed && !readOnly && !isInvitation(action) && (
        <button
          type="button"
          className="secondary"
          disabled={retry.isPending}
          onClick={() => retry.mutate()}
        >
          {retry.isPending ? "Asking again" : "Try again"}
        </button>
      )}
      {mayTakeBack(action, takenBack) && !readOnly && (
        <>
          <button
            type="button"
            className="secondary"
            disabled={takeBack.isPending}
            onClick={() => setAsking(true)}
          >
            {takeBack.isPending ? "Asking" : "Take it back"}
          </button>
          <Asking
            ask={TAKE_BACK_ASK}
            open={asking}
            destructive
            onClose={() => setAsking(false)}
            onConfirm={() => takeBack.mutate()}
          />
        </>
      )}
    </article>
  );
}

/**
 * What an action read or would put there. Markup is shown as it is written, so nobody approves
 * code they were shown as prose; anything else is shown as text. `empty` stands for nothing.
 */
function Shown({
  action,
  text,
  empty,
  block = false,
}: {
  action: Action;
  text: string | null;
  empty: string;
  /** A paragraph of its own, rather than one side of a pair. */
  block?: boolean;
}) {
  if (text === null) return block ? <p>{empty}</p> : <span>{empty}</span>;
  if (isMarkup(action)) {
    return (
      <pre className="action-code">
        <code>{text}</code>
      </pre>
    );
  }
  if (isPage(action)) return <p className="action-copy">{text}</p>;
  return block ? <p>{text}</p> : <span>{text}</span>;
}
