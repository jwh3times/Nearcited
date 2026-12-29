import {
  type Alert,
  FETCHES_SHOWN_DAYS,
  isGoogle,
  type LocationFetches,
  type LocationVisits,
  type ScanWindow,
  SURFACE_LABELS,
  SURFACES,
  type TrackedQuery,
  VISITS_SHOWN_DAYS,
} from "@nearcited/shared";
import { FETCH_WORDS, fetchesInView } from "./fetches";
import { LINE_WORDS, type visitsOffer, visitsShown, visitsWorthShowing } from "./visits";

/**
 * What the Overview of a location with no prompt or keyword active says above its figures: that
 * scanning has stopped, since when the figures stand, and whether a retired prompt or keyword can be restored
 * from Settings (one the plan set aside comes back with a larger plan instead). Null while
 * something is active (issue #456).
 */
export function notScannedNotice(
  queries: readonly Pick<TrackedQuery, "is_active" | "set_aside_by_plan">[],
  lastScannedAt: string | null,
  date: (iso: string) => string,
): { text: string; restore: boolean } | null {
  if (queries.some((query) => query.is_active)) return null;
  const since = lastScannedAt ? `, on ${date(lastScannedAt)}` : "";
  return {
    text: `Scanning has stopped: no prompt or keyword is active. The figures below are from the last scan${since}, and stay as they are until a prompt or keyword is added or restored.`,
    restore: queries.some((query) => !query.set_aside_by_plan),
  };
}

/**
 * What kind of change an alert is, over its title, with the mark beside it and whether the change
 * is for the worse. The marks are decoration: the title says the same in words.
 */
export const ALERT_KINDS: Record<
  Alert["kind"],
  { label: string; mark: string; tone: "bad" | "neutral" }
> = {
  drop: { label: "Dropped", mark: "▼", tone: "bad" },
  competitor: { label: "First sighting", mark: "★", tone: "neutral" },
  site: { label: "First sighting", mark: "★", tone: "neutral" },
  phone: { label: "Phone number", mark: "☎", tone: "bad" },
};

export const WAITING_WORDS = {
  title: "Waiting for your yes",
  open: "Open Actions",
  none: "Nothing is waiting.",
  note: "Nothing here is done until someone in your organization approves it.",
} as const;

/**
 * The From your website card's words. Each figure keeps the qualifier and the source the Website
 * tab gives it: visits are at least that many and come from the line, fetches are Cloudflare's
 * estimate. The visits are the line's only, never added to Google Analytics' sessions.
 */
export const WEBSITE_WORDS = {
  title: "From your website",
  atLeast: "At least",
  visits: `visits from assistants in the last ${VISITS_SHOWN_DAYS} days, counted by the line on your site`,
  about: "About",
  fetches: `fetches by assistants in the last ${FETCHES_SHOWN_DAYS} days, as Cloudflare estimates them`,
  /** Sample counts were read from nowhere, so they name no source. */
  sampleFetches: `fetches by assistants in the last ${FETCHES_SHOWN_DAYS} days`,
  visitsKept: LINE_WORDS.notOnPlan,
  fetchesKept: FETCH_WORDS.noLongerCounted,
  sample: FETCH_WORDS.sample,
  checksTitle: "Website checks",
  checks: (passed: number, total: number) => `${passed} of ${total} passed`,
  open: "Open the Website tab",
} as const;

/**
 * The Overview's Waiting for your yes card: what waits, in each action's own summary. Null where
 * nothing was ever proposed, which is where the location has no Actions tab to lead to.
 */
export function waitingCard(
  actions: { waiting: { summary: string }[]; record: readonly unknown[] } | undefined,
): { waiting: string[] } | null {
  if (!actions || actions.waiting.length + actions.record.length === 0) return null;
  return { waiting: actions.waiting.map((action) => action.summary) };
}

/**
 * What the score is counted over, as the score card's chip says it: "Last 7 scans · ChatGPT,
 * Claude, Google". The surfaces are those the window checked, in the usual order, Google's once.
 */
export function windowChip(scanned: {
  scans: ScanWindow["scans"];
  cells: Pick<ScanWindow["cells"][number], "surface">[];
}): string {
  const checked = new Set(scanned.cells.map((cell) => cell.surface));
  const assistants = SURFACES.filter((surface) => checked.has(surface) && !isGoogle(surface)).map(
    (surface) => SURFACE_LABELS[surface],
  );
  const names = [...assistants, ...([...checked].some(isGoogle) ? ["Google"] : [])];
  const scans = scanned.scans <= 1 ? "Latest scan" : `Last ${scanned.scans} scans`;
  return names.length > 0 ? `${scans} · ${names.join(", ")}` : scans;
}

/** What the Overview's From your website card shows, each figure only where the Website tab does. */
export interface WebsiteFigures {
  /** The visits the line on the site reported. Never Google Analytics' sessions. */
  visits: { count: number; kept: boolean } | null;
  /** The assistants' fetchers' reads of the site. Search engines' crawlers are not counted. */
  fetches: { count: number; kept: boolean; sample: boolean } | null;
  checks: { passed: number; total: number } | null;
}

/**
 * The figures of the Overview's From your website card, from the same counts the Website tab
 * reads and under the same plan rules: a figure is here where that tab shows it, and the card is
 * null where it would have none.
 */
export function websiteFigures({
  offer,
  visits,
  fetches,
  site,
}: {
  /** Where the plan stands with counting visits. Undefined until the organization has loaded. */
  offer: ReturnType<typeof visitsOffer> | undefined;
  visits: Pick<LocationVisits, "days"> | undefined;
  fetches: LocationFetches | undefined;
  site: { checks: { passed: boolean }[] } | null;
}): WebsiteFigures | null {
  const visitsCount = visits ? visitsShown(visits).total : null;
  const shown = fetches ? fetchesInView(fetches) : null;
  const kept = offer === "on_another_plan";
  const counting = offer === "included" || kept;
  const figures: WebsiteFigures = {
    visits:
      counting && visitsCount !== null && visitsWorthShowing(kept, visitsCount)
        ? { count: visitsCount, kept }
        : null,
    fetches:
      fetches && shown?.countsShown
        ? {
            count: shown.shown.assistant.total,
            kept: fetches.source.state === "not_on_plan",
            sample: fetches.source.state === "sample",
          }
        : null,
    checks:
      site && site.checks.length > 0
        ? {
            passed: site.checks.filter((check) => check.passed).length,
            total: site.checks.length,
          }
        : null,
  };
  return figures.visits || figures.fetches || figures.checks ? figures : null;
}
