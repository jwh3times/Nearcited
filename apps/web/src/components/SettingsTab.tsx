import type { LocationDetail, Organization } from "@nearcited/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router";
import { api } from "../lib/api";
import { reviewRequestsKey } from "../lib/review-requests";
import { ErrorNote } from "./ErrorNote";
import { LocationEditor } from "./LocationEditor";
import { ReviewRequests } from "./ReviewRequests";

interface SettingsTabProps {
  detail: LocationDetail;
  organization: Organization | undefined;
  /** Where the account's pages are, for the links that lead back into it. */
  base: string;
  /** True while the operator is reading a customer's account, where nothing is changed. */
  readOnly: boolean;
  onChanged: () => unknown;
}

/** A location's Settings tab: its details, review requests, retired prompts, and deleting it. */
export function SettingsTab({ detail, organization, base, readOnly, onChanged }: SettingsTabProps) {
  const { location, queries, connections } = detail;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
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
  const retired = queries.filter((query) => !query.is_active);

  return (
    <div className="settings">
      <div className="settings-column">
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
        <ReviewRequests
          location={location}
          allowances={organization?.allowances}
          readOnly={readOnly}
        />
      </div>
      <div className="settings-side">
        {connections.length > 0 && (
          <div className="card side-card">
            <h3 className="side-title">Connected accounts</h3>
            <ul className="facts">
              {connections.map((connection) => (
                <li key={connection.connection_id}>
                  <span>{connection.label}</span>
                  <span>{connection.external_label}</span>
                </li>
              ))}
            </ul>
            <p>
              What this location is matched to is chosen on the{" "}
              <Link to={`${base}/connections`}>Connections</Link> page.
            </p>
          </div>
        )}
        <div className="card side-card">
          <h3 className="side-title">Retired prompts</h3>
          <p>
            Retired prompts keep their history but aren't asked anymore. Their results count again
            if you restore them.
          </p>
          {retired.length === 0 ? (
            <p>None retired.</p>
          ) : (
            <ul>
              {retired.map((query) => (
                <li key={query.id}>
                  <span>
                    {query.text}
                    {query.set_aside_by_plan && (
                      <span className="small muted"> · set aside by your plan</span>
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
        </div>
        {!readOnly && (
          <div className="card side-card danger">
            <h3 className="side-title bad">Delete this location</h3>
            <p>Removes the location, its prompts and keywords, and every scan.</p>
            <button
              type="button"
              className="danger"
              disabled={removeLocation.isPending}
              onClick={() => {
                if (window.confirm(`Delete ${location.name} and all of its scans?`)) {
                  removeLocation.mutate();
                }
              }}
            >
              Delete location
            </button>
            <ErrorNote error={removeLocation.error} />
          </div>
        )}
      </div>
    </div>
  );
}
