import { useMutation } from "@tanstack/react-query";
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
  const choice = token.startsWith("v2.");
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

  return (
    <StatusPage title={page.heading} logo>
      <p>
        {choice && optOut.isIdle
          ? "Cancel only this request, or stop review emails from every location of this business."
          : page.body}
      </p>
      {choice && <p>We can’t recall an email the mail service has already accepted.</p>}
      {page.button && (
        <StatusActions>
          {choice && (
            <button type="button" onClick={() => optOut.mutate("cancel")}>
              Cancel this request
            </button>
          )}
          <button type="button" onClick={() => optOut.mutate("business")}>
            {choice ? "Stop these emails" : page.button}
          </button>
        </StatusActions>
      )}
    </StatusPage>
  );
}
