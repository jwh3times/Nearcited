import {
  hostOf,
  isGoogle,
  type LocationDetail,
  type Organization,
  type ScanWithResults,
  SURFACE_LABELS,
  surfaceWithTier,
  tierOf,
} from "@nearcited/shared";
import { useMutation } from "@tanstack/react-query";
import type { KeyboardEvent, Ref } from "react";
import { Link } from "react-router";
import { api } from "../lib/api";
import { formatDate, listOf } from "../lib/format";
import { inFlight, scanningLine, scheduleLine } from "../lib/location";
import { placeOf } from "../lib/locations";
import { TAB_LABELS, type Tab } from "../lib/tabs";
import { ErrorNote } from "./ErrorNote";
import { PausedByPlan } from "./PausedByPlan";

interface LocationHeaderProps {
  detail: LocationDetail;
  organization: Organization | undefined;
  /** The Locations page, which the breadcrumb leads back to. */
  home: string;
  /** True while the operator is reading a customer's account, where nothing is changed. */
  readOnly: boolean;
  /** Called once a scan is asked for, so the page polls until it ends. */
  onScanStarted: () => unknown;
}

/**
 * The head of every tab of a location: where it is, when it was last scanned and on what, the
 * Run scan button, and whether a scan is running, has failed, or is paused by the plan.
 */
export function LocationHeader({
  detail,
  organization,
  home,
  readOnly,
  onScanStarted,
}: LocationHeaderProps) {
  const { location, queries, latest_scan: scan, surfaces } = detail;
  const startScan = useMutation({
    mutationFn: () => api.startScan(location.id),
    onSuccess: onScanStarted,
  });
  const scanning = inFlight(scan) || startScan.isPending;
  // Each says when it is asked on a stronger model the organization pays for.
  const assistants = surfaces
    .filter((surface) => !isGoogle(surface))
    .map((surface) =>
      organization
        ? surfaceWithTier(surface, tierOf(organization, surface))
        : SURFACE_LABELS[surface],
    );
  // Google's surfaces are named once, as Google.
  const scannedOn = listOf([...assistants, ...(surfaces.some(isGoogle) ? ["Google"] : [])]);
  const hasActive = queries.some((query) => query.is_active);
  const schedule = scheduleLine({
    scanEveryDays: organization?.scan_every_days,
    pausedByPlan: location.paused_by_plan,
    scannedOn,
    surfaces,
    queries,
  });

  return (
    <div className="loc-head">
      <nav aria-label="Breadcrumb" className="loc-crumbs">
        <Link to={home}>Locations</Link> <span aria-hidden="true">/</span>{" "}
        <span aria-current="page">{location.name}</span>
      </nav>
      <div className="loc-title">
        <div>
          <h1>{location.name}</h1>
          <p className="loc-meta">
            <span>{placeOf(location)}</span>
            {location.website && (
              <a href={location.website} rel="noreferrer">
                {hostOf(location.website) ?? location.website} <span aria-hidden="true">↗</span>
              </a>
            )}
            <LastScan scan={scan} />
            {schedule && <span>{schedule}</span>}
          </p>
        </div>
        {!readOnly && !location.paused_by_plan && (
          <button
            type="button"
            className="fill-narrow"
            onClick={() => startScan.mutate()}
            disabled={scanning || !hasActive}
          >
            {scanning ? "Scanning…" : "Run scan"}
          </button>
        )}
      </div>
      {location.paused_by_plan && organization && (
        <PausedByPlan location={location} organization={organization} readOnly={readOnly} />
      )}
      {scanning && (
        <p className="loc-state scanning" role="status">
          <span className="spinner" aria-hidden="true" />
          <span>
            {[
              scanningLine({ assistants, surfaces, queries }),
              "This page updates when the scan finishes.",
            ]
              .filter(Boolean)
              .join(" ")}
          </span>
        </p>
      )}
      {!scanning && scan?.status === "failed" && (
        <p className="loc-state failed" role="alert">
          The last scan failed: {scan.error ?? "no reason was recorded."}
        </p>
      )}
      <ErrorNote error={startScan.error} />
    </div>
  );
}

/** When the location was last scanned, for the line under its name. */
function LastScan({ scan }: { scan: ScanWithResults | null }) {
  if (!scan) return <span>No scans yet</span>;
  if (scan.status !== "succeeded") return null;
  return <span>Scanned {formatDate(scan.finished_at ?? scan.created_at)}</span>;
}

/** How each tab's count is drawn: the actions waiting stand out, failed checks are a fault. */
const BADGE_TONE: Partial<Record<Tab, string>> = { actions: "waiting", website: "bad" };

interface LocationTabsProps {
  tabs: readonly Tab[];
  tab: Tab;
  /** The count beside each tab's name, where it has one. */
  badges: Partial<Record<Tab, number>>;
  /** The tablist's name: the location's. */
  label: string;
  onOpen: (tab: Tab) => void;
  onKeyDown: (event: KeyboardEvent) => void;
  ref?: Ref<HTMLDivElement>;
}

/** A location's tab bar, which stays at the top of the page as it scrolls. */
export function LocationTabs({
  tabs,
  tab,
  badges,
  label,
  onOpen,
  onKeyDown,
  ref,
}: LocationTabsProps) {
  return (
    <div className="loc-tabbar" ref={ref}>
      <div className="loc-tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
        {tabs.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`tab-${name}`}
            className="loc-tab"
            aria-selected={tab === name}
            aria-controls="tabpanel"
            tabIndex={tab === name ? 0 : -1}
            onClick={() => onOpen(name)}
          >
            {TAB_LABELS[name]}
            {badges[name] !== undefined && (
              <span className={`tab-badge ${BADGE_TONE[name] ?? ""}`.trim()}>{badges[name]}</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
