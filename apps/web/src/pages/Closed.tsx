import { StatusActions, StatusPage } from "../components/StatusPage";

/**
 * Where an owner lands once they have asked for their account to be closed. They are signed out
 * already, so it reads nothing: the worker closes the account and emails them when it has.
 */
export function Closed() {
  return (
    <StatusPage title="Your account is being closed" logo>
      <p>
        Nearcited is deleting your organization and everything in it, then your sign-in. It takes a
        minute or two, and an email to your address says when it is done.
      </p>
      <StatusActions>
        {/* A full load: they are signed out, and the app starts again from the top. */}
        <a href="/">
          Back to Nearcited<span aria-hidden="true"> →</span>
        </a>
      </StatusActions>
    </StatusPage>
  );
}
