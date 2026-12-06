import { isGoogle, type ScanWindow, SURFACE_IN_SENTENCE, type Surface } from "@nearcited/shared";
import { listOf, scanCount } from "./format";
import { ordinal } from "./matrix";
import { type Rate, signed, surfaceRates, windowRate } from "./summary";

type SurfaceRate = Rate & { surface: Surface };

/** The words for how often, judged on the rounded percentage a tile shows. */
function band({ checks, mentions }: Rate): string {
  const percent = Math.round((mentions / checks) * 100);
  if (mentions === checks) return "every time";
  if (percent >= 90) return "almost every time";
  if (percent >= 50) return "at least half the time";
  if (percent >= 25) return "some of the time";
  return "rarely";
}

/**
 * The counted surfaces with the highest exact rate, compared without rounding so 5 of 7 ties
 * 10 of 14. Every rate given has at least one counted check.
 */
function leaders(counted: readonly SurfaceRate[]): SurfaceRate[] {
  const top = counted.reduce<SurfaceRate | null>(
    (best, rate) =>
      !best || rate.mentions * best.checks > best.mentions * rate.checks ? rate : best,
    null,
  );
  return top
    ? counted.filter((rate) => rate.mentions * top.checks === top.mentions * rate.checks)
    : [];
}

/** What one group's clause says: its leader, a tie, its only surface, or that nothing named the business. */
interface Lead {
  shape: "most" | "one" | "tie" | "none";
  names: string[];
  band: string;
}

/** The lead of a group, or null when no surface in it had a counted check. */
function lead(rates: readonly SurfaceRate[]): Lead | null {
  const counted = rates.filter((rate) => rate.checks > 0);
  const top = leaders(counted);
  const [first] = top;
  if (!first) return null;
  const names = top.map((rate) => SURFACE_IN_SENTENCE[rate.surface]);
  if (first.mentions === 0) return { shape: "none", names, band: "" };
  const shape = top.length > 1 ? "tie" : counted.length === 1 ? "one" : "most";
  return { shape, names, band: band(first) };
}

function clause({ shape, names, band }: Lead, nobody: string): string {
  if (shape === "none") return nobody;
  if (shape === "tie") return `${listOf(names)} name you equally often, ${band}`;
  return `${names[0]} names you ${shape === "most" ? "most often, " : ""}${band}`;
}

/**
 * One line saying which surface names the business most often in each group, and how often,
 * worked out from the same counts as the tiles, over the surfaces that have one. Null when
 * neither group has a counted check.
 */
export function inShort(
  window: Pick<ScanWindow, "cells" | "scans">,
  surfaces: readonly Surface[],
): string | null {
  const rates = surfaceRates(window.cells, surfaces);
  const assistants = lead(rates.filter((rate) => !isGoogle(rate.surface)));
  const google = lead(rates.filter((rate) => isGoogle(rate.surface)));
  const clauses: string[] = [];
  if (assistants) clauses.push(clause(assistants, "no assistant named you"));
  if (google) {
    // After a clause of the same shape, "names you (most often)" is understood: "the map pack does".
    const understood =
      assistants?.shape === google.shape && (google.shape === "most" || google.shape === "one");
    clauses.push(
      `on Google, ${understood ? `${google.names[0]} does, ${google.band}` : clause(google, "no result named you")}`,
    );
  }
  if (clauses.length === 0) return null;
  const over =
    window.scans === 1
      ? "Counted over the latest scan, the same scan as the score."
      : `Counted over the last ${window.scans} scans, the same scans as the score.`;
  return `In short: ${clauses.join("; ")}. ${over}`;
}

/** The surfaces that get a tile: those a scan checks now, with something in the window. */
export function tiledSurfaces(
  window: Pick<ScanWindow, "cells">,
  surfaces: readonly Surface[],
): Surface[] {
  return surfaces.filter((surface) => window.cells.some((cell) => cell.surface === surface));
}

export interface SurfaceChange {
  /** Percentage points, rounded rate now less rounded rate earlier. */
  by: number;
  text: string;
}

/**
 * How far a surface's rate moved since the window the scan `scans_back` ago closed, counted over
 * that window's own prompts.
 */
export function surfaceChange(
  cells: ScanWindow["cells"],
  earlier: ScanWindow["earlier"],
  surface: Surface,
): SurfaceChange | null {
  const before = earlier?.surfaces.find((entry) => entry.surface === surface);
  const now = windowRate(cells.filter((cell) => cell.surface === surface));
  if (!earlier || !before || before.checks === 0 || now.rate === null) return null;
  const by = Math.round(now.rate * 100) - Math.round((before.mentions / before.checks) * 100);
  return { by, text: `${signed(by)} points in ${scanCount(earlier.scans_back)}` };
}

/**
 * Where a Google surface typically placed the business: the middle half of every position it was
 * given across the window's prompts, ends picked by nearest rank.
 */
export function positionRange(cells: ScanWindow["cells"], surface: Surface): string | null {
  if (!RANKED.has(surface)) return null;
  const positions = cells
    .filter((cell) => cell.surface === surface)
    .flatMap((cell) => cell.positions)
    .sort((a, b) => a - b);
  if (positions.length < MIN_POSITIONS) return null;
  const at = (share: number) => positions[Math.ceil(positions.length * share) - 1] ?? 0;
  const low = ordinal(at(1 / 4));
  const high = ordinal(at(3 / 4));
  return low === high ? `typically ${low}` : `typically ${low}–${high}`;
}

/**
 * The surfaces whose position is a ranking. An assistant's position is only where its answer
 * happened to list the business, and a range on its tile would be read as a ranking.
 */
const RANKED: ReadonlySet<Surface> = new Set(["google_local_pack", "google_organic"]);

/** Fewer positions than this make no range worth stating. */
const MIN_POSITIONS = 3;
