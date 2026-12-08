import { describe, expect, it } from "vitest";
import {
  cadence,
  citedSites,
  formatDollars,
  formatMonth,
  listOf,
  plainText,
  scanCount,
  sourceLabel,
} from "../src/lib/format";

describe("sourceLabel", () => {
  it("shows the site a cited page is on", () => {
    expect(sourceLabel("https://www.joespizza.example/menu?x=1")).toBe("joespizza.example");
    expect(sourceLabel("http://reviews.example")).toBe("reviews.example");
  });

  it("refuses anything that is not a web link", () => {
    expect(sourceLabel("javascript:alert(1)")).toBeNull();
    expect(sourceLabel("data:text/html,hi")).toBeNull();
    expect(sourceLabel("not a url")).toBeNull();
    expect(sourceLabel("")).toBeNull();
  });
});

describe("citedSites", () => {
  it("names a site once, with every page of it the answer cited", () => {
    // Different pages of one site read as a fault when each is listed by the site (issue #453).
    expect(
      citedSites([
        "https://www.yelp.com/biz/joes-pizza",
        "https://joespizza.example/menu",
        "https://yelp.com/search?find_desc=pizza",
        "https://m.yelp.com/biz/joes-pizza",
      ]),
    ).toEqual([
      {
        label: "yelp.com",
        pages: ["https://www.yelp.com/biz/joes-pizza", "https://yelp.com/search?find_desc=pizza"],
      },
      { label: "joespizza.example", pages: ["https://joespizza.example/menu"] },
      { label: "m.yelp.com", pages: ["https://m.yelp.com/biz/joes-pizza"] },
    ]);
  });

  it("lists a page cited twice once, and leaves out anything that is not a web link", () => {
    expect(
      citedSites(["https://yelp.com/biz/joes", "javascript:alert(1)", "https://yelp.com/biz/joes"]),
    ).toEqual([{ label: "yelp.com", pages: ["https://yelp.com/biz/joes"] }]);
  });
});

describe("cadence", () => {
  it("says the plan's pace in words", () => {
    expect(cadence(1)).toBe("daily");
    expect(cadence(2)).toBe("every 2 days");
    expect(cadence(7)).toBe("weekly");
    expect(cadence(14)).toBe("every 14 days");
  });
});

describe("scanCount", () => {
  it("counts one scan in the singular and any other number in the plural", () => {
    expect(scanCount(1)).toBe("1 scan");
    expect(scanCount(7)).toBe("7 scans");
    expect(scanCount(0)).toBe("0 scans");
  });
});

describe("listOf", () => {
  it("joins names the way a sentence would", () => {
    expect(listOf([])).toBe("");
    expect(listOf(["ChatGPT"])).toBe("ChatGPT");
    expect(listOf(["ChatGPT", "Claude"])).toBe("ChatGPT and Claude");
    expect(listOf(["ChatGPT", "Claude", "Perplexity"])).toBe("ChatGPT, Claude and Perplexity");
  });
});

describe("plainText", () => {
  it("drops Markdown emphasis marks and keeps the words", () => {
    expect(plainText("1. **Joe's Pizza** is __the__ pick, 2 * 3")).toBe(
      "1. Joe's Pizza is the pick, 2 * 3",
    );
  });

  // Excerpts stored before issue #453 still carry these.
  it("shows a stored excerpt's links as their words and leaves out AI Mode's highlight markers", () => {
    expect(
      plainText(
        "…sell homes ([example.com](https://www.example.com/floorplans/?utm_source=openai)) 3. Northstar Realty",
      ),
    ).toBe("…sell homes (example.com) 3. Northstar Realty");
    expect(
      plainText("Listings in [Highlight start] Raleigh, NC (27601) [Highlight end] to give you"),
    ).toBe("Listings in Raleigh, NC (27601) to give you");
  });

  it("drops the part of a link a stored excerpt was cut inside", () => {
    expect(plainText("Northstar Realty sells homes ([example.com](https://www.exam…")).toBe(
      "Northstar Realty sells homes (example.com…",
    );
    expect(plainText("Northstar Realty sells homes ([example.c…")).toBe(
      "Northstar Realty sells homes (example.c…",
    );
    expect(plainText("…oorplans/?utm_source=openai)) 3. Northstar Realty")).toBe(
      "… 3. Northstar Realty",
    );
    expect(plainText("…ple.com](https://www.example.com/a)) 3. Northstar Realty")).toBe(
      "… 3. Northstar Realty",
    );
    // Patterns that could match these many ways took seconds on them (CodeQL, #463).
    // The last `[` is read as a link cut inside its words.
    expect(plainText(`${"[".repeat(200_000)}…`)).toBe(`${"[".repeat(199_999)}…`);
    const slashes = `…${"/".repeat(200_000)}`;
    expect(plainText(slashes)).toBe(slashes);
    // Words cut inside a parenthesis are not a link's address, and stay.
    expect(plainText("…(Raleigh) has Northstar Realty")).toBe("…(Raleigh) has Northstar Realty");
    expect(plainText("…Raleigh) has Northstar Realty")).toBe("…Raleigh) has Northstar Realty");
  });
});

describe("formatDollars", () => {
  it("shows dollars to the cent, and never hides a small amount as nothing", () => {
    expect(formatDollars(0)).toBe("$0.00");
    expect(formatDollars(1234.5)).toBe("$1,234.50");
    expect(formatDollars(0.0049)).toBe("under $0.01");
    expect(formatDollars(0.005)).toBe("$0.01");
  });
});

describe("formatMonth", () => {
  it("names a month whatever time zone the reader is in", () => {
    expect(formatMonth("2026-10")).toBe("October 2026");
    expect(formatMonth("2026-01")).toBe("January 2026");
  });
});
