import type { ScanResult } from "@nearcited/shared";
import { describe, expect, it } from "vitest";
import { answerChips, answersIntro, filterAnswers } from "../src/lib/answers";

const result = (
  id: string,
  surface: ScanResult["surface"],
  said: { mentioned?: boolean; excerpt?: string | null; shown?: boolean } = {},
): ScanResult => ({
  id,
  scan_id: "scan",
  tracked_query_id: "query",
  surface,
  shown: said.shown ?? true,
  mentioned: said.mentioned ?? false,
  position: null,
  competitors: [],
  cited_urls: [],
  answer_excerpt: said.excerpt === undefined ? "An answer." : said.excerpt,
  phones: [],
  tier: "standard",
  sampled_at: "2026-12-01T09:00:00Z",
});

const ids = (shown: { quotes: ScanResult[]; nothingShown: ScanResult[] }) => ({
  quotes: shown.quotes.map((r) => r.id),
  nothingShown: shown.nothingShown.map((r) => r.id),
});

// A scan as the tab reads it: two assistants' answers, a Google answer, a map pack ranking (no
// words to quote, so the tab leaves it out) and an AI Overview Google didn't show.
const scan = [
  result("gpt-named", "chatgpt", { mentioned: true }),
  result("gpt-not", "chatgpt"),
  result("claude-named", "claude", { mentioned: true }),
  result("mode-not", "google_ai_mode"),
  result("pack", "google_local_pack", { mentioned: true, excerpt: null }),
  result("overview-none", "google_ai_overview", { shown: false, excerpt: null }),
];

describe("filterAnswers", () => {
  it("shows every quoted answer and every search Google showed nothing for, unfiltered", () => {
    expect(ids(filterAnswers(scan, { surface: null, named: null }))).toEqual({
      quotes: ["gpt-named", "gpt-not", "claude-named", "mode-not"],
      nothingShown: ["overview-none"],
    });
  });

  it("keeps one surface's answers", () => {
    expect(ids(filterAnswers(scan, { surface: "chatgpt", named: null }))).toEqual({
      quotes: ["gpt-named", "gpt-not"],
      nothingShown: [],
    });
    expect(ids(filterAnswers(scan, { surface: "google_ai_overview", named: null }))).toEqual({
      quotes: [],
      nothingShown: ["overview-none"],
    });
  });

  it("keeps the answers that named the business, or those that didn't, and drops the searches that count neither way", () => {
    expect(ids(filterAnswers(scan, { surface: null, named: true }))).toEqual({
      quotes: ["gpt-named", "claude-named"],
      nothingShown: [],
    });
    expect(ids(filterAnswers(scan, { surface: null, named: false }))).toEqual({
      quotes: ["gpt-not", "mode-not"],
      nothingShown: [],
    });
  });

  it("applies a surface and Named or Not named together", () => {
    expect(ids(filterAnswers(scan, { surface: "chatgpt", named: false }))).toEqual({
      quotes: ["gpt-not"],
      nothingShown: [],
    });
  });

  it("never quotes a search Google showed nothing for, even one carrying words", () => {
    const odd = [result("overview-words", "google_ai_overview", { shown: false })];
    expect(ids(filterAnswers(odd, { surface: null, named: null }))).toEqual({
      quotes: [],
      nothingShown: ["overview-words"],
    });
  });

  it("leaves nothing when no answer matches", () => {
    expect(ids(filterAnswers(scan, { surface: "claude", named: false }))).toEqual({
      quotes: [],
      nothingShown: [],
    });
  });
});

const chips = (filter: Parameters<typeof answerChips>[1]) =>
  answerChips(scan, filter).map(({ label, pressed }) => (pressed ? `[${label}]` : label));

describe("answerChips", () => {
  it("offers All, each surface the tab shows, then Named and Not named, with All pressed", () => {
    // The map pack's ranking has no words to quote, so it gets no chip.
    expect(chips({ surface: null, named: null })).toEqual([
      "[All]",
      "ChatGPT",
      "Claude",
      "AI Overview",
      "AI Mode",
      "Named",
      "Not named",
    ]);
  });

  it("presses a surface and Named or Not named together, and All no longer", () => {
    expect(chips({ surface: "claude", named: false })).toEqual([
      "All",
      "ChatGPT",
      "[Claude]",
      "AI Overview",
      "AI Mode",
      "Named",
      "[Not named]",
    ]);
  });

  it("lets All go when either side alone is filtered", () => {
    expect(chips({ surface: null, named: true })[0]).toBe("All");
    expect(chips({ surface: "chatgpt", named: null })[0]).toBe("All");
  });

  it("switches a surface or a naming on beside the other, off when pressed again, and All clears both", () => {
    const next = (filter: Parameters<typeof answerChips>[1], label: string) =>
      answerChips(scan, filter).find((chip) => chip.label === label)?.next;
    expect(next({ surface: null, named: true }, "ChatGPT")).toEqual({
      surface: "chatgpt",
      named: true,
    });
    expect(next({ surface: "chatgpt", named: true }, "Claude")).toEqual({
      surface: "claude",
      named: true,
    });
    expect(next({ surface: "chatgpt", named: true }, "ChatGPT")).toEqual({
      surface: null,
      named: true,
    });
    expect(next({ surface: "chatgpt", named: true }, "Not named")).toEqual({
      surface: "chatgpt",
      named: false,
    });
    expect(next({ surface: "chatgpt", named: false }, "Not named")).toEqual({
      surface: "chatgpt",
      named: null,
    });
    expect(next({ surface: "chatgpt", named: false }, "All")).toEqual({
      surface: null,
      named: null,
    });
  });
});

describe("answersIntro", () => {
  it("says the answers are the latest from a dated scan, and that the name is highlighted", () => {
    expect(answersIntro("Dec 1, 2026, 9:00 AM")).toBe(
      "The latest answer to each prompt and keyword on each surface, from the scan of Dec 1, 2026, 9:00 AM. Your name is highlighted wherever it appears.",
    );
  });
});
