import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { StatusActions, StatusPage } from "../components/StatusPage";
import { api } from "../lib/api";
import { useNoIndex } from "../lib/no-index";
import { optOutPage } from "../lib/opt-out";
import { useTheme } from "../lib/theme";

/**
 * Where the link to opt out in a review request lands: a customer of a business, with no account.
 * Nothing is recorded until they click, so a mail scanner opening the link changes nothing. The
 * click opts their address out of every location of the business that sent the email.
 */
export function OptOut({ token }: { token: string }) {
  return <EmailChoices key={token} token={token} />;
}

function EmailChoices({ token }: { token: string }) {
  const choice = token.startsWith("v2.");
  const cache = useQueryClient();
  const queryKey = ["marketing-choice", token];
  const lookup = useQuery({
    queryKey,
    queryFn: () => api.marketingChoice(token),
    enabled: choice,
    retry: false,
    gcTime: 0,
  });
  const request = useMutation({
    mutationFn: () => api.marketingChoice(token, true),
    onSuccess: async (result) => {
      await cache.cancelQueries({ queryKey });
      cache.setQueryData(queryKey, result);
    },
  });
  const optOut = useMutation({
    mutationFn: async (scope: "cancel" | "business") => {
      if (scope === "cancel") await api.cancelReview(token);
      else await api.optOut(token);
      return scope;
    },
  });
  const page =
    optOut.data === "cancel"
      ? {
          heading: "Cancellation recorded",
          body: "This stops just the pending request. You can still choose a reminder on a future visit.",
          button: null,
        }
      : optOutPage(optOut.status, optOut.error);

  // The link is the only key to this page, so ask search engines to leave it alone.
  useNoIndex();

  useTheme();

  // The page works without a code. The privacy center behind this link asks for one.
  const more = choice && (
    <StatusActions>
      <a href={`/api/privacy-center?link=${encodeURIComponent(token)}`}>More privacy choices</a>
    </StatusActions>
  );
  const state = lookup.data?.marketing;
  if (state === "pending" || state === "completed" || request.isSuccess) {
    return (
      <StatusPage title="Review requests have stopped" logo>
        <p>Sample request. No real marketing preferences have changed.</p>
        {state === "completed" ? (
          <p>The business confirmed it has stopped all marketing emails to you.</p>
        ) : state === "pending" ? (
          <p>Your request to stop other marketing emails is still pending with the business.</p>
        ) : (
          <p>
            We couldn’t pass on your request to stop other marketing emails. Please contact the
            business directly.
          </p>
        )}
        {lookup.isError && <p role="alert">We couldn’t refresh the status. Try again.</p>}
        {state === "pending" && (
          <StatusActions>
            <button
              type="button"
              disabled={lookup.isFetching}
              onClick={() => void lookup.refetch()}
            >
              Check status
            </button>
          </StatusActions>
        )}
        {more}
      </StatusPage>
    );
  }

  return (
    <StatusPage title={page.heading} logo>
      <p>
        {choice && optOut.isIdle
          ? "Cancel only this request, or stop review emails from every location of this business."
          : page.body}
      </p>
      {choice && <p>We can’t recall an email the mail service has already accepted.</p>}
      {state === "available" && (
        <p>
          Sample request. The business handles other marketing emails separately. You can check its
          progress here.
        </p>
      )}
      {request.isError && (
        <p role="alert">
          We couldn’t confirm the marketing request. Try again or stop just review emails.
        </p>
      )}
      {request.isPending && <p role="status">Recording your choices…</p>}
      {page.button && (
        <StatusActions>
          {choice && !request.isPending && (
            <button type="button" onClick={() => optOut.mutate("cancel")}>
              Cancel this request
            </button>
          )}
          <button type="button" onClick={() => optOut.mutate("business")}>
            {choice ? "Stop these emails" : page.button}
          </button>
          {state === "available" && !request.isPending && (
            <button type="button" onClick={() => request.mutate()}>
              Stop all marketing emails from this business
            </button>
          )}
        </StatusActions>
      )}
      {more}
    </StatusPage>
  );
}
