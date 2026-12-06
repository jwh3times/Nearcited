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
  const optOut = useMutation({ mutationFn: () => api.optOut(token) });
  const page = optOutPage(optOut.status, optOut.error);

  // The link is the only key to this page, so ask search engines to leave it alone.
  useNoIndex();

  useTheme();

  return (
    <StatusPage title={page.heading} logo>
      <p>{page.body}</p>
      {page.button && (
        <StatusActions>
          <button type="button" onClick={() => optOut.mutate()}>
            {page.button}
          </button>
        </StatusActions>
      )}
    </StatusPage>
  );
}
