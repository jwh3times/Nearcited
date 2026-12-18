import { type Location, requestToSend, type Task } from "@nearcited/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../lib/api";
import { asking, CODE_WORDS, cardPath, REQUEST_WORDS } from "../lib/asking";
import { useCopy } from "../lib/copy";
import { useViewing } from "../lib/viewing";
import { ErrorNote } from "./ErrorNote";
import { DownloadCode, ReviewCode } from "./ReviewCode";

interface TaskAskingProps {
  task: Task;
  location: Location;
}

/**
 * What an owner asks their customers for a review with, once a task holds the link to send: a
 * short request to copy into a text or an email, and the same link as a code to print or save.
 * Permanent codes still open the form directly. A transaction link is separate and
 * records only the declaration. Neither path sends a message or completes the task.
 */
export function TaskAsking({ task, location }: TaskAskingProps) {
  const { copied, copy } = useCopy();
  const { base, readOnly } = useViewing();
  const given = asking(task, location);
  if (!given) return null;
  const request = requestToSend(given);

  return (
    <>
      {!readOnly && given.site === "google.com" && (
        <TransactionLink key={location.id + given.link} id={location.id} />
      )}
      <div className="paste-block">
        <p>{REQUEST_WORDS.about}</p>
        <p className="request-text">{request}</p>
        <p>{REQUEST_WORDS.terms}</p>
        <div className="paste-actions">
          <button type="button" className="secondary" onClick={() => copy(request)}>
            {copied === "yes" ? "Copied" : REQUEST_WORDS.copy}
          </button>
          <span role="status">
            {copied === "no" && "It could not be copied for you. Select it above and copy it."}
          </span>
        </div>
      </div>
      <div className="paste-block">
        <p>{CODE_WORDS.about}</p>
        <ReviewCode link={given.link} />
        <div className="paste-actions">
          <Link className="button secondary" to={cardPath(base, location.id, given.site)}>
            {CODE_WORDS.print}
          </Link>
          <DownloadCode given={given} />
        </div>
      </div>
    </>
  );
}

function TransactionLink({ id }: { id: string }) {
  // Retry the same declaration after a lost response, even across local midnight.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const issue = useMutation({ mutationFn: () => api.issueReviewLink(id, key) });
  const { data: capacity } = useQuery({
    queryKey: ["review-capacity", id],
    queryFn: () => api.reviewCapacity(id),
    refetchInterval: (query) => (query.state.data ? 30000 : false),
  });

  const url =
    issue.data && new URL(`/api/review-links/${issue.data.token}`, window.location.origin).href;
  return (
    <section className="paste-block" aria-label="Transaction invitation">
      <p>
        Offer this to every customer after a completed job or purchase. Creating a link confirms the
        transaction is complete. Email is unavailable.
      </p>
      {capacity && (
        <div role="status">
          <p>
            Simulation only. Places left for tomorrow at 10 a.m. local time across the organization:{" "}
            {capacity.remaining} ({capacity.month.slice(0, 7)} UTC).
          </p>
          {capacity.owner_notice && (
            <p>Owner notice: No delivery places remain. Customers can still review on Google.</p>
          )}
        </div>
      )}
      {url ? (
        <>
          <p>Transaction reference for the Actions tab: {key.slice(0, 8)}</p>
          <ReviewCode link={url} />
          <div className="paste-actions">
            <a href={url} className="button secondary" target="_blank" rel="noreferrer">
              Open invitation
            </a>
            <CopyInvitation key={url} url={url} />
            <button
              type="button"
              className="secondary"
              onClick={() => {
                issue.reset();
                setKey(crypto.randomUUID());
              }}
            >
              Next transaction
            </button>
          </div>
        </>
      ) : (
        <button type="button" disabled={issue.isPending} onClick={() => issue.mutate()}>
          Create link for a completed transaction
        </button>
      )}
      <ErrorNote error={issue.error} />
    </section>
  );
}

function CopyInvitation({ url }: { url: string }) {
  const { copy, copied } = useCopy();
  return (
    <>
      <button type="button" className="secondary" onClick={() => copy(url)}>
        Copy invitation
      </button>
      <span role="status">
        {copied === "yes" ? "Invitation copied" : copied === "no" ? url : null}
      </span>
    </>
  );
}
