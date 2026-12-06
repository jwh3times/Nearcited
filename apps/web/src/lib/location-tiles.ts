import type { WaitingActions } from "@nearcited/shared";
import { cadence } from "./format";

/** One of the Locations page's tiles: its figure, and the line beneath it. */
export interface Tile {
  value: string;
  sub: string;
}

/** What a tile shows until every count it adds up has loaded, so it never shows part of a total. */
const LOADING: Tile = { value: "—", sub: "" };

/**
 * A total across the locations, from each one's count, and at how many it is above zero. With one
 * location "at 1 location" says nothing, so it is left out.
 */
function totalTile(counts: readonly (number | undefined)[], none: string): Tile {
  if (counts.some((count) => count === undefined)) return LOADING;
  const known = counts as readonly number[];
  const total = known.reduce((sum, count) => sum + count, 0);
  if (total === 0) return { value: "0", sub: none };
  const at = known.filter((count) => count > 0).length;
  return {
    value: String(total),
    sub: known.length === 1 ? "" : `at ${at} ${at === 1 ? "location" : "locations"}`,
  };
}

/** The actions waiting for a yes across the listed locations, as the switcher counts them. */
export function waitingTile(
  locationIds: readonly string[],
  waiting: WaitingActions | undefined,
): Tile {
  if (!waiting) return LOADING;
  return totalTile(
    locationIds.map((id) => waiting[id] ?? 0),
    "Nothing waiting",
  );
}

/** The current alerts across the locations, from each one's count; undefined while it loads. */
export function alertsTile(alerts: readonly (number | undefined)[]): Tile {
  return totalTile(alerts, "No alerts");
}

const DAY = 86_400_000;

/** The calendar day an instant falls on in a time zone, as a count of days, to subtract. */
function dayNumber(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((each) => each.type === type)?.value);
  return Date.UTC(part("year"), part("month") - 1, part("day")) / DAY;
}

/**
 * Where the page is read: the time zone whose calendar names a run's day, and the locale its
 * weekday and date are written in. No locale means the viewer's own, as `formatDate` uses.
 */
export interface Viewer {
  timeZone: string;
  locale?: string;
}

/** "Today", "Tomorrow", a weekday within six days, or a date: the run's day where the viewer is. */
function dayOf(run: Date, now: Date, { timeZone, locale }: Viewer): string {
  const ahead = dayNumber(run, timeZone) - dayNumber(now, timeZone);
  if (ahead <= 0) return "Today";
  if (ahead === 1) return "Tomorrow";
  const shown: Intl.DateTimeFormatOptions =
    ahead <= 6 ? { weekday: "short" } : { month: "short", day: "numeric" };
  return new Intl.DateTimeFormat(locale, { timeZone, ...shown }).format(run);
}

/**
 * When the next scan runs: the earliest run any location is due at, named by its day where the
 * viewer is, and how many of all the locations, paused ones included, that run takes.
 */
export function nextScanTile(
  locations: readonly { next_scan_at: string | null }[],
  scanEveryDays: number,
  now: Date,
  viewer: Viewer,
): Tile {
  const runs = locations
    .map(({ next_scan_at }) => (next_scan_at === null ? null : Date.parse(next_scan_at)))
    .filter((run): run is number => run !== null);
  if (runs.length === 0) return { value: "—", sub: "Nothing scheduled" };
  const first = Math.min(...runs);
  const taken = runs.filter((run) => run === first).length;
  const which =
    taken === locations.length ? "every location" : `${taken} of ${locations.length} locations`;
  return {
    value: dayOf(new Date(first), now, viewer),
    sub: `${which}, ${cadence(scanEveryDays)}`,
  };
}
