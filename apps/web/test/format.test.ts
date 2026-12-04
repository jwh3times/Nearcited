import { describe, expect, it } from "vitest";
import {
  cadence,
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
