import {
  CloudflareTokenSchema,
  CONNECTION_KIND_LABELS,
  type Connection,
  type ConnectionInput,
  type ConnectionKind,
  type Location,
  type Organization,
} from "@nearcited/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { ErrorNote } from "../components/ErrorNote";
import { Field } from "../components/Field";
import { api } from "../lib/api";
import { formatDay } from "../lib/billing";
import {
  CONNECTION_MARKS,
  choicesFor,
  connectionChip,
  connectionNote,
  connectionsQuery,
  removedBy,
  splitConnections,
} from "../lib/connections";
import { CLOUDFLARE_TOKENS_URL, CLOUDFLARE_WORDS } from "../lib/fetches";
import { GOOGLE_WORDS, noteGoogleStarted } from "../lib/google";
import { useViewing } from "../lib/viewing";

/** The kinds connected with one press, with nothing to give. */
type OnePress = Exclude<
  ConnectionKind,
  "wordpress" | "cloudflare" | "google_analytics" | "review_requests"
>;

/**
 * The accounts an organization has connected: what is connected, who connected it, and for its
 * owner or an admin, connecting another and removing one. A sign-in is never shown: the API does
 * not have one to send.
 */
export function Connections({ organization }: { organization: Organization }) {
  const queryClient = useQueryClient();
  const found = useQuery(connectionsQuery(organization.id));
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["connections", organization.id] });
  const connect = useMutation({
    mutationFn: (input: ConnectionInput) => api.connect(organization.id, input),
    onSuccess: refresh,
  });

  // The app bar reads the same list, so this costs nothing more.
  const locations = useQuery({
    queryKey: ["locations", organization.id],
    queryFn: () => api.listLocations(organization.id),
  });

  const { current, removed } = splitConnections(found.data?.connections ?? []);
  // The operator reading through changes nothing, so nothing is offered, not even greyed out.
  const { readOnly } = useViewing();
  const canManage = !readOnly && (found.data?.can_manage ?? false);
  // A WordPress site is connected by approving on the site, from its location's Website tab. A
  // Cloudflare account is connected with a token, through its own form, and a Google Analytics
  // account by signing in on Google's screen. Review requests are turned on from a location's
  // Settings tab.
  const here = readOnly
    ? []
    : (found.data?.available.filter(
        (kind): kind is OnePress =>
          kind !== "wordpress" &&
          kind !== "cloudflare" &&
          kind !== "google_analytics" &&
          kind !== "review_requests",
      ) ?? []);
  const fromLocation = found.data?.available.includes("wordpress") ?? false;
  const withToken = found.data?.available.includes("cloudflare") ?? false;
  const withGoogle = found.data?.available.includes("google_analytics") ?? false;

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <p className="small muted">{organization.name}</p>
          <h1>Connections</h1>
          <p className="set-sub">
            An account is signed in to once, and Nearcited works from it after that. The sign-in is
            kept sealed: nobody can read it back, here or anywhere else.
          </p>
        </div>
      </div>

      <div className="set">
        <section className="set-main" aria-labelledby="conn-connected-title">
          <h2 id="conn-connected-title" className="set-title">
            Connected accounts
          </h2>
          {found.isPending && <p className="status">Loading</p>}
          <ErrorNote error={found.error} />
          {found.data && current.length === 0 && <p className="muted">Nothing is connected.</p>}
          {current.map((connection) => (
            <ConnectedAccount
              key={connection.id}
              connection={connection}
              locations={locations.data ?? []}
              canManage={canManage}
              onChanged={refresh}
            />
          ))}
        </section>

        <div className="set-side">
          {here.map((kind) => (
            <div key={kind} className="set-actions">
              <button
                type="button"
                disabled={!canManage || connect.isPending}
                onClick={() => connect.mutate({ kind })}
              >
                {connect.isPending
                  ? "Connecting"
                  : `Connect a ${CONNECTION_KIND_LABELS[kind].toLowerCase()}`}
              </button>
            </div>
          ))}
          {withToken && canManage && (
            <CloudflareConnect
              connecting={connect.isPending}
              onConnect={(token) => connect.mutate({ kind: "cloudflare", token })}
            />
          )}
          {withGoogle && canManage && <GoogleConnect organizationId={organization.id} />}
          <ErrorNote error={connect.error} />
          {fromLocation && (
            <p className="set-hint">
              A WordPress site is connected from the Website tab of the location it belongs to.
            </p>
          )}
          {found.data && found.data.available.length === 0 && (
            <p className="set-hint">Nothing can be connected here yet.</p>
          )}
          {found.data && found.data.available.length > 0 && !canManage && !readOnly && (
            <p className="set-hint">
              Only the organization's owner or an admin can connect an account or remove one.
            </p>
          )}

          {removed.length > 0 && (
            <section className="card set-card" aria-labelledby="conn-removed-title">
              <h2 id="conn-removed-title" className="set-side-title">
                Removed
              </h2>
              <ul className="conn-removed">
                {removed.map((connection) => (
                  <li key={connection.id}>
                    {connection.label}: connected by{" "}
                    {connection.connected_by_email ?? "someone who has left"} on{" "}
                    {formatDay(connection.connected_at)}, removed {removedBy(connection)}
                    {connection.removed_at ? ` on ${formatDay(connection.removed_at)}` : ""}.
                  </li>
                ))}
              </ul>
              <p className="set-hint">
                A removed account's sign-in is deleted, with everything that was read from it.
              </p>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}

/** One connected account, with the way to remove it for whoever may. Removing asks twice. */
function ConnectedAccount({
  connection,
  locations,
  canManage,
  onChanged,
}: {
  connection: Connection;
  locations: Location[];
  canManage: boolean;
  onChanged: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const remove = useMutation({
    mutationFn: () => api.removeConnection(connection.id),
    onSuccess: onChanged,
  });
  const removing = connection.status === "removing";
  const note = connectionNote(connection, formatDay);
  // An answer subdomain has no sign-in and no choices: it is its location's from the start.
  const hosted = connection.kind === "hosted_pages";
  // A Cloudflare zone is matched by the worker, to the location whose website it holds, and a
  // Google Analytics property to the one whose website it measures.
  const zones = connection.kind === "cloudflare";
  const properties = connection.kind === "google_analytics";
  // What it is waiting for before its first read, or that it is being removed, is said here.
  const chip = connectionChip(connection);

  return (
    <article
      className={`card set-card${chip.tone === "danger" ? " set-danger" : ""}`}
      aria-label={connection.label}
    >
      <div className="set-head">
        <div className="conn-kind">
          <span className="conn-mark" aria-hidden="true">
            {CONNECTION_MARKS[connection.kind]}
          </span>
          <h3 className="set-side-title">{CONNECTION_KIND_LABELS[connection.kind]}</h3>
        </div>
        <span className={chip.tone === "quiet" ? "tag" : `tag ${chip.tone}`}>{chip.label}</span>
      </div>
      {note && (
        <p className={chip.tone === "danger" ? "conn-note danger" : "conn-note"} role="alert">
          {note}
        </p>
      )}
      <dl className="conn-facts">
        <dt>Account</dt>
        <dd>{connection.label}</dd>
        <dt>Connected by</dt>
        <dd>
          {connection.connected_by_email ?? "Someone who has left"} on{" "}
          {formatDay(connection.connected_at)}
        </dd>
        {connection.status === "working" && connection.last_synced_at && (
          <>
            <dt>{hosted ? "Last checked" : "Last read"}</dt>
            <dd>{formatDay(connection.last_synced_at)}</dd>
          </>
        )}
        {hosted && connection.matches[0] && (
          <>
            <dt>For</dt>
            <dd>
              {locations.find((location) => location.id === connection.matches[0]?.location_id)
                ?.name ?? "A location"}
            </dd>
          </>
        )}
      </dl>
      {connection.status === "working" && connection.last_synced_at && zones && (
        <WorkerMatches
          connection={connection}
          locations={locations}
          title="Zones, and the location each is counted for"
          unmatched="No location's website is on it"
        />
      )}
      {connection.status === "working" && connection.last_synced_at && properties && (
        <WorkerMatches
          connection={connection}
          locations={locations}
          title={GOOGLE_WORDS.matchedTitle}
          unmatched={GOOGLE_WORDS.noLocation}
        />
      )}
      {connection.status === "working" &&
        connection.last_synced_at &&
        !hosted &&
        !zones &&
        !properties && (
          <Matches
            connection={connection}
            locations={locations}
            canManage={canManage}
            onChanged={onChanged}
          />
        )}
      {canManage && !removing && !asking && (
        <div className="set-actions">
          <button type="button" className="secondary" onClick={() => setAsking(true)}>
            Remove
          </button>
        </div>
      )}
      {canManage && !removing && asking && (
        <div className="set-inner">
          <p role="alert">
            {hosted
              ? `Removing ${connection.label} stops Nearcited serving pages there at once, and the pages published there go with it. You will then be told to delete its record. It cannot be undone: setting it up again means a new record.`
              : zones
                ? CLOUDFLARE_WORDS.remove(connection.label)
                : properties
                  ? GOOGLE_WORDS.remove(connection.label)
                  : `Removing ${connection.label} stops Nearcited working from it, takes back the access it was given, and deletes the sign-in and everything read from it. It cannot be undone: connecting again means signing in again.`}
          </p>
          <div className="set-actions">
            <button
              type="button"
              className="danger"
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              {remove.isPending ? "Removing" : `Remove ${connection.label}`}
            </button>
            <button type="button" className="secondary" onClick={() => setAsking(false)}>
              Keep it
            </button>
          </div>
        </div>
      )}
      <ErrorNote error={remove.error} />
    </article>
  );
}

/**
 * Which of the things an account reaches is each location's. An owner or admin chooses; everyone
 * else reads. What is another location's already is not offered twice.
 */
function Matches({
  connection,
  locations,
  canManage,
  onChanged,
}: {
  connection: Connection;
  locations: Location[];
  canManage: boolean;
  onChanged: () => void;
}) {
  const choose = useMutation({
    mutationFn: ({ locationId, externalId }: { locationId: string; externalId: string }) =>
      externalId === ""
        ? api.unmatchConnectionLocation(connection.id, locationId)
        : api.matchConnectionLocation(connection.id, locationId, externalId),
    onSuccess: onChanged,
  });
  if (locations.length === 0) {
    return <p className="small muted">Add a location to say which of these is its own.</p>;
  }

  return (
    <div className="conn-part">
      <h4 className="conn-label">Which is each location's</h4>
      <ul className="conn-choices">
        {locations.map((location) => {
          const match = connection.matches.find((kept) => kept.location_id === location.id);
          return (
            <li key={location.id}>
              <span className="conn-place">{location.name}</span>
              {canManage ? (
                <select
                  aria-label={`${connection.label} for ${location.name}`}
                  value={match?.external_id ?? ""}
                  disabled={choose.isPending}
                  onChange={(event) =>
                    choose.mutate({ locationId: location.id, externalId: event.target.value })
                  }
                >
                  <option value="">Not matched</option>
                  {choicesFor(connection, location.id).map((choice) => (
                    <option key={choice.id} value={choice.id}>
                      {choice.label}
                    </option>
                  ))}
                </select>
              ) : (
                <span>
                  {match
                    ? (choicesFor(connection, location.id).find(
                        (choice) => choice.id === match.external_id,
                      )?.label ?? match.external_label)
                    : "Not matched"}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <ErrorNote error={choose.error} />
    </div>
  );
}

/**
 * The form for a Cloudflare token: where to make it, with exactly which permissions, and the field
 * to paste it into. The worker's first read, moments after, is what checks it.
 */
function CloudflareConnect({
  connecting,
  onConnect,
}: {
  connecting: boolean;
  onConnect: (token: string) => void;
}) {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | undefined>();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = CloudflareTokenSchema.safeParse(token);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    setError(undefined);
    onConnect(parsed.data);
    setToken("");
  };

  return (
    <form className="card set-card" onSubmit={submit} aria-labelledby="cloudflare-title">
      <h2 id="cloudflare-title" className="set-side-title">
        {CLOUDFLARE_WORDS.title}
      </h2>
      <p className="set-sub">{CLOUDFLARE_WORDS.about}</p>
      <ol className="conn-steps">
        {CLOUDFLARE_WORDS.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p className="conn-open">
        <a href={CLOUDFLARE_TOKENS_URL} target="_blank" rel="noreferrer">
          {CLOUDFLARE_WORDS.open}
        </a>
      </p>
      <Field
        label={CLOUDFLARE_WORDS.field}
        error={error}
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={token}
        onChange={(event) => setToken(event.target.value)}
      />
      <p className="set-hint">{CLOUDFLARE_WORDS.matched}</p>
      <div className="set-actions">
        <button type="submit" disabled={connecting || token.trim() === ""}>
          {connecting ? "Connecting" : CLOUDFLARE_WORDS.button}
        </button>
      </div>
    </form>
  );
}

/**
 * Sends an owner or admin to Google's screen to agree. The start is noted in this tab first, so
 * that coming back is believed only here.
 */
function GoogleConnect({ organizationId }: { organizationId: string }) {
  const [refused, setRefused] = useState(false);
  const start = useMutation({
    mutationFn: () => api.startGoogleAnalytics(organizationId),
    onSuccess: ({ url }) => {
      if (noteGoogleStarted(organizationId, url)) window.location.assign(url);
      else setRefused(true);
    },
  });

  return (
    <section className="card set-card" aria-labelledby="google-title">
      <h2 id="google-title" className="set-side-title">
        {GOOGLE_WORDS.title}
      </h2>
      <p className="set-sub">{GOOGLE_WORDS.about}</p>
      <p className="set-hint">{GOOGLE_WORDS.matched}</p>
      <div className="set-actions">
        <button type="button" disabled={start.isPending} onClick={() => start.mutate()}>
          {start.isPending ? GOOGLE_WORDS.starting : GOOGLE_WORDS.button}
        </button>
      </div>
      {refused && (
        <p className="error" role="alert">
          {GOOGLE_WORDS.noStorage}
        </p>
      )}
      <ErrorNote error={start.error} />
    </section>
  );
}

/**
 * Which location each thing an account reaches is counted for, where the worker matches them: a
 * Cloudflare token's zones and a Google Analytics sign-in's properties.
 */
function WorkerMatches({
  connection,
  locations,
  title,
  unmatched,
}: {
  connection: Connection;
  locations: Location[];
  title: string;
  unmatched: string;
}) {
  return (
    <div className="conn-part">
      <h4 className="conn-label">{title}</h4>
      <ul className="conn-matched">
        {connection.choices.map((choice) => {
          const match = connection.matches.find((kept) => kept.external_id === choice.id);
          return (
            <li key={choice.id}>
              {choice.label}:{" "}
              {match
                ? (locations.find((location) => location.id === match.location_id)?.name ??
                  "A location")
                : unmatched}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
