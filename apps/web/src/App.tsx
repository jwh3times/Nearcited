import { type Me, TERMS_VERSION } from "@nearcited/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Navigate, Route, Routes, useLocation, useMatch, useNavigate } from "react-router";
import { InvitationNotices, InvitedPage } from "./components/Members";
import { OwnerAgreement } from "./components/OwnerAgreement";
import { Shell } from "./components/Shell";
import { CouldNotLoad } from "./components/StatusPage";
import { api } from "./lib/api";
import { takeRememberedPlan } from "./lib/billing";
import { useSession } from "./lib/session";
import { supabase } from "./lib/supabase";
import { readThroughBase, ViewingProvider } from "./lib/viewing";
import { AccountSettings } from "./pages/AccountSettings";
import { Audit } from "./pages/Audit";
import { Closed } from "./pages/Closed";
import { Connections } from "./pages/Connections";
import { GoogleReturn } from "./pages/GoogleReturn";
import { LocationDetail } from "./pages/LocationDetail";
import { Locations } from "./pages/Locations";
import { Bot } from "./pages/legal/Bot";
import { LegalDrafts } from "./pages/legal/LegalDrafts";
import { PolicyPage } from "./pages/legal/PolicyPage";
import { PRIVACY_VERSIONS } from "./pages/legal/privacy-versions";
import { Terms } from "./pages/legal/Terms";
import { TermsOctober2026 } from "./pages/legal/TermsOctober2026";
import { Onboarding } from "./pages/Onboarding";
import { Operator } from "./pages/Operator";
import { OperatorPlan } from "./pages/OperatorPlan";
import { OptOut } from "./pages/OptOut";
import { Pricing } from "./pages/Pricing";
import { ReviewCard } from "./pages/ReviewCard";
import { SignIn } from "./pages/SignIn";
import { WordPressReturn } from "./pages/WordPressReturn";

export function App() {
  const session = useSession();
  const audit = useMatch("/audit/:token");
  const optOut = useMatch("/opt-out/:token");
  const privacyDay = useMatch("/privacy/:day")?.params.day;
  const { pathname } = useLocation();

  // A shareable audit is for someone who has no account, so it comes before everything else.
  if (audit?.params.token) return <Audit token={audit.params.token} />;
  // So does the page a customer opts out of a business's review requests on.
  if (optOut?.params.token) return <OptOut token={optOut.params.token} />;
  // So do the policies, which have to be readable before signing in.
  if (pathname === "/privacy" || privacyDay)
    return (
      <PolicyPage
        title="Privacy policy"
        path="/privacy"
        versions={PRIVACY_VERSIONS}
        {...(privacyDay ? { requested: privacyDay } : {})}
      />
    );
  if (pathname === "/terms" || pathname === `/terms/${TERMS_VERSION}`) return <Terms />;
  if (pathname === "/terms/2026-10-31") return <TermsOctober2026 />;
  if (pathname === "/bot") return <Bot />;
  // Where an owner who closed their account lands, signed out.
  if (pathname === "/closed") return <Closed />;

  // And the price list, which a visitor reads before deciding to make an account.
  if (pathname === "/pricing") return <Pricing />;

  if (!supabase) {
    return (
      <main className="page-narrow">
        <h1>Supabase is not configured</h1>
        <p>
          Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> in{" "}
          <code>apps/web/.env.local</code>, then restart the dev server.
        </p>
      </main>
    );
  }
  if (session === undefined) return <p className="page-narrow status">Loading</p>;
  if (!session) return <SignIn />;
  return <SignedIn />;
}

function SignedIn() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const reading = useMatch("/operator/o/:organizationId/*");
  const settings = useMatch("/settings");

  if (me.isPending) return <p className="page-narrow status">Loading</p>;
  if (me.isError) return <CouldNotLoad error={me.error} logo />;

  // One organization per user for now. A switcher belongs in the app bar when that changes.
  const organization = me.data.organizations[0];
  // The first run has nothing to put in an app bar, so it gets the whole page. Someone invited
  // is asked about that first: joining is what they most likely came for.
  if (!organization) {
    return me.data.invitations.length > 0 ? (
      <InvitedPage invitations={me.data.invitations} />
    ) : (
      <Onboarding sampleData={me.data.sample_data} />
    );
  }
  const role = me.data.roles[organization.id];

  // The operator reading through a customer's account: the same pages, under another address.
  if (me.data.platform_role === "operator" && reading?.params.organizationId) {
    return <ReadThrough me={me.data} organizationId={reading.params.organizationId} />;
  }

  const pages = (
    <>
      <ReturnToPlan />
      <Routes>
        <Route
          index
          element={
            <Locations
              organization={organization}
              notices={
                <InvitationNotices
                  invitations={me.data.invitations}
                  organization={organization}
                  role={role}
                  userId={me.data.user_id}
                />
              }
            />
          }
        />
        <Route path="locations/:id" element={<LocationDetail />} />
        <Route path="locations/:id/review-card/:site" element={<ReviewCard />} />
        <Route
          path="settings"
          element={
            <AccountSettings
              organization={organization}
              email={me.data.email}
              platformRole={me.data.platform_role}
              role={role}
              userId={me.data.user_id}
            />
          }
        />
        <Route path="connections" element={<Connections organization={organization} />} />
        <Route path="wordpress/return" element={<WordPressReturn />} />
        <Route path="google/return" element={<GoogleReturn />} />
        {/* Only an operator has these pages. The server refuses everyone else what the first one reads. */}
        {me.data.platform_role === "operator" && <Route path="operator" element={<Operator />} />}
        {me.data.platform_role === "operator" && (
          <Route path="operator/legal-drafts" element={<LegalDrafts />} />
        )}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
  return (
    <Shell me={me.data} organization={organization}>
      {role === "owner" && !organization.is_test && !settings ? (
        <OwnerAgreement organization={organization} userId={me.data.user_id}>
          {pages}
        </OwnerAgreement>
      ) : (
        pages
      )}
    </Shell>
  );
}

/**
 * Takes someone who chose a plan on the price list before signing in back to it, once they have
 * an account to buy it for. They confirm there: nothing starts a checkout by itself.
 */
function ReturnToPlan() {
  const navigate = useNavigate();
  useEffect(() => {
    const plan = takeRememberedPlan();
    if (plan) navigate(`/pricing?plan=${encodeURIComponent(plan)}`, { replace: true });
  }, [navigate]);
  return null;
}

/**
 * A customer's account as the operator reads it: their app bar and their pages, with nothing to
 * change but the plan's limits.
 */
function ReadThrough({ me, organizationId }: { me: Me; organizationId: string }) {
  const organization = useQuery({
    queryKey: ["operator-organization", organizationId],
    queryFn: () => api.operatorOrganization(organizationId),
  });

  if (organization.isPending) return <p className="page-narrow status">Loading</p>;
  if (organization.isError) {
    return (
      <CouldNotLoad error={organization.error} logo>
        <a href="/operator">
          <span aria-hidden="true">← </span>Back to the operator view
        </a>
      </CouldNotLoad>
    );
  }
  const base = readThroughBase(organizationId);
  return (
    <ViewingProvider value={{ base, readOnly: true }}>
      <Shell me={me} organization={organization.data}>
        <Routes>
          <Route path={base}>
            <Route index element={<Locations organization={organization.data} />} />
            <Route path="locations/:id" element={<LocationDetail />} />
            <Route path="locations/:id/review-card/:site" element={<ReviewCard />} />
            <Route
              path="plan"
              element={<OperatorPlan key={organizationId} organization={organization.data} />}
            />
            <Route path="connections" element={<Connections organization={organization.data} />} />
            <Route path="*" element={<Navigate to={base} replace />} />
          </Route>
        </Routes>
      </Shell>
    </ViewingProvider>
  );
}
