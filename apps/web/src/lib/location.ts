import {
  formatPhone,
  isGoogle,
  type Location,
  type LocationFormValues,
  needsPoint,
  normalizeTimeZone,
  type QueryKind,
  type ScanWithResults,
  type Surface,
  type TrackedQuery,
} from "@nearcited/shared";
import type { Ask } from "./dialog";
import { cadence, listOf } from "./format";

/**
 * A location as the edit form starts: every field a user may set, blank where none is on file.
 * The time zone is the exception: where none is stored, the form starts on `here`, the browser's,
 * so saving the form sets it.
 */
export function locationFormValues(
  location: Location,
  here: string | null = browserTimeZone(),
): Required<LocationFormValues> {
  return {
    name: location.name,
    website: location.website ?? "",
    // Stored with its country code; shown the way it is written in the location's country.
    phone: formatPhone(location.phone ?? "", location.country_code),
    address_line: location.address_line ?? "",
    city: location.city,
    region: location.region ?? "",
    postal_code: location.postal_code ?? "",
    country_code: location.country_code,
    google_place_id: location.google_place_id ?? "",
    primary_category: location.primary_category ?? "",
    what_we_do: location.what_we_do ?? "",
    time_zone: location.time_zone ?? here ?? "",
  };
}

/** The time zone this browser is in, as an IANA name, or null where it gives none it should. */
export function browserTimeZone(): string | null {
  try {
    return normalizeTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone ?? "");
  } catch {
    return null;
  }
}

/** Every time zone this browser knows, by IANA name, for a list to choose from. */
export function timeZoneNames(): string[] {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return [];
  }
}

/**
 * Where the location's Google results are checked from, in a sentence for its page. The point is
 * found by the worker before a scan's Google checks, so a changed address is checked from the
 * next scan, and it is fixed by fixing the address.
 */
export function googlePointLine(location: Location): string {
  const street = location.address_line?.trim();
  const city = location.city;
  const unplaced = !needsPoint(location) && location.latitude === null;
  if (!street && unplaced) {
    return `${city} couldn't be found on the map, so Google results aren't checked. Check the city.`;
  }
  if (!street) {
    return `Google results are checked from the middle of ${city}. Add the street address to check them from your door.`;
  }
  if (needsPoint(location)) {
    return `Google results will be checked from ${street}, ${city}, from the next scan.`;
  }
  if (location.point_source === "address") {
    return `Google results are checked from ${street}, ${city}.`;
  }
  if (location.point_source === "city") {
    return `${street} couldn't be found on the map, so Google results are checked from the middle of ${city}. Check the street address.`;
  }
  return `Neither ${street} nor ${city} could be found on the map, so Google results aren't checked. Check the address.`;
}

/**
 * What a running scan is asking, for the line in the location's header: its prompts of the
 * assistants, by the names given (each with its tier), and its keywords of Google where Google
 * is checked. A keyword is searched, not asked, so it is never counted as a prompt. Null when
 * the scan has nothing to ask or search: only keywords, where Google is not checked.
 */
export function scanningLine({
  assistants,
  surfaces,
  queries,
}: {
  assistants: readonly string[];
  surfaces: readonly Surface[];
  queries: readonly Pick<TrackedQuery, "kind" | "is_active">[];
}): string | null {
  const count = (kind: QueryKind) =>
    queries.filter((query) => query.is_active && query.kind === kind).length;
  const prompts = count("ai_prompt");
  const keywords = surfaces.some(isGoogle) ? count("search_keyword") : 0;
  const yourKeywords = `your ${keywords} ${keywords === 1 ? "keyword" : "keywords"}`;
  if (prompts === 0) return keywords > 0 ? `Searching Google for ${yourKeywords}.` : null;
  const asking = `Asking ${listOf(assistants) || "the assistants"} your ${prompts} ${prompts === 1 ? "prompt" : "prompts"}`;
  return keywords > 0 ? `${asking}, and searching Google for ${yourKeywords}.` : `${asking}.`;
}

/** What the header says of a location with no prompt or keyword active, which no run scans. */
export const NOTHING_TO_SCAN = "Not being scanned: no prompt or keyword is active";

/**
 * How often the location is scanned and on what, for the line under its name, or that it is not
 * scanned at all while no prompt or keyword is active (issue #456). Null while its plan pauses it,
 * which says so itself, before the organization has loaded, or where nothing is checked.
 */
export function scheduleLine({
  scanEveryDays,
  pausedByPlan,
  scannedOn,
  surfaces,
  queries,
}: {
  scanEveryDays: number | undefined;
  pausedByPlan: boolean;
  /** The surfaces in words, as the header names them. */
  scannedOn: string;
  surfaces: readonly Surface[];
  queries: readonly Pick<TrackedQuery, "is_active">[];
}): string | null {
  if (scanEveryDays === undefined || pausedByPlan || surfaces.length === 0) return null;
  if (!queries.some((query) => query.is_active)) return NOTHING_TO_SCAN;
  return `Scanned ${cadence(scanEveryDays)} on ${scannedOn}`;
}

/**
 * Why a location in the list is not being scanned, beside its last scan's date: its plan pauses
 * it, or no run would scan it for another reason, which for a location in view is that no prompt
 * or keyword is active (issue #456). Null for one a run will scan.
 */
export function listStatus(
  location: Pick<Location, "paused_by_plan" | "next_scan_at">,
): string | null {
  if (location.paused_by_plan) return "paused by your plan";
  return location.next_scan_at === null ? "nothing to scan" : null;
}

/** True while a scan is waiting for the worker or under way. */
export const inFlight = (scan: Pick<ScanWithResults, "status"> | null) =>
  scan?.status === "queued" || scan?.status === "running";

/**
 * The kind the form to add a prompt or keyword starts on: a Google keyword where Google is
 * checked and the location has prompts but no keyword yet, and otherwise a prompt, which is
 * where a new location starts.
 */
export function startingKind(
  surfaces: readonly Surface[],
  queries: readonly Pick<TrackedQuery, "kind" | "is_active">[],
): QueryKind {
  return wantsGoogleKeyword(surfaces, queries) && queries.some((query) => query.is_active)
    ? "search_keyword"
    : "ai_prompt";
}

/** True where Google is checked and the location tracks no Google keyword to check it with. */
export function wantsGoogleKeyword(
  surfaces: readonly Surface[],
  queries: readonly Pick<TrackedQuery, "kind" | "is_active">[],
): boolean {
  return (
    surfaces.some(isGoogle) &&
    !queries.some((query) => query.is_active && query.kind === "search_keyword")
  );
}

/**
 * What deleting a location removes, said on the Settings card and again as the first sentence of
 * the dialog that asks before it goes.
 */
export const DELETE_LOCATION_SUB =
  "This removes the location and everything recorded for it: its prompts and keywords, every scan, its alerts, tasks and drafts, its actions and their history, the pages Nearcited hosts for it, the visits and fetches counted for it, and its customer contacts.";

/** Asked before a location is deleted, with what goes, what stops and what stays. */
export function deleteLocationAsk(name: string): Ask {
  return {
    title: `Delete ${name}?`,
    body: `${DELETE_LOCATION_SUB} Its answer subdomain and receipt address stop working. A page already published on your own site stays there. This can't be undone.`,
    confirm: "Delete location",
  };
}
