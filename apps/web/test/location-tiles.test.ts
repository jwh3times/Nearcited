import { describe, expect, it } from "vitest";
import { alertsTile, nextScanTile, waitingTile } from "../src/lib/location-tiles";

const ids = ["a", "b", "c"];

describe("waitingTile", () => {
  it("adds up what waits across the locations, and says at how many", () => {
    expect(waitingTile(ids, { a: 2, c: 1 })).toEqual({ value: "3", sub: "at 2 locations" });
    expect(waitingTile(ids, { b: 4 })).toEqual({ value: "4", sub: "at 1 location" });
  });

  it("leaves out where it waits when there is one location", () => {
    expect(waitingTile(["a"], { a: 2 })).toEqual({ value: "2", sub: "" });
  });

  it("says nothing waits when nothing does", () => {
    expect(waitingTile(ids, {})).toEqual({ value: "0", sub: "Nothing waiting" });
    expect(waitingTile(["a"], {})).toEqual({ value: "0", sub: "Nothing waiting" });
  });

  it("counts only the locations listed", () => {
    expect(waitingTile(["a"], { a: 1, gone: 5 })).toEqual({ value: "1", sub: "" });
  });

  it("shows a dash while the counts load", () => {
    expect(waitingTile(ids, undefined)).toEqual({ value: "—", sub: "" });
  });
});

describe("alertsTile", () => {
  it("adds up the current alerts across the locations, and says at how many", () => {
    expect(alertsTile([2, 0, 1])).toEqual({ value: "3", sub: "at 2 locations" });
    expect(alertsTile([0, 1, 0])).toEqual({ value: "1", sub: "at 1 location" });
  });

  it("leaves out where they are when there is one location", () => {
    expect(alertsTile([2])).toEqual({ value: "2", sub: "" });
  });

  it("says there are no alerts when there are none", () => {
    expect(alertsTile([0, 0])).toEqual({ value: "0", sub: "No alerts" });
    expect(alertsTile([0])).toEqual({ value: "0", sub: "No alerts" });
  });

  it("shows a dash until every location's alerts have loaded", () => {
    expect(alertsTile([2, undefined, 1])).toEqual({ value: "—", sub: "" });
  });
});

describe("nextScanTile", () => {
  // Thursday 3 December 2026, 15:00 UTC.
  const now = new Date("2026-12-03T15:00:00Z");
  const utc = { timeZone: "UTC", locale: "en-US" };
  const at = (day: string) => ({ next_scan_at: `${day}T09:00:00+00:00` });

  it("names the run's day: today, tomorrow, a weekday within six days, then a date", () => {
    const today = new Date("2026-12-03T06:00:00Z");
    expect(nextScanTile([at("2026-12-03")], 7, today, utc).value).toBe("Today");
    expect(nextScanTile([at("2026-12-04")], 7, now, utc).value).toBe("Tomorrow");
    expect(nextScanTile([at("2026-12-05")], 7, now, utc).value).toBe("Sat");
    expect(nextScanTile([at("2026-12-09")], 7, now, utc).value).toBe("Wed");
    expect(nextScanTile([at("2026-12-10")], 7, now, utc).value).toBe("Dec 10");
  });

  it("calls a run already past today, as a page left open past the run would hold it", () => {
    expect(nextScanTile([at("2026-12-01")], 7, now, utc).value).toBe("Today");
  });

  it("names the day in the viewer's own time zone", () => {
    const honolulu = { timeZone: "Pacific/Honolulu", locale: "en-US" };
    // The spec's case: 19:00 on the 3rd in Honolulu, and the 09:00 UTC run on the 4th is at
    // 23:00 there that evening.
    const evening = new Date("2026-12-04T05:00:00Z");
    expect(nextScanTile([at("2026-12-04")], 1, evening, honolulu).value).toBe("Today");
    // 10:00 on the 3rd in Honolulu, already 20:00 in UTC: the same run is today there and
    // tomorrow in UTC.
    const morning = new Date("2026-12-03T20:00:00Z");
    expect(nextScanTile([at("2026-12-04")], 1, morning, honolulu).value).toBe("Today");
    expect(nextScanTile([at("2026-12-04")], 1, morning, utc).value).toBe("Tomorrow");
    // The run on the 10th falls on Wednesday the 9th in Honolulu, six days on; in UTC a week.
    expect(nextScanTile([at("2026-12-10")], 7, morning, honolulu).value).toBe("Wed");
    expect(nextScanTile([at("2026-12-10")], 7, morning, utc).value).toBe("Dec 10");
  });

  it("takes the earliest run, and says whether every location has it", () => {
    expect(nextScanTile([at("2026-12-07"), at("2026-12-07")], 7, now, utc)).toEqual({
      value: "Mon",
      sub: "every location, weekly",
    });
    expect(
      nextScanTile([at("2026-12-08"), at("2026-12-04"), at("2026-12-04")], 1, now, utc),
    ).toEqual({
      value: "Tomorrow",
      sub: "2 of 3 locations, daily",
    });
  });

  it("counts a paused location among all of them", () => {
    expect(nextScanTile([at("2026-12-05"), { next_scan_at: null }], 2, now, utc)).toEqual({
      value: "Sat",
      sub: "1 of 2 locations, every 2 days",
    });
  });

  it("says nothing is scheduled when no location has a run", () => {
    expect(nextScanTile([{ next_scan_at: null }, { next_scan_at: null }], 7, now, utc)).toEqual({
      value: "—",
      sub: "Nothing scheduled",
    });
  });
});
