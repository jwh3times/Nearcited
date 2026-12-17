import { type Organization, TERMS_VERSION } from "@nearcited/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { api } from "../lib/api";
import { TERMS_DATE } from "../lib/legal";
import { ErrorNote } from "./ErrorNote";

export function TermsLink() {
  return (
    <a href={`/terms/${TERMS_VERSION}`} target="_blank" rel="noopener noreferrer">
      Terms of service · {TERMS_DATE}
    </a>
  );
}

export function useOwnerTerms(organizationId: string | undefined, userId: string | undefined) {
  const queryKey = ["owner-terms", organizationId, userId];
  const terms = useQuery({
    queryKey,
    queryFn: () => api.ownerTerms(organizationId ?? ""),
    enabled: Boolean(organizationId && userId),
    refetchOnWindowFocus: true,
  });
  const current = terms.data?.current_version;
  const accepted = terms.isSuccess && terms.data.history.some((row) => row.version === current);
  return { terms, queryKey, current, accepted };
}

/** Settings stays reachable for cancellation and export even if the terms cannot load. */
export function OwnerAgreement({
  organization,
  userId,
  children,
}: {
  organization: Organization;
  userId: string;
  children?: ReactNode;
}) {
  const client = useQueryClient();
  const { terms, queryKey, current, accepted } = useOwnerTerms(organization.id, userId);
  const accept = useMutation({
    mutationFn: () => api.acceptTerms(organization.id),
    onSuccess: (receipt) => {
      client.setQueryData(queryKey, receipt);
    },
  });
  if (children && accepted) return children;
  const card = (
    <section className="card set-card" aria-label="Terms of service">
      {children ? (
        <h1>Review the terms of service</h1>
      ) : (
        <h2 className="set-side-title">Terms of service</h2>
      )}
      <ErrorNote error={terms.error ?? accept.error} />
      {terms.isPending && <p role="status">Checking your terms…</p>}
      {terms.isSuccess &&
        !accepted &&
        (current === TERMS_VERSION ? (
          <>
            <p>
              Read the <TermsLink />. By accepting, you confirm you can agree on behalf of{" "}
              {organization.name}.
            </p>
            <button type="button" disabled={accept.isPending} onClick={() => accept.mutate()}>
              Accept terms for {organization.name}
            </button>
          </>
        ) : (
          <p>Reload to review the latest terms before accepting.</p>
        ))}
      {terms.data?.history.map((row) => (
        <p key={row.version}>
          You accepted <a href={`/terms/${row.version}`}>version {row.version}</a> on{" "}
          <time dateTime={row.accepted_at}>{new Date(row.accepted_at).toUTCString()}</time>.
        </p>
      ))}
      {children && (
        <p>
          You can still export your records, cancel or close your account in{" "}
          <Link to="/settings">Account settings</Link>.
        </p>
      )}
    </section>
  );
  return children ? <main className="page-narrow">{card}</main> : card;
}
