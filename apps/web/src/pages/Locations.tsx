import {
  type Location,
  type LocationDetail,
  type LocationFormValues,
  LocationInputSchema,
  type Organization,
  SURFACE_LABELS,
  type Surface,
} from "@nearcited/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ErrorNote } from "../components/ErrorNote";
import { Field } from "../components/Field";
import { Labelled } from "../components/Labelled";
import { RateCell } from "../components/RateCell";
import { waitingActionsQuery } from "../lib/actions";
import { api } from "../lib/api";
import { useFormErrors } from "../lib/form";
import { formatDate } from "../lib/format";
import { listStatus } from "../lib/location";
import { alertsTile, nextScanTile, type Tile, waitingTile } from "../lib/location-tiles";
import { placeOf, useDetails, useTrends } from "../lib/locations";
import { CHANGE_OVER_SCANS, scoreChange, signed, sparkline, surfaceRates } from "../lib/summary";
import type { TrendPoint } from "../lib/trend";
import { useViewing } from "../lib/viewing";

const EMPTY: LocationFormValues = { name: "", city: "", region: "", website: "" };
/** The columns shown before any location says which assistants its scans check. */
const USUAL_SURFACES: Surface[] = ["chatgpt", "claude"];

/** Every location in the organization, as one table: how visible, which way it is moving, what next. */
export function Locations({
  organization,
  notices,
}: {
  organization: Organization;
  /** What is waiting for the signed-in person themselves, shown above the list. */
  notices?: ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const { base, readOnly } = useViewing();
  const adding = params.has("add") && !readOnly;
  const locations = useQuery({
    queryKey: ["locations", organization.id],
    queryFn: () => api.listLocations(organization.id),
  });
  const list = locations.data ?? [];
  const trends = useTrends(list);
  const details = useDetails(list);
  // The same counts as the location switcher's.
  const waiting = useQuery(waitingActionsQuery(organization.id));

  const checked = [...details.values()].find((detail) => detail?.surfaces.length)?.surfaces;
  const surfaces = checked ?? USUAL_SURFACES;
  const columns = `minmax(10.5rem,1.7fr) 8rem 3.25rem ${surfaces.map(() => "4.75rem").join(" ")} minmax(7.5rem,1.1fr) minmax(0,1.5fr)`;

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <p className="small muted">
            {organization.name}
            {locations.data &&
              ` · ${list.length} of ${organization.max_locations} ${organization.max_locations === 1 ? "location" : "locations"}`}
          </p>
          <h1>Locations</h1>
        </div>
        {!adding && !readOnly && (
          <button type="button" className="fill-narrow" onClick={() => setParams({ add: "1" })}>
            Add location
          </button>
        )}
      </div>

      {notices}

      {adding && (
        <AddLocation organization={organization} used={list.length} onClose={() => setParams({})} />
      )}

      {locations.isPending && <p className="status">Loading locations</p>}
      <ErrorNote error={locations.error} />

      {locations.data && list.length === 0 && !adding && (
        <p className="lede">
          {readOnly
            ? "This organization has no locations yet."
            : "No locations yet. Add the first storefront or service area you want to track."}
        </p>
      )}

      {list.length > 0 && (
        <>
          <section aria-label="Across every location">
            <dl className="locs-tiles">
              <LocationsTile
                label="Waiting for your yes"
                tile={waitingTile(
                  list.map(({ id }) => id),
                  waiting.data,
                )}
              />
              <LocationsTile
                label="Alerts"
                tile={alertsTile(list.map(({ id }) => details.get(id)?.alerts.length))}
              />
              <LocationsTile
                label="Next scan"
                tile={nextScanTile(list, organization.scan_every_days, new Date(), {
                  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                })}
              />
            </dl>
          </section>

          <section aria-label="Every location" className="card locs-card">
            <div className="gtable-scroll">
              <div
                className="gtable stacks"
                style={{ "--cols": columns, "--min": `${43 + surfaces.length * 6}rem` } as never}
              >
                <div className="gtable-head">
                  <span>Location</span>
                  <span>Visibility</span>
                  <span>Change</span>
                  {surfaces.map((surface) => (
                    <span key={surface} className="center">
                      {SURFACE_LABELS[surface]}
                    </span>
                  ))}
                  <span>Named most instead</span>
                  <span>Next step</span>
                </div>
                {list.map((location) => (
                  <Row
                    key={location.id}
                    to={`${base}/locations/${location.id}`}
                    location={location}
                    trend={trends.get(location.id) ?? []}
                    detail={details.get(location.id)}
                    surfaces={surfaces}
                  />
                ))}
              </div>
            </div>
            <p className="footnote">
              Visibility is a 0 to 100 score counted over each location's last {CHANGE_OVER_SCANS}{" "}
              scans: 100 means named first in every answer. The assistant columns show the share of
              answers that named the location, shaded darker as it rises. Change compares with{" "}
              {CHANGE_OVER_SCANS} scans ago, or with the first scan when there are fewer.
            </p>
          </section>
        </>
      )}
    </main>
  );
}

/** One tile across every location: what it counts, its figure and the line beneath. */
function LocationsTile({ label, tile }: { label: string; tile: Tile }) {
  return (
    <div className="locs-tile">
      <dt>{label}</dt>
      <dd className="locs-big">{tile.value}</dd>
      {tile.sub && <dd className="muted">{tile.sub}</dd>}
    </div>
  );
}

interface RowProps {
  /** Where the row leads. */
  to: string;
  location: Location;
  trend: TrendPoint[];
  detail: LocationDetail | undefined;
  surfaces: readonly Surface[];
}

function Row({ to, location, trend, detail, surfaces }: RowProps) {
  const score = trend[trend.length - 1]?.score;
  const change = scoreChange(trend);
  // Which way the score moved, for the change and the line beside the score to be drawn by.
  const direction = !change || change.by === 0 ? "" : change.by > 0 ? " up" : " down";
  const line = sparkline(
    trend.map((point) => point.score),
    72,
    24,
  );
  const scanned = score !== undefined;
  const rates = surfaceRates(detail?.window.cells ?? [], surfaces);
  const rival = detail?.action_plan.find((step) => step.id === "competitors")?.items[0];
  const steps = detail?.action_plan ?? [];
  const alerts = detail?.alerts.length ?? 0;
  const status = listStatus(location);

  return (
    <Link to={to} className="gtable-row">
      <span className="stack-tight">
        <span className="loc-name ellipsis">{location.name}</span>
        <span className="small muted ellipsis">
          {placeOf(location)} ·{" "}
          {alerts > 0 ? `${alerts} ${alerts === 1 ? "alert" : "alerts"} · ` : ""}
          {status ? `${status} · ` : ""}
          {location.last_scanned_at
            ? `scanned ${formatDate(location.last_scanned_at)}`
            : "not scanned yet"}
        </span>
      </span>

      <Labelled label="Visibility">
        <span className="locs-score">
          <span className="display">{score ?? "—"}</span>
          {line && (
            <svg className={`locs-spark${direction}`} viewBox="0 0 72 24" aria-hidden="true">
              <path d={line} />
            </svg>
          )}
        </span>
      </Labelled>

      <Labelled label="Change">
        <span
          className={`change${direction}`}
          title={change ? `Compared with ${change.scans} scans ago` : undefined}
        >
          {change ? (
            <>
              {change.by !== 0 && <span aria-hidden="true">{change.by > 0 ? "▲" : "▼"} </span>}
              {signed(change.by)}
            </>
          ) : (
            "—"
          )}
        </span>
      </Labelled>

      {rates.map(({ surface, rate }) => (
        <Labelled key={surface} label={SURFACE_LABELS[surface]}>
          <RateCell
            rate={scanned ? rate : null}
            title={`Share of ${SURFACE_LABELS[surface]} answers that named this location`}
          />
        </Labelled>
      ))}

      <Labelled label="Named most instead" wide>
        <span className="stack-tight">
          <span className="ellipsis">{rival?.label ?? "—"}</span>
          <span className="mono muted ellipsis">
            {rival ? rival.detail : scanned ? "Nobody else named" : "After the first scan"}
          </span>
        </span>
      </Labelled>

      <Labelled label="Next step" wide>
        <span className="locs-next">
          {location.paused_by_plan && (
            <span className="locs-step">
              <span className="tag muted">Paused</span>
              <span className="muted">Not scanned while paused</span>
            </span>
          )}
          <span className="locs-step">
            {!scanned ? (
              <span className="muted">Waiting for first scan</span>
            ) : steps[0] ? (
              <>
                <span className="tag mark">
                  {steps.length} {steps.length === 1 ? "step" : "steps"}
                </span>
                <span className="ellipsis">{steps[0].title}</span>
              </>
            ) : (
              <span className="muted">Nothing to do yet</span>
            )}
          </span>
        </span>
      </Labelled>
    </Link>
  );
}

interface AddLocationProps {
  organization: Organization;
  used: number;
  onClose: () => void;
}

function AddLocation({ organization, used, onClose }: AddLocationProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<LocationFormValues>(EMPTY);
  const create = useMutation({
    mutationFn: () => api.createLocation(organization.id, form),
    onSuccess: async (location) => {
      await queryClient.invalidateQueries({ queryKey: ["locations", organization.id] });
      // A new location has nothing to scan until it has prompts, so that is where it opens.
      navigate(`/locations/${location.id}?tab=prompts`);
    },
  });

  // The database enforces the limit. This only saves a round trip and says why.
  const atLimit = used >= organization.max_locations;

  const form$ = useFormErrors(LocationInputSchema, form);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (form$.check()) create.mutate();
  }
  const field = (name: keyof LocationFormValues) => ({
    value: (form[name] as string | undefined) ?? "",
    error: form$.error(name),
    onBlur: () => form$.touch(name),
    onChange: (event: { target: { value: string } }) =>
      setForm((current) => ({ ...current, [name]: event.target.value })),
  });

  return (
    <form
      onSubmit={submit}
      className="card locs-card"
      aria-labelledby="add-location-title"
      noValidate
    >
      <h2 id="add-location-title" className="locs-add-title">
        Add a location
      </h2>
      <div className="field-grid">
        <Field label="Business name" required maxLength={120} {...field("name")} />
        <Field label="City" required maxLength={80} {...field("city")} />
        <Field label="State or region" maxLength={80} {...field("region")} />
        <Field
          label="Website"
          inputMode="url"
          autoCapitalize="none"
          placeholder="joespizza.com"
          maxLength={200}
          {...field("website")}
        />
      </div>
      <div className="locs-add-row">
        <button type="submit" disabled={create.isPending || atLimit}>
          {create.isPending ? "Adding location" : "Add location"}
        </button>
        <button type="button" className="link" onClick={onClose}>
          Cancel
        </button>
        <span className="small muted">
          {used} of {organization.max_locations} locations used.
          {atLimit && " Remove one, or ask for a higher limit, to add another."}
        </span>
      </div>
      <ErrorNote error={create.error} />
    </form>
  );
}
