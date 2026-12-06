import type { ScanWindow, Surface } from "@nearcited/shared";
import { describe, expect, it } from "vitest";
import { inShort, positionRange, surfaceChange, tiledSurfaces } from "../src/lib/prompt-tiles";

type Cell = ScanWindow["cells"][number];

/** A cell counted over the window: `named` of `checks` named the business. */
const cell = (
  surface: Surface,
  checks: number,
  named: number,
  positions: number[] = [],
  not_shown = 0,
): Cell => ({
  tracked_query_id: `q-${surface}-${checks}-${named}-${positions.join(".")}`,
  surface,
  checks,
  mentions: named,
  not_shown,
  history: [],
  positions,
});

type Earlier = NonNullable<ScanWindow["earlier"]>;
const earlier = (scans_back: number, ...surfaces: Earlier["surfaces"]): Earlier => ({
  scans_back,
  surfaces,
});

describe("a surface's change", () => {
  it("is the rounded rate now less the rounded rate the scan seven back closed", () => {
    // 7 of 14 is 50%; 1 of 7 was 14%.
    const cells = [cell("chatgpt", 7, 4), cell("chatgpt", 7, 3), cell("gemini", 7, 0)];
    const before = earlier(7, { surface: "chatgpt", checks: 7, mentions: 1 });
    expect(surfaceChange(cells, before, "chatgpt")).toEqual({
      by: 36,
      text: "+36 points in 7 scans",
    });
  });

  it("with fewer than eight scans, runs from the oldest, and says when nothing moved", () => {
    const cells = [cell("google_organic", 2, 1)];
    const before = earlier(3, { surface: "google_organic", checks: 4, mentions: 2 });
    expect(surfaceChange(cells, before, "google_organic")).toEqual({
      by: 0,
      text: "±0 points in 3 scans",
    });
  });

  it("counts a single scan back as one scan, and a fall with a minus sign", () => {
    const cells = [cell("claude", 4, 1)];
    const before = earlier(1, { surface: "claude", checks: 4, mentions: 2 });
    expect(surfaceChange(cells, before, "claude")).toEqual({
      by: -25,
      text: "−25 points in 1 scan",
    });
  });

  it("is not drawn with no earlier window", () => {
    expect(surfaceChange([cell("chatgpt", 2, 1)], null, "chatgpt")).toBeNull();
  });

  it("is not drawn when the surface had no counted checks earlier", () => {
    const before = earlier(7, { surface: "chatgpt", checks: 0, mentions: 0 });
    expect(surfaceChange([cell("chatgpt", 2, 1)], before, "chatgpt")).toBeNull();
  });

  it("is not drawn when the surface's model changed, which leaves it out of the earlier window", () => {
    const before = earlier(7, { surface: "gemini", checks: 7, mentions: 3 });
    expect(surfaceChange([cell("chatgpt", 2, 1)], before, "chatgpt")).toBeNull();
  });

  it("is not drawn when the surface has no counted checks now", () => {
    const before = earlier(7, { surface: "chatgpt", checks: 7, mentions: 3 });
    expect(surfaceChange([cell("chatgpt", 0, 0, [], 2)], before, "chatgpt")).toBeNull();
  });
});

describe("the surfaces with a tile", () => {
  it("are the ones a scan checks now with something in the window, in the order given", () => {
    const cells = [
      cell("claude", 7, 2),
      cell("chatgpt", 7, 4),
      // Dropped from the plan since: its cells stay in the window, but it gets no tile.
      cell("perplexity", 7, 7),
      // Every search showed nothing: it still has a tile, to say so.
      cell("google_ai_overview", 0, 0, [], 7),
    ];
    expect(tiledSurfaces({ cells }, ["chatgpt", "gemini", "claude", "google_ai_overview"])).toEqual(
      ["chatgpt", "claude", "google_ai_overview"],
    );
  });
});

describe("the position range", () => {
  it("is the middle half of the positions, by nearest rank, across every prompt", () => {
    const cells = [
      cell("google_local_pack", 2, 2, [1, 2]),
      cell("google_local_pack", 3, 3, [5, 2, 3]),
    ];
    expect(positionRange(cells, "google_local_pack")).toBe("typically 2nd–3rd");
  });

  it("names one place when both ends match", () => {
    // Five positions: the ends are the 2nd and 4th, both 3rd.
    const cells = [cell("google_organic", 5, 5, [1, 3, 3, 3, 3])];
    expect(positionRange(cells, "google_organic")).toBe("typically 3rd");
  });

  it("is given from three positions", () => {
    const cells = [cell("google_local_pack", 3, 3, [3, 1, 2])];
    expect(positionRange(cells, "google_local_pack")).toBe("typically 1st–3rd");
  });

  it("takes the ends at ranks ⌈n/4⌉ and ⌈3n/4⌉, so four positions give the 1st and the 3rd", () => {
    const cells = [cell("google_organic", 4, 4, [10, 20, 30, 40])];
    expect(positionRange(cells, "google_organic")).toBe("typically 10th–30th");
  });

  it("waits for three positions", () => {
    const cells = [
      cell("google_local_pack", 2, 2, [1, 2]),
      cell("google_organic", 3, 3, [1, 2, 3]),
    ];
    expect(positionRange(cells, "google_local_pack")).toBeNull();
  });

  it("is only given for the map pack and the organic results", () => {
    const cells = [cell("chatgpt", 3, 3, [1, 2, 3]), cell("google_ai_overview", 3, 3, [1, 2, 3])];
    expect(positionRange(cells, "chatgpt")).toBeNull();
    expect(positionRange(cells, "google_ai_overview")).toBeNull();
  });
});

const EVERY: Surface[] = [
  "chatgpt",
  "gemini",
  "perplexity",
  "claude",
  "google_local_pack",
  "google_organic",
  "google_ai_overview",
  "google_ai_mode",
];
const ENDING = "Counted over the last 7 scans, the same scans as the score.";

describe("the In short sentence", () => {
  it("names each group's leader and its band", () => {
    const cells = [
      cell("chatgpt", 7, 4),
      cell("gemini", 7, 2),
      cell("google_local_pack", 7, 7),
      cell("google_local_pack", 7, 6),
      cell("google_organic", 7, 3),
    ];
    expect(inShort({ scans: 7, cells }, EVERY)).toBe(
      `In short: ChatGPT names you most often, at least half the time; on Google, the map pack does, almost every time. ${ENDING}`,
    );
  });

  it("names every surface tied on the exact rate, so 5 of 7 ties 10 of 14", () => {
    const cells = [
      cell("chatgpt", 7, 5),
      cell("gemini", 7, 1),
      cell("claude", 7, 5),
      cell("claude", 7, 5),
      cell("google_local_pack", 7, 3),
      cell("google_organic", 7, 1),
    ];
    expect(inShort({ scans: 7, cells }, EVERY)).toBe(
      `In short: ChatGPT and Claude name you equally often, at least half the time; on Google, the map pack names you most often, some of the time. ${ENDING}`,
    );
  });

  it("names a tie on Google the same way", () => {
    const cells = [
      cell("chatgpt", 7, 4),
      cell("gemini", 7, 0),
      cell("google_local_pack", 7, 3),
      cell("google_organic", 14, 6),
    ];
    expect(inShort({ scans: 7, cells }, EVERY)).toBe(
      `In short: ChatGPT names you most often, at least half the time; on Google, the map pack and the organic results name you equally often, some of the time. ${ENDING}`,
    );
  });

  it("drops 'most often' from a group of one surface", () => {
    const cells = [cell("chatgpt", 7, 4), cell("google_local_pack", 7, 7)];
    expect(inShort({ scans: 7, cells }, ["chatgpt", "google_local_pack"])).toBe(
      `In short: ChatGPT names you at least half the time; on Google, the map pack does, every time. ${ENDING}`,
    );
  });

  it("keeps 'most often' on Google when only the assistants are one surface", () => {
    const cells = [
      cell("chatgpt", 7, 4),
      cell("google_local_pack", 7, 7),
      cell("google_organic", 7, 1),
    ];
    expect(inShort({ scans: 7, cells }, ["chatgpt", "google_local_pack", "google_organic"])).toBe(
      `In short: ChatGPT names you at least half the time; on Google, the map pack names you most often, every time. ${ENDING}`,
    );
  });

  it("says no one named the business when the leader never did", () => {
    const cells = [cell("chatgpt", 7, 0), cell("gemini", 7, 0), cell("google_local_pack", 7, 0)];
    expect(inShort({ scans: 7, cells }, EVERY)).toBe(
      `In short: no assistant named you; on Google, no result named you. ${ENDING}`,
    );
  });

  it("leaves out a group with no counted checks", () => {
    const google = [cell("google_local_pack", 7, 6), cell("google_organic", 7, 1)];
    expect(inShort({ scans: 7, cells: google }, EVERY)).toBe(
      `In short: on Google, the map pack names you most often, at least half the time. ${ENDING}`,
    );
    const nothingShown = [
      cell("chatgpt", 7, 1),
      cell("gemini", 7, 0),
      cell("google_local_pack", 0, 0, [], 7),
    ];
    expect(inShort({ scans: 7, cells: nothingShown }, EVERY)).toBe(
      `In short: ChatGPT names you most often, rarely. ${ENDING}`,
    );
  });

  it("says nothing when neither group has a counted check", () => {
    expect(inShort({ scans: 0, cells: [] }, EVERY)).toBeNull();
    expect(inShort({ scans: 1, cells: [cell("google_organic", 0, 0, [], 1)] }, EVERY)).toBeNull();
  });

  it("counts only the surfaces that get a tile", () => {
    const cells = [cell("chatgpt", 7, 1), cell("perplexity", 7, 7)];
    expect(inShort({ scans: 7, cells }, ["chatgpt"])).toBe(
      `In short: ChatGPT names you rarely. ${ENDING}`,
    );
  });

  it("rests on the latest scan when there is only one", () => {
    expect(inShort({ scans: 1, cells: [cell("chatgpt", 1, 1)] }, ["chatgpt"])).toBe(
      "In short: ChatGPT names you every time. Counted over the latest scan, the same scan as the score.",
    );
  });

  it.each([
    [3, 3, "every time"],
    [199, 200, "almost every time"],
    [179, 200, "almost every time"],
    [89, 100, "at least half the time"],
    [99, 200, "at least half the time"],
    [49, 100, "some of the time"],
    [49, 200, "some of the time"],
    [24, 100, "rarely"],
    [1, 100, "rarely"],
  ])("puts %i of %i in the band '%s', on the rounded percentage", (named, checks, words) => {
    expect(inShort({ scans: 7, cells: [cell("chatgpt", checks, named)] }, ["chatgpt"])).toBe(
      `In short: ChatGPT names you ${words}. ${ENDING}`,
    );
  });
});
