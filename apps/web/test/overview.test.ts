import type { LocationFetches, Surface } from "@nearcited/shared";
import { describe, expect, it } from "vitest";
import { notScannedNotice, waitingCard, websiteFigures, windowChip } from "../src/lib/overview";

describe("an Overview with nothing to scan", () => {
  const day = (iso: string) => iso.slice(0, 10);
  const retired = { is_active: false, set_aside_by_plan: false };
  const setAside = { is_active: false, set_aside_by_plan: true };

  it("says the figures have stopped, from when, and how to start them again", () => {
    expect(notScannedNotice([retired], "2026-11-07T12:00:00Z", day)).toEqual({
      text: "Scanning has stopped: no prompt or keyword is active. The figures below are from the last scan, on 2026-11-07, and stay as they are until a prompt or keyword is added or restored.",
      restore: true,
    });
  });

  it("offers no restore where the plan set every prompt aside, or none was retired", () => {
    expect(notScannedNotice([setAside], "2026-11-07T12:00:00Z", day)?.restore).toBe(false);
    expect(notScannedNotice([], null, day)).toEqual({
      text: "Scanning has stopped: no prompt or keyword is active. The figures below are from the last scan, and stay as they are until a prompt or keyword is added or restored.",
      restore: false,
    });
  });

  it("says nothing while a prompt or keyword is active", () => {
    expect(notScannedNotice([retired, { ...retired, is_active: true }], null, day)).toBeNull();
  });
});

const visits = {
  days: [
    { day: "2026-11-30", assistant: "chatgpt", count: 40 },
    { day: "2026-12-01", assistant: "claude", count: 23 },
  ],
};

const fetches = (source: LocationFetches["source"], counted = true): LocationFetches => ({
  source,
  since: "2026-11-03",
  through: "2026-12-02",
  read_through: "2026-12-02",
  days: counted
    ? [
        { day: "2026-12-01", fetcher: "gptbot", count: 50 },
        { day: "2026-12-02", fetcher: "claudebot", count: 32 },
        // A search engine's crawler is not one of the assistants' fetchers.
        { day: "2026-12-02", fetcher: "googlebot", count: 400 },
      ]
    : [],
  pages: [],
  other_pages: [],
});

const counted = {
  state: "counted",
  zone: "example.com",
  connection_id: "c1",
  broken: false,
} as const;

const site = { checks: [{ passed: true }, { passed: true }, { passed: false }] };

describe("the Overview's From your website card", () => {
  it("gives the line's visits, the assistants' fetches and the checks passed", () => {
    expect(websiteFigures({ offer: "included", visits, fetches: fetches(counted), site })).toEqual({
      visits: { count: 63, kept: false },
      fetches: { count: 82, kept: false, sample: false },
      checks: { passed: 2, total: 3 },
    });
  });

  it("keeps the visits counted while a plan counted them, and says nothing of none", () => {
    const kept = (days: typeof visits.days) =>
      websiteFigures({ offer: "on_another_plan", visits: { days }, fetches: undefined, site })
        ?.visits;
    expect(kept(visits.days)).toEqual({ count: 63, kept: true });
    // The Website tab says nothing of a plan's visits when none were counted while it counted.
    expect(kept([])).toBeNull();
  });

  it("says a plan that counts visits had none, and nothing of visits where no plan counts them", () => {
    const of = (offer: "included" | "nowhere" | undefined) =>
      websiteFigures({ offer, visits: { days: [] }, fetches: undefined, site })?.visits;
    expect(of("included")).toEqual({ count: 0, kept: false });
    expect(of("nowhere")).toBeNull();
    // Until the organization has loaded, nobody knows what its plan counts.
    expect(of(undefined)).toBeNull();
  });

  it("shows fetches only where the Website tab shows their counts", () => {
    const of = (data: LocationFetches) =>
      websiteFigures({ offer: "nowhere", visits: undefined, fetches: data, site })?.fetches;
    expect(of(fetches({ state: "not_on_plan" }, false))).toBeNull();
    expect(of(fetches({ state: "not_on_plan" }))).toEqual({ count: 82, kept: true, sample: false });
    expect(of(fetches({ state: "not_connected" }, false))).toBeNull();
    expect(of(fetches({ state: "sample" }))).toEqual({ count: 82, kept: false, sample: true });
    // Sample counts that came to nothing are still shown, and still said to be samples.
    expect(of(fetches({ state: "sample" }, false))).toEqual({
      count: 0,
      kept: false,
      sample: true,
    });
    // Connected, but not read yet.
    expect(of({ ...fetches(counted, false), read_through: null })).toBeNull();
    // Read, and no assistant fetched anything.
    expect(of(fetches(counted, false))).toEqual({ count: 0, kept: false, sample: false });
  });

  it("is left out where the website has nothing to show", () => {
    expect(
      websiteFigures({
        offer: "nowhere",
        visits: undefined,
        fetches: fetches({ state: "not_connected" }, false),
        site: null,
      }),
    ).toBeNull();
    expect(
      websiteFigures({
        offer: "nowhere",
        visits: undefined,
        fetches: undefined,
        site: { checks: [] },
      }),
    ).toBeNull();
  });
});

describe("the Overview's Waiting for your yes card", () => {
  const actions = (waiting: string[], record: string[]) => ({
    waiting: waiting.map((summary) => ({ summary })),
    record: record.map((summary) => ({ summary })),
  });

  it("names each action waiting for a yes", () => {
    expect(
      waitingCard(
        actions(["Publish the page “Open late” on your site", "Ask Dana for a review"], []),
      ),
    ).toEqual({
      waiting: ["Publish the page “Open late” on your site", "Ask Dana for a review"],
    });
  });

  it("says nothing waits once everything proposed has been answered", () => {
    expect(waitingCard(actions([], ["Publish the page “Open late” on your site"]))).toEqual({
      waiting: [],
    });
  });

  it("is left out where nothing was ever proposed, as the Actions tab is", () => {
    expect(waitingCard(actions([], []))).toBeNull();
    expect(waitingCard(undefined)).toBeNull();
  });
});

describe("the score card's window", () => {
  const cell = (surface: Surface) => ({ surface });

  it("names the scans and the surfaces the score is counted over, Google once", () => {
    expect(
      windowChip({
        scans: 7,
        cells: [
          cell("google_organic"),
          cell("claude"),
          cell("chatgpt"),
          cell("claude"),
          cell("google_local_pack"),
        ],
      }),
    ).toBe("Last 7 scans · ChatGPT, Claude, Google");
  });

  it("says the latest scan where there is one", () => {
    expect(windowChip({ scans: 1, cells: [cell("chatgpt")] })).toBe("Latest scan · ChatGPT");
  });
});
