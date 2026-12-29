import { CONNECTION_KIND_LABELS, type LocationDetail, type Organization } from "@nearcited/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../lib/api";
import { DELETE_LOCATION_SUB, deleteLocationAsk } from "../lib/location";
import { reviewRequestsKey } from "../lib/review-requests";
import { BusinessVerification } from "./BusinessVerification";
import { Asking } from "./Dialog";
import { ErrorNote } from "./ErrorNote";
import { LocationEditor } from "./LocationEditor";
import { MerchantOnboarding } from "./MerchantOnboarding";
import { ReviewRequests } from "./ReviewRequests";
import { SuspendReviews } from "./ReviewSuspensions";

interface SettingsTabProps {
  detail: LocationDetail;
  organization: Organization | undefined;
  /** Where the account's pages are, for the links that lead back into it. */
  base: string;
  /** True while the operator is reading a customer's account, where nothing is changed. */
  readOnly: boolean;
  onChanged: () => unknown;
}

/**
 * A location's Settings tab: its details and review requests in the wide column, and beside them
 * what it is connected to, its inactive prompts and keywords, and deleting it.
 */
export function SettingsTab({ detail, organization, base, readOnly, onChanged }: SettingsTabProps) {
  const { location, queries, connections } = detail;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const setQueryActive = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => api.setQueryActive(id, active),
    onSuccess: onChanged,
  });
  const removeLocation = useMutation({
    mutationFn: () => api.deleteLocation(location.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["locations"] });
      navigate("/");
    },
  });
  const inactive = queries.filter((query) => !query.is_active);

  return (
    <div className="set">
      <div className="set-main">
        <LocationEditor
          // Another location starts the form from what is on file for it.
          key={location.id}
          location={location}
          readOnly={readOnly}
          onSaved={async () => {
            onChanged();
            await queryClient.invalidateQueries({ queryKey: ["locations"] });
            // Whether review requests can be turned on rests on the time zone and category.
            await queryClient.invalidateQueries({ queryKey: reviewRequestsKey(location.id) });
          }}
        />
        <BusinessVerification location={location} operatorView={readOnly} />
        {readOnly && <SuspendReviews location={location} />}
        {!readOnly && <MerchantOnboarding key={`setup-${location.id}`} id={location.id} />}
        <ReviewRequests
          location={location}
          allowances={organization?.allowances}
          readOnly={readOnly}
        />
      </div>
      <div className="set-side">
        {connections.length > 0 && (
          <section className="card set-card" aria-labelledby="set-connected-title">
            <h2 id="set-connected-title" className="set-side-title">
              Connected accounts
            </h2>
            <dl className="set-accounts">
              {connections.map((connection) => (
                <div key={connection.connection_id} className="set-account">
                  <dt>
                    {CONNECTION_KIND_LABELS[connection.kind]}
                    <span className="set-hint">{connection.label}</span>
                  </dt>
                  <dd>{connection.external_label}</dd>
                </div>
              ))}
            </dl>
            <p className="set-hint">
              What this location is matched to is chosen on the{" "}
              <Link to={`${base}/connections`}>Connections</Link> page.
            </p>
          </section>
        )}
        <section className="card set-card" aria-labelledby="set-inactive-title">
          <h2 id="set-inactive-title" className="set-side-title">
            Inactive prompts and keywords
          </h2>
          <p className="set-hint">
            These keep their history but aren't checked anymore. Their results count again if you
            restore them.
            {inactive.some((query) => query.set_aside_by_plan) &&
              " A larger plan brings back the ones your plan set aside."}
          </p>
          {inactive.length === 0 ? (
            <p className="set-hint">None inactive.</p>
          ) : (
            <ul>
              {inactive.map((query) => (
                <li key={query.id} className="set-row">
                  <span>
                    “{query.text}”
                    {query.kind === "search_keyword" && (
                      <span className="muted"> · Google keyword</span>
                    )}
                    {query.set_aside_by_plan && (
                      <span className="muted"> · set aside by your plan</span>
                    )}
                  </span>
                  {!readOnly && (
                    <button
                      type="button"
                      className="link"
                      aria-label={`Restore "${query.text}"`}
                      onClick={() => setQueryActive.mutate({ id: query.id, active: true })}
                    >
                      Restore
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <ErrorNote error={setQueryActive.error} />
        </section>
        {!readOnly && (
          <section className="card set-card set-danger" aria-labelledby="set-delete-title">
            <h2 id="set-delete-title" className="set-side-title set-warn">
              Delete this location
            </h2>
            <p className="set-hint">{DELETE_LOCATION_SUB}</p>
            <button
              type="button"
              className="danger"
              disabled={removeLocation.isPending}
              onClick={() => setAsking(true)}
            >
              Delete location
            </button>
            <ErrorNote error={removeLocation.error} />
            <Asking
              ask={deleteLocationAsk(location.name)}
              open={asking}
              destructive
              onClose={() => setAsking(false)}
              onConfirm={() => removeLocation.mutate()}
            />
          </section>
        )}
      </div>
    </div>
  );
}
