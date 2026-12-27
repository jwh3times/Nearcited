import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { legalDay } from "../src/lib/policies";
import { PolicyPage, type PolicyText } from "../src/pages/legal/PolicyPage";
import { PRIVACY_DRAFT, PRIVACY_VERSIONS } from "../src/pages/legal/privacy-versions";

/** The page at an address on a day. The words and links are what a reader gets. */
const read = (versions: PolicyText[], today: string, requested?: string) =>
  renderToStaticMarkup(
    createElement(PolicyPage, {
      title: "Privacy policy",
      path: "/privacy",
      versions,
      today,
      ...(requested ? { requested } : {}),
    }),
  );

/** The draft with counsel's approval and a day to take effect, as a later release would hold it. */
const staged = (approved_on: string | null, effective_on: string | null): PolicyText[] => [
  ...PRIVACY_VERSIONS,
  { ...PRIVACY_DRAFT, approved_on, effective_on },
];
const DECEMBER = "sent contacts after 30 days";
const DRAFT = "What a review email involves";

describe("a new version of the privacy policy", () => {
  const versions = staged("2027-01-11", "2027-02-01");

  it("is announced on the current page and readable before it takes effect", () => {
    const current = read(versions, "2027-01-31");
    expect(current).toContain(DECEMBER);
    expect(current).not.toContain(DRAFT);
    expect(current).toContain("A new version takes effect on February 1, 2027.");
    expect(current).toContain('href="/privacy/2027-02-01"');

    const coming = read(versions, "2027-01-31", "2027-02-01");
    expect(coming).toContain(DRAFT);
    expect(coming).toContain("Takes effect February 1, 2027");
    expect(coming).toContain('href="/privacy"');
    expect(coming).toContain('href="mailto:privacy@nearcited.com"');
    expect(coming).not.toContain("archived");
    expect(coming).not.toContain("has been replaced");
    // Only the version in force sends its readers on to the next one.
    expect(coming).not.toContain("Read the new version");
    const older = read(versions, "2027-01-31", "2026-10-31");
    expect(older).toContain("(archived)");
    expect(older).not.toContain("Read the new version");
  });

  it("replaces the current one on its day, which stays readable at its own address", () => {
    const current = read(versions, "2027-02-01");
    expect(current).toContain(DRAFT);
    expect(current).toContain("Last updated February 1, 2027");
    expect(current).not.toContain("takes effect on");

    const before = read(versions, "2027-02-01", "2026-12-17");
    expect(before).toContain(DECEMBER);
    expect(before).toContain("This version has been replaced");
    expect(read(versions, "2027-02-01", "2026-10-31")).toContain("October 31, 2026");
  });

  it("reaches nobody before the day it was approved", () => {
    const later = staged("2027-02-01", "2027-03-01");
    expect(read(later, "2027-01-31")).not.toContain("takes effect on");
    expect(read(later, "2027-01-31", "2027-03-01")).not.toContain(DRAFT);
    expect(read(later, "2027-02-01")).toContain("takes effect on March 1, 2027");
    expect(read(later, "2027-02-01", "2027-03-01")).toContain(DRAFT);
  });

  it.each([
    ["counsel has not approved it", null, "2027-02-01"],
    ["it has no day to take effect", "2027-01-11", null],
    ["it was approved the day it would take effect, leaving no notice", "2027-02-01", "2027-02-01"],
    ["it was approved after that", "2027-02-02", "2027-02-01"],
    ["the day does not exist", "2027-01-11", "2027-02-30"],
    ["the approval is not a day", "yes", "2027-02-01"],
    ["the approval is empty", "", "2027-02-01"],
    ["the approval is only a year", "2027", "2027-02-01"],
    ["the approval is a day that does not exist", "2026-02-30", "2027-02-01"],
    ["it is dated back between the published ones, without an approval", null, "2026-12-01"],
    ["it is dated back to just after the last, without an approval", null, "2026-12-18"],
  ])("reaches nobody when %s", (_, approved, effective) => {
    const broken = staged(approved, effective);
    for (const today of ["2027-01-31", "2027-02-01", "2099-01-01"]) {
      const current = read(broken, today);
      expect(current).toContain(DECEMBER);
      expect(current).not.toContain(DRAFT);
      expect(current).not.toContain("takes effect on");
      for (const address of [String(effective), "2027-02-01", "draft"])
        expect(read(broken, today, address)).not.toContain(DRAFT);
    }
  });
});

it("publishes the December policy and no draft, whatever the date", () => {
  for (const today of ["2026-12-26", "2099-01-01"]) {
    const page = read(PRIVACY_VERSIONS, today);
    expect(page).toContain("Last updated December 17, 2026");
    expect(page).toContain(DECEMBER);
    expect(page).not.toContain(DRAFT);
  }
  expect(read(PRIVACY_VERSIONS, "2026-12-26", "2026-12-17")).toContain(DECEMBER);
  const unknown = read(PRIVACY_VERSIONS, "2026-12-26", "2025-01-01");
  expect(unknown).toContain("There is no version with that date");
  expect(unknown).toContain('href="/privacy"');
});

it("starts a policy's day at midnight where the operator is", () => {
  expect(legalDay(new Date("2027-02-01T04:59:59Z"))).toBe("2027-01-31");
  expect(legalDay(new Date("2027-02-01T05:00:00Z"))).toBe("2027-02-01");
});
