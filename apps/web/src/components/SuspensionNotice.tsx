import {
  APPEAL_LENGTH,
  type OwnReviewSuspension,
  ReviewAppealInputSchema,
} from "@nearcited/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { api } from "../lib/api";
import { formatDate } from "../lib/format";
import { useIsOwner } from "../lib/owner";
import { noticesOf } from "../lib/review-monitor";
import { reviewRequestsKey } from "../lib/review-requests";
import { explained, TURNED_DOWN } from "../lib/suspensions";
import { ErrorNote } from "./ErrorNote";
import { LongField } from "./Field";

const suspensionsKey = (id: string) => [...reviewRequestsKey(id), "suspensions"];

/** What suspends a location's review requests. Only an owner is told. */
export function useSuspensions(id: string, organizationId: string) {
  const isOwner = useIsOwner(organizationId);
  return useQuery({
    queryKey: suspensionsKey(id),
    queryFn: () => api.reviewSuspensionsAt(id),
    enabled: isOwner,
    refetchInterval: 60_000,
  });
}

/** Why an owner's review requests stopped, what puts it right, and where an appeal stands. */
export function SuspensionNotice({ id, organizationId }: { id: string; organizationId: string }) {
  const { data } = useSuspensions(id, organizationId);
  const notices = useQuery({
    queryKey: [...reviewRequestsKey(id), "notices"],
    queryFn: () => api.reviewNoticesAt(id),
    enabled: useIsOwner(organizationId),
    refetchInterval: 60_000,
  });
  return (
    <>
      {notices.data &&
        noticesOf(notices.data).map(({ title, body }) => (
          <section key={title} className="card set-card" aria-label="Review request notice">
            <h2 className="set-title">{title}</h2>
            <p>{body}</p>
          </section>
        ))}
      {data?.suspensions.map((suspension) => (
        <Suspension key={suspension.id ?? "business"} location={id} suspension={suspension} />
      ))}
    </>
  );
}

function Suspension({
  location,
  suspension,
}: {
  location: string;
  suspension: OwnReviewSuspension;
}) {
  const { title, why, fix } = explained(suspension);
  const { id, suspended_at, lifted_at, appeals } = suspension;
  return (
    <section className="card set-card" aria-label="Review request suspension">
      <h2 className="set-title" role={lifted_at ? undefined : "alert"}>
        {title}
      </h2>
      <p>
        {why}
        {lifted_at
          ? ` Reinstated on ${formatDate(lifted_at)}.`
          : suspended_at && ` Suspended on ${formatDate(suspended_at)}.`}
      </p>
      <p>{fix}</p>
      {!lifted_at && (
        <p className="set-sub">
          Requests that were waiting are cancelled for good. Your printed code and links you already
          shared still open the review form, and customers can still use their privacy choices.
        </p>
      )}
      {appeals.map((appeal) => (
        <div key={appeal.submitted_at}>
          <p>
            {appeal.decided_at && appeal.outcome === "rejected"
              ? `We turned down your appeal on ${formatDate(appeal.decided_at)}: ${TURNED_DOWN[appeal.reason === "unsupported" ? "unsupported" : "not_corrected"].toLowerCase()}.`
              : appeal.decided_at
                ? `We accepted your appeal on ${formatDate(appeal.decided_at)}.`
                : appeal.overdue
                  ? `We have your appeal of ${formatDate(appeal.submitted_at)}. Our answer is late, and we’re sorry.`
                  : `We have your appeal of ${formatDate(appeal.submitted_at)}. We aim to answer by ${formatDate(appeal.due_at)}.`}
          </p>
          <details className="set-more">
            <summary>What you sent</summary>
            <p className="appeal-words">{appeal.statement}</p>
          </details>
        </div>
      ))}
      {id && suspension.can_appeal && <Appeal id={id} location={location} />}
    </section>
  );
}

function Appeal({ id, location }: { id: string; location: string }) {
  const client = useQueryClient();
  const [wrong, setWrong] = useState<string>();
  const send = useMutation({
    mutationFn: (statement: string) => api.appealSuspension(id, statement),
    onSettled: () => client.invalidateQueries({ queryKey: suspensionsKey(location) }),
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const read = ReviewAppealInputSchema.safeParse({
      statement: new FormData(event.currentTarget).get("statement"),
    });
    setWrong(read.error?.issues[0]?.message);
    if (read.success && !send.isPending) send.mutate(read.data.statement);
  };
  return (
    <form onSubmit={submit} noValidate>
      <LongField
        label="Your appeal"
        name="statement"
        required
        maxLength={APPEAL_LENGTH.max}
        hint="Say what happened, what you changed and when. Leave out customers’ names and addresses."
        {...(wrong && { error: wrong })}
      />
      <ErrorNote error={send.error} />
      <button type="submit" disabled={send.isPending}>
        Send the appeal
      </button>
      <p className="set-sub">We aim to answer within five business days, here on this page.</p>
    </form>
  );
}
