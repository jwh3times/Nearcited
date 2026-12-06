import { describe, expect, it } from "vitest";
import { deriveRecommendations } from "../src/recommendations";
import { LocationInputSchema } from "../src/schemas";
import {
  earlierWindow,
  poolWindow,
  positionWeight,
  scansCounted,
  summarizeBySurface,
  summarizeWindow,
  visibilityScore,
  type WindowCheck,
  windowScore,
} from "../src/scoring";

describe("visibilityScore", () => {
  it("is null with nothing to score", () => {
    expect(visibilityScore([])).toBeNull();
  });

  it("is 100 when first everywhere and 0 when absent everywhere", () => {
    expect(visibilityScore([{ mentioned: true, position: 1 }])).toBe(100);
    expect(visibilityScore([{ mentioned: false, position: null }])).toBe(0);
  });

  it("averages weighted checks", () => {
    expect(
      visibilityScore([
        { mentioned: true, position: 1 },
        { mentioned: true, position: null },
        { mentioned: false, position: null },
      ]),
    ).toBe(53.3);
  });

  it("never rewards a lower rank more than a higher one", () => {
    const weights = Array.from({ length: 20 }, (_, i) => positionWeight(i + 1));
    expect([...weights].sort((a, b) => b - a)).toEqual(weights);
  });
});

describe("summarizeBySurface", () => {
  it("skips surfaces that were not checked and keeps canonical order", () => {
    expect(
      summarizeBySurface([
        { surface: "google_local_pack", mentioned: true },
        { surface: "chatgpt", mentioned: false },
        { surface: "chatgpt", mentioned: true },
      ]),
    ).toEqual([
      { surface: "chatgpt", checks: 2, mentions: 1, not_shown: 0 },
      { surface: "google_local_pack", checks: 1, mentions: 1, not_shown: 0 },
    ]);
  });
});

describe("deriveRecommendations", () => {
  const complete = {
    name: "Joe's Pizza",
    website: "https://joes.example",
    google_place_id: "p1",
  };

  it("says nothing when the profile is complete and every surface names the business", () => {
    expect(
      deriveRecommendations(complete, [{ surface: "chatgpt", mentioned: true, competitors: [] }]),
    ).toEqual([]);
  });

  it("flags missing profile data", () => {
    const rules = deriveRecommendations({ ...complete, website: null, google_place_id: null }, [
      { surface: "google_local_pack", mentioned: true, competitors: [] },
    ]).map((recommendation) => recommendation.rule);
    expect(rules).toEqual(["add_website", "link_google_profile"]);
  });

  it("does not ask for the Google profile when nothing was checked on Google", () => {
    const rules = deriveRecommendations({ ...complete, google_place_id: null }, [
      { surface: "chatgpt", mentioned: true, competitors: [] },
    ]).map((recommendation) => recommendation.rule);
    expect(rules).toEqual([]);
  });

  it("counts one check as one check", () => {
    const [recommendation] = deriveRecommendations(complete, [
      { surface: "claude", mentioned: false, competitors: [] },
    ]);
    expect(recommendation?.detail).toBe("Joe's Pizza did not appear in the 1 check on Claude.");
  });

  it("names who appeared instead on a surface with no mentions", () => {
    const [recommendation] = deriveRecommendations(complete, [
      { surface: "gemini", mentioned: false, competitors: ["Tony's", "Crust & Co"] },
      { surface: "gemini", mentioned: false, competitors: ["Tony's"] },
      { surface: "chatgpt", mentioned: true, competitors: ["Tony's"] },
    ]);
    expect(recommendation?.rule).toBe("absent:gemini");
    expect(recommendation?.detail).toContain("any of 2 checks");
    expect(recommendation?.detail).toContain("Tony's, Crust & Co");
  });

  it("names a competitor once however its spellings differ, under the shortest", () => {
    const [recommendation] = deriveRecommendations(complete, [
      { surface: "gemini", mentioned: false, competitors: ["Northstar Realty Co", "Zed"] },
      { surface: "gemini", mentioned: false, competitors: ["North Star Realty"] },
    ]);
    expect(recommendation?.detail).toContain("Named instead: North Star Realty, Zed.");
  });

  it("does not name the business itself as who appeared instead", () => {
    const [recommendation] = deriveRecommendations(complete, [
      { surface: "gemini", mentioned: false, competitors: ["JoesPizza", "Tony's"] },
    ]);
    expect(recommendation?.detail).toContain("Named instead: Tony's.");
  });
});

describe("LocationInputSchema", () => {
  it("applies defaults and turns blank optional text into null", () => {
    const parsed = LocationInputSchema.parse({
      name: "  Joe's Pizza ",
      city: "Raleigh",
      website: "   ",
      country_code: "us",
    });
    expect(parsed).toMatchObject({
      name: "Joe's Pizza",
      website: null,
      phone: null,
      country_code: "US",
    });
  });

  it("rejects a website that is not http or https", () => {
    const result = LocationInputSchema.safeParse({
      name: "Joe's",
      city: "Raleigh",
      website: "javascript:alert(1)",
    });
    expect(result.success).toBe(false);
  });
});

describe("the scan window", () => {
  const check = (
    tracked_query_id: string,
    surface: "chatgpt" | "claude",
    position: number | null,
  ) => ({
    tracked_query_id,
    surface,
    mentioned: position !== null,
    position,
  });
  const absent = (tracked_query_id: string, surface: "chatgpt" | "claude") => ({
    tracked_query_id,
    surface,
    mentioned: false,
    position: null,
  });

  it("is empty with no scans", () => {
    expect(poolWindow([])).toEqual([]);
    expect(summarizeWindow([])).toEqual([]);
    expect(windowScore([])).toBeNull();
  });

  it("counts each cell over every scan in the window", () => {
    const scans = [
      [check("q1", "chatgpt", 1), absent("q1", "claude")],
      [absent("q1", "chatgpt"), absent("q1", "claude")],
      [check("q1", "chatgpt", 2), check("q1", "claude", 4)],
    ];
    // The scans are newest first; each cell's history reads oldest first.
    expect(summarizeWindow(scans)).toEqual([
      {
        tracked_query_id: "q1",
        surface: "chatgpt",
        checks: 3,
        mentions: 2,
        not_shown: 0,
        history: ["named", "not_named", "named"],
        positions: [2, 1],
      },
      {
        tracked_query_id: "q1",
        surface: "claude",
        checks: 3,
        mentions: 1,
        not_shown: 0,
        history: ["named", "not_named", "not_named"],
        positions: [4],
      },
    ]);
  });

  it("keeps where each check that named the business listed it, oldest first", () => {
    const named = { ...check("q1", "chatgpt", null), mentioned: true };
    const scans = [
      [check("q1", "chatgpt", 3)],
      [absent("q1", "chatgpt")],
      [check("q1", "chatgpt", 1)],
      // Named, with no place among the businesses the answer gave.
      [named],
    ];
    expect(summarizeWindow(scans)[0]?.positions).toEqual([1, 3]);
  });

  it("lets the newest scan decide which cells exist", () => {
    const scans = [
      [check("q2", "chatgpt", 1)],
      [check("q1", "chatgpt", 1), check("q2", "chatgpt", 1), check("q2", "claude", 1)],
    ];
    // q1 was removed and Claude is no longer checked: neither counts any more.
    expect(summarizeWindow(scans)).toEqual([
      {
        tracked_query_id: "q2",
        surface: "chatgpt",
        checks: 2,
        mentions: 2,
        not_shown: 0,
        history: ["named", "named"],
        positions: [1, 1],
      },
    ]);
    expect(poolWindow(scans)).toHaveLength(2);
  });

  it("starts an assistant again from its first scan on a new tier", () => {
    const stronger = (position: number | null) => ({
      ...check("q1", "chatgpt", position),
      tier: "stronger" as const,
    });
    const scans = [
      [stronger(null), check("q1", "claude", 1)],
      [check("q1", "chatgpt", 1), check("q1", "claude", 1)],
      [check("q1", "chatgpt", 1), check("q1", "claude", 1)],
    ];
    // ChatGPT is counted on its one stronger check alone; Claude, whose tier stayed, on all three.
    expect(
      summarizeWindow(scans).map(({ surface, checks, mentions }) => ({
        surface,
        checks,
        mentions,
      })),
    ).toEqual([
      { surface: "chatgpt", checks: 1, mentions: 0 },
      { surface: "claude", checks: 3, mentions: 3 },
    ]);
    expect(windowScore(scans)).toBe(50);
    // A result kept before tiers says nothing of one, and is Standard.
    const marked: WindowCheck[] = [{ ...check("q1", "chatgpt", 1), tier: "standard" }];
    expect(poolWindow([marked, [check("q1", "chatgpt", 1)]])).toHaveLength(2);
  });

  it("counts only the scans that asked something the newest scan asks", () => {
    const scans = [
      [check("q2", "chatgpt", 1)],
      [check("q1", "chatgpt", 1)],
      [check("q1", "chatgpt", 1), check("q2", "chatgpt", 1)],
    ];
    // The middle scan asked only a prompt that has since been retired.
    expect(scansCounted(scans)).toBe(2);
    expect(scansCounted([])).toBe(0);
  });

  it("scores one scan exactly as a single scan was scored before", () => {
    const scan = [check("q1", "chatgpt", 2), absent("q1", "claude")];
    expect(windowScore([scan])).toBe(visibilityScore(scan));
  });

  it("scores from the rate, so one miss in four does not read as absent", () => {
    const hit = [check("q1", "chatgpt", 1)];
    const miss = [absent("q1", "chatgpt")];
    expect(windowScore([miss, hit, hit, hit])).toBe(75);
    expect(windowScore([hit, miss, miss, miss])).toBe(25);
  });

  it("weighs a prompt added yesterday the same as one tracked all week", () => {
    const scans = [
      [absent("old", "chatgpt"), check("new", "chatgpt", 1)],
      [absent("old", "chatgpt")],
      [absent("old", "chatgpt")],
    ];
    // "old" is 0 of 3 and "new" is 1 of 1: the mean of the two cells, not 1 hit in 4 checks.
    expect(windowScore(scans)).toBe(50);
  });

  it("uses the weights it is given", () => {
    const flat = { unranked: 1, by_position: [{ through: 10, weight: 0.5 }], beyond: 0 };
    expect(windowScore([[check("q1", "chatgpt", 3)]], flat)).toBe(50);
  });
});

describe("the earlier window", () => {
  const named = (surface: "chatgpt" | "claude" = "chatgpt") => ({
    tracked_query_id: "q1",
    surface,
    mentioned: true,
    position: 1,
  });
  const missed = (surface: "chatgpt" | "claude" = "chatgpt") => ({
    ...named(surface),
    mentioned: false,
    position: null,
  });
  const times = <T>(n: number, scan: T): T[] => Array.from({ length: n }, () => scan);

  it("is the window the scan seven back closed, sharing no scan with the latest", () => {
    // Newest first: seven scans that named the business, then seven in which two did.
    const scans = [...times(7, [named()]), [named()], [named()], ...times(5, [missed()])];
    expect(earlierWindow(scans)).toEqual({
      scans_back: 7,
      surfaces: [{ surface: "chatgpt", checks: 7, mentions: 2 }],
    });
  });

  it("goes back to the oldest scan when there are fewer than eight, and is nothing with one", () => {
    expect(earlierWindow([[missed()], [missed()], [named()]])).toEqual({
      scans_back: 2,
      surfaces: [{ surface: "chatgpt", checks: 1, mentions: 1 }],
    });
    expect(earlierWindow([[named()]])).toBeNull();
    expect(earlierWindow([])).toBeNull();
  });

  it("counts a search where Google showed nothing neither way", () => {
    const shown = { tracked_query_id: "k1", surface: "google_organic" as const, position: 3 };
    const scans = [
      [{ ...shown, mentioned: true }],
      [{ ...shown, mentioned: true }],
      [{ ...shown, mentioned: false, position: null, shown: false }],
    ];
    expect(earlierWindow(scans)).toEqual({
      scans_back: 2,
      surfaces: [{ surface: "google_organic", checks: 0, mentions: 0 }],
    });
  });

  it("counts the cells its own newest scan made, a prompt retired since among them", () => {
    const retired = { ...named(), tracked_query_id: "q0" };
    expect(earlierWindow([[named()], [retired, missed()]])).toEqual({
      scans_back: 1,
      surfaces: [{ surface: "chatgpt", checks: 2, mentions: 1 }],
    });
  });

  it("leaves out a surface whose model changed between the two windows' newest scans", () => {
    const stronger = { ...named(), tier: "stronger" as const };
    // ChatGPT moved to a stronger model; Claude stayed where it was.
    const scans = [
      [stronger, named("claude")],
      [named(), named("claude")],
    ];
    expect(earlierWindow(scans)).toEqual({
      scans_back: 1,
      surfaces: [{ surface: "claude", checks: 1, mentions: 1 }],
    });
  });
});
