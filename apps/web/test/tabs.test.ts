import { describe, expect, it } from "vitest";
import { neighbour, tabBadges, tabFrom, tabsFor } from "../src/lib/tabs";

describe("tabFrom", () => {
  it("reads the tab from the address, and opens the first for anything else", () => {
    expect(tabFrom("sources")).toBe("sources");
    expect(tabFrom(null)).toBe("overview");
    expect(tabFrom("billing")).toBe("overview");
  });

  it("opens the first tab when the one named is not shown", () => {
    expect(tabFrom("actions", tabsFor(false))).toBe("overview");
    expect(tabFrom("actions", tabsFor(true))).toBe("actions");
  });
});

describe("tabsFor", () => {
  it("shows Actions only for a location that has one", () => {
    expect(tabsFor(false)).not.toContain("actions");
    expect(tabsFor(true).slice(0, 3)).toEqual(["overview", "actions", "prompts"]);
  });
});

describe("neighbour", () => {
  it("steps to the next tab and wraps at both ends", () => {
    expect(neighbour("overview", 1, tabsFor(false))).toBe("prompts");
    expect(neighbour("overview", 1, tabsFor(true))).toBe("actions");
    expect(neighbour("overview", -1)).toBe("settings");
    expect(neighbour("settings", 1)).toBe("overview");
  });
});

describe("tabBadges", () => {
  const prompt = { kind: "ai_prompt" as const, is_active: true };
  const keyword = { kind: "search_keyword" as const, is_active: true };
  const retired = { kind: "ai_prompt" as const, is_active: false };

  it("counts the actions waiting for a yes, the active prompts, and the failed site checks", () => {
    expect(
      tabBadges({
        waiting: 2,
        queries: [prompt, prompt, keyword, retired],
        site: { checks: [{ passed: true }, { passed: false }, { passed: false }] },
      }),
    ).toEqual({ actions: 2, prompts: 2, website: 2 });
  });

  it("leaves out a count of none, and a website not checked yet", () => {
    expect(tabBadges({ waiting: 0, queries: [retired, keyword], site: null })).toEqual({});
    expect(tabBadges({ waiting: 0, queries: [], site: { checks: [{ passed: true }] } })).toEqual(
      {},
    );
  });
});
