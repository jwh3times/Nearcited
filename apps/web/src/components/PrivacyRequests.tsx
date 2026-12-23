import {
  JurisdictionSchema,
  PRIVACY_PARTIES,
  type PrivacyCase,
  type PrivacyHeld,
  type PrivacyStep,
} from "@nearcited/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useState } from "react";
import { api } from "../lib/api";
import type { Ask } from "../lib/dialog";
import { count, formatDate } from "../lib/format";
import { PRIVACY_EMAIL } from "../lib/legal";
import { Asking } from "./Dialog";
import { ErrorNote } from "./ErrorNote";
import { Field } from "./Field";

const KINDS: Record<PrivacyCase["kind"], string> = {
  access: "See what is held",
  correction: "Correct a record",
  deletion: "Delete what is held",
};
const SUBJECTS: Record<NonNullable<PrivacyCase["subject"]>, string> = {
  visit: "wasn’t the customer for that visit",
  declarations: "age or state is wrong",
  choice: "didn’t make that choice",
};
const PARTIES: Record<(typeof PRIVACY_PARTIES)[number], string> = {
  merchant: "The business’s owner",
  supabase: "Supabase",
  cloudflare: "Cloudflare",
  resend: "Resend",
};
const ANSWERS = {
  done: "Done",
  nothing_held: "Declined: nothing is held",
  accurate: "Declined: the record is accurate",
} as const;
type Answer = keyof typeof ANSWERS;

const CASES = ["operator-privacy-requests"];
const breached = (item: PrivacyCase) => !!item.breach_at && !item.breach_assessed_at;

function standing(item: PrivacyCase): string {
  if (item.closed_at) return item.outcome === "done" ? "Closed: done" : "Closed: declined";
  if (!item.acknowledged_at) return `Acknowledge by ${formatDate(item.ack_due_at)}`;
  return `Answer by ${formatDate(item.due_at)}`;
}

/**
 * The privacy requests customers filed, for the operator to work. No request says whose it is,
 * and nothing typed here goes to a customer.
 */
export function PrivacyRequests() {
  const cases = useQuery({
    queryKey: CASES,
    queryFn: api.privacyRequests,
    refetchInterval: 60_000,
  });
  return (
    <section className="card op-card" aria-labelledby="op-privacy-title">
      <div className="op-head">
        <h2 id="op-privacy-title">Privacy requests</h2>
        <p className="op-sub">
          Filed in the privacy center, the most urgent first. Requests sent to {PRIVACY_EMAIL} are
          not listed here.
        </p>
      </div>
      {cases.isPending && <p className="status">Loading</p>}
      <ErrorNote error={cases.error} />
      {cases.data?.cases.length === 0 && <p className="muted">No privacy requests.</p>}
      {cases.data?.cases.map((item) => (
        <Request key={item.id} item={item} />
      ))}
    </section>
  );
}

function Request({ item }: { item: PrivacyCase }) {
  const client = useQueryClient();
  const [held, setHeld] = useState<PrivacyHeld | null>(null);
  const [asking, setAsking] = useState<{ ask: Ask; change: PrivacyStep } | null>(null);
  const step = useMutation({
    mutationFn: (change: PrivacyStep) => api.workPrivacyRequest(item.id, change),
    onSuccess: (result) => {
      if (result.held) setHeld(result.held);
    },
    onSettled: () => {
      setAsking(null);
      return client.invalidateQueries({ queryKey: CASES });
    },
  });
  const take = (change: PrivacyStep) => {
    if (!step.isPending) step.mutate(change);
  };

  return (
    <details className="op-request">
      <summary>
        <span className="op-who">{KINDS[item.kind]}</span>
        <span>{item.business ?? "No verified business"}</span>
        {breached(item) && <span className="tag danger">Suspected breach</span>}
        {item.overdue && <span className="tag danger">Late</span>}
        {item.appealed_at && <span className="tag">Appeal</span>}
        <span className="small muted">{standing(item)}</span>
      </summary>
      <div className="op-request-body">
        <dl className="op-facts">
          <dt>Reference</dt>
          <dd>{item.id}</dd>
          {item.subject && (
            <>
              <dt>The customer says</dt>
              <dd>{SUBJECTS[item.subject]}</dd>
            </>
          )}
          <dt>Received</dt>
          <dd>{formatDate(item.received_at)}</dd>
          <dt>Answer by</dt>
          <dd>{formatDate(item.due_at)}</dd>
          {item.jurisdiction && (
            <>
              <dt>State or country</dt>
              <dd>{item.jurisdiction}</dd>
            </>
          )}
          {item.help.map((help) => (
            <Help key={help.party} help={help} />
          ))}
        </dl>
        {held && <Held held={held} />}
        <ErrorNote error={step.error} />
        {!item.closed_at &&
          (item.acknowledged_at ? (
            <Work item={item} busy={step.isPending} take={take} ask={setAsking} />
          ) : (
            <Acknowledge declared={item.declared} busy={step.isPending} take={take} />
          ))}
        <Breach item={item} busy={step.isPending} take={take} ask={setAsking} />
      </div>
      {asking && (
        <Asking
          open
          ask={asking.ask}
          destructive={asking.change.step === "carry_out"}
          onClose={() => setAsking(null)}
          onConfirm={() => take(asking.change)}
        />
      )}
    </details>
  );
}

function Help({ help }: { help: PrivacyCase["help"][number] }) {
  return (
    <>
      <dt>{PARTIES[help.party]}</dt>
      <dd>
        {help.confirmed_at
          ? `Answered ${formatDate(help.confirmed_at)}`
          : `Asked ${formatDate(help.asked_at)}`}
      </dd>
    </>
  );
}

/** What the last lookup found, in counts. */
function Held({ held }: { held: PrivacyHeld }) {
  return (
    <div role="status">
      <p>What is held now:</p>
      <ul>
        <li>{count(held.unsent, "unsent request")}</li>
        <li>{count(held.addresses, "email address", "email addresses")}</li>
        <li>{count(held.consents, "consent record")}</li>
        <li>{count(held.links, "working email link")}</li>
        {held.repeat && <li>That a request was sent</li>}
        {held.opted_out && <li>An opt-out</li>}
        {held.marketing && <li>A stop to the business’s other marketing</li>}
      </ul>
    </div>
  );
}

interface StepProps {
  busy: boolean;
  take: (change: PrivacyStep) => void;
}
interface AskingProps extends StepProps {
  item: PrivacyCase;
  ask: (asking: { ask: Ask; change: PrivacyStep }) => void;
}

const LegalDeadline = ({ value }: { value?: string | null }) => (
  <Field
    label="Earlier legal deadline"
    name="legal_due_on"
    type="date"
    defaultValue={value ?? ""}
    hint="Leave empty if the law gives no earlier day."
  />
);
const legalDay = (data: FormData) => String(data.get("legal_due_on") ?? "") || null;

function submitted(event: FormEvent<HTMLFormElement>): FormData {
  event.preventDefault();
  return new FormData(event.currentTarget);
}

function Acknowledge({ declared, busy, take }: StepProps & Pick<PrivacyCase, "declared">) {
  const [wrong, setWrong] = useState(false);
  return (
    <form
      autoComplete="off"
      onSubmit={(event) => {
        const data = submitted(event);
        const jurisdiction = JurisdictionSchema.safeParse(
          String(data.get("jurisdiction") ?? "").trim(),
        );
        setWrong(!jurisdiction.success);
        if (jurisdiction.success)
          take({
            step: "acknowledge",
            jurisdiction: jurisdiction.data,
            legal_due_on: legalDay(data),
          });
      }}
    >
      <div className="field-grid">
        <Field
          label="State or country"
          name="jurisdiction"
          required
          maxLength={7}
          defaultValue={declared ?? ""}
          hint={
            declared
              ? "The customer said this when they agreed to a review email."
              : "A code such as US-NC, or unknown."
          }
          {...(wrong && { error: "Use a code such as US-NC, or unknown." })}
        />
        <LegalDeadline />
      </div>
      <button type="submit" disabled={busy}>
        Acknowledge
      </button>
    </form>
  );
}

function Work({ item, busy, take, ask }: AskingProps) {
  const [answer, setAnswer] = useState<Answer>("done");
  const answers = (Object.keys(ANSWERS) as Answer[]).filter(
    (key) => key !== "accurate" || item.kind === "correction",
  );
  const close = () =>
    ask({
      ask: {
        title: "Close this request?",
        confirm: "Close the request",
        body:
          answer === "done" && item.kind === "access"
            ? "The customer can then read their consent records on the privacy page, once they verify their address. They can appeal for 60 days."
            : "The database looks again first, and refuses if the records don’t bear the answer out. The customer reads the answer on the privacy page and can appeal for 60 days.",
      },
      change:
        answer === "done"
          ? { step: "close", outcome: "done", reason: null }
          : { step: "close", outcome: "declined", reason: answer },
    });
  const waiting = item.help.filter((help) => !help.confirmed_at);
  return (
    <>
      <div className="button-row">
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => take({ step: "look" })}
        >
          Look up what is held
        </button>
        {item.looked_at && item.kind !== "access" && (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() =>
              ask({
                ask: {
                  title: "Carry out this request?",
                  confirm: "Carry it out",
                  body: `This cancels the customer’s unsent requests and deletes their address${item.kind === "correction" ? ", and marks the disputed records" : ""}. It can’t be undone.`,
                },
                change: { step: "carry_out" },
              })
            }
          >
            Carry it out
          </button>
        )}
        {waiting.map(({ party }) => (
          <button
            key={party}
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => take({ step: "confirm", party })}
          >
            {PARTIES[party]} answered
          </button>
        ))}
      </div>
      {item.looked_at && (
        <div className="op-request-form">
          <label className="field">
            Answer
            <select value={answer} onChange={(event) => setAnswer(event.target.value as Answer)}>
              {answers.map((key) => (
                <option key={key} value={key}>
                  {ANSWERS[key]}
                </option>
              ))}
            </select>
          </label>
          <button type="button" disabled={busy} onClick={close}>
            Close the request
          </button>
        </div>
      )}
      <form
        className="op-request-form"
        onSubmit={(event) => {
          const party = PRIVACY_PARTIES.find((key) => key === submitted(event).get("party"));
          if (party) take({ step: "ask", party });
        }}
      >
        <label className="field">
          Ask for help from
          <select name="party">
            {PRIVACY_PARTIES.map((key) => (
              <option key={key} value={key}>
                {PARTIES[key]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="secondary" disabled={busy}>
          Record that you asked
        </button>
        <p className="small muted">
          An owner sees a notice in the app. Write to a company yourself. Ask only when you can’t
          answer without it.
        </p>
      </form>
      <form
        onSubmit={(event) => {
          const data = submitted(event);
          take({ step: "deadline", complex: data.has("complex"), legal_due_on: legalDay(data) });
        }}
      >
        <label className="check">
          <input type="checkbox" name="complex" defaultChecked={item.complex} />
          This is a complex request, with thirty days to answer
        </label>
        <LegalDeadline value={item.legal_due_on} />
        <button type="submit" className="secondary" disabled={busy}>
          Update the deadline
        </button>
      </form>
    </>
  );
}

/** Apart from the request's own steps: a breach can be suspected before it opens or after it closes. */
function Breach({ item, busy, take, ask }: AskingProps): ReactNode {
  if (!breached(item))
    return (
      <button
        type="button"
        className="secondary"
        disabled={busy}
        onClick={() =>
          ask({
            ask: {
              title: "Report a suspected breach?",
              confirm: "Report it",
              body: "This puts the request at the top and holds it open until you record an assessment. The customer isn’t told. Follow the incident plan now.",
            },
            change: { step: "breach" },
          })
        }
      >
        Report a suspected breach
      </button>
    );
  return (
    <form
      autoComplete="off"
      onSubmit={(event) =>
        take({
          step: "assess",
          breach_case: String(submitted(event).get("breach_case") ?? "").trim(),
        })
      }
    >
      <Field
        label="Incident reference"
        name="breach_case"
        required
        pattern="[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"
        hint="The ID of the incident’s own restricted file. Write no details here."
      />
      <button type="submit" disabled={busy}>
        Record the assessment
      </button>
    </form>
  );
}
