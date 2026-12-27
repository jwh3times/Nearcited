import type { ReviewIncident } from "@nearcited/shared";
import { describe, expect, it } from "vitest";
import { noticesOf, rate, stepsLeft } from "../src/lib/review-monitor";

const AT = "2026-12-27T15:00:00.000Z";
const incident = (change: Partial<ReviewIncident> = {}): ReviewIncident => ({
  id: "f0000000-0000-4000-8000-00000000000f",
  kind: "duplicate",
  severity: "critical",
  scope: "service",
  organization: null,
  location: null,
  references: 1,
  suspension_id: null,
  opened_at: AT,
  alerted_at: null,
  contained_at: AT,
  owner_at: null,
  counsel_at: null,
  assessed_at: null,
  notify: null,
  notified_at: null,
  fixed_at: null,
  retested_at: null,
  closed_at: null,
  ...change,
});

describe("what is left to do on an incident", () => {
  it("escalates and assesses before the fix, and tells people only when they must be told", () => {
    expect(stepsLeft(incident())).toEqual([
      "owner",
      "counsel",
      "assess",
      "fixed",
      "retested",
      "close",
    ]);
    const assessed = { owner_at: AT, counsel_at: AT, assessed_at: AT };
    expect(stepsLeft(incident({ ...assessed, notify: "required" }))[0]).toBe("notified");
    expect(stepsLeft(incident({ ...assessed, notify: "not_required" }))[0]).toBe("fixed");
    expect(stepsLeft(incident({ ...assessed, notify: "not_required", fixed_at: AT }))[0]).toBe(
      "retested",
    );
    const recovered = { ...assessed, notify: "not_required", fixed_at: AT } as const;
    expect(stepsLeft(incident({ ...recovered, retested_at: AT }))).toEqual(["close"]);
    expect(stepsLeft(incident({ closed_at: AT }))).toEqual([]);
  });

  it("asks less of a pause, but not of sensitive information", () => {
    const high = { severity: "high", scope: "location" } as const;
    expect(stepsLeft(incident({ ...high, kind: "rates" }))).toEqual(["fixed", "retested", "close"]);
    expect(stepsLeft(incident({ ...high, kind: "sensitive_intake" }))).toContain("counsel");
  });
});

describe("a rate", () => {
  it("never rounds a small one down to nothing", () => {
    expect(rate(0, 0)).toBe("None sent");
    expect(rate(0, 100)).toBe("0 (0%)");
    expect(rate(3, 100)).toBe("3 (3%)");
    expect(rate(1, 1250)).toBe("1 (0.08%)");
    expect(rate(1, 100_000)).toBe("1 (under 0.01%)");
  });
});

describe("what an owner is told", () => {
  it("says each thing that applies, and nothing when all is well", () => {
    expect(noticesOf({ paused: false, ended: false, watch: [] })).toEqual([]);
    const all = noticesOf({ paused: true, ended: true, watch: ["rates", "volume"] });
    expect(all.map((notice) => notice.title)).toEqual([
      "Automated review requests have ended for this business",
      "Review requests are paused",
      "You’re making far more invitations than usual",
      "Review emails from your business are bouncing or being reported as spam",
    ]);
    // An earlier suspension may have been another account's, which this owner is not told of.
    expect(all[0]?.body).not.toMatch(/earlier|again|before/);
  });
});
