import { describe, expect, it } from "vitest";
import { kindCell, kindLegend } from "../src/lib/sources";

const site = (host: string, own = false) => ({ host, own });

describe("kindCell", () => {
  it("labels each kind of site by its host", () => {
    expect(kindCell(site("www.google.com"))).toEqual({
      label: "Review site · may ask",
      known: true,
    });
    expect(kindCell(site("yelp.com"))).toEqual({
      label: "Review site · forbids asking",
      known: true,
    });
    expect(kindCell(site("yellowpages.com"))).toEqual({ label: "Directory", known: true });
    expect(kindCell(site("usnews.com"))).toEqual({ label: "Article", known: true });
  });

  it("calls the business's own site its website, whatever its host", () => {
    expect(kindCell(site("joespizza.example", true))).toEqual({
      label: "Your website",
      known: true,
    });
  });

  it("says a site off the list is not known, so it is shown muted", () => {
    expect(kindCell(site("healthgrades.com"))).toEqual({ label: "Kind not known", known: false });
  });
});

describe("kindLegend", () => {
  it("explains each kind in the table once, in the order the labels go, the unknown one muted", () => {
    const sources = [
      site("healthgrades.com"),
      site("yelp.com"),
      site("m.yelp.com"),
      site("www.google.com"),
    ];
    expect(kindLegend(sources)).toEqual([
      {
        label: "Review site · may ask",
        known: true,
        meaning:
          "You may ask customers for reviews here. The task gives you the link and the words.",
      },
      {
        label: "Review site · forbids asking",
        known: true,
        meaning:
          "The site forbids asking, so don't. Claim the listing, keep its details right and answer its reviews.",
      },
      {
        label: "Kind not known",
        known: false,
        meaning:
          "We don't know what kind of site this is. Open its page to see whether you can be listed.",
      },
    ]);
  });

  it("explains directories and articles in the board's words", () => {
    expect(kindLegend([site("usnews.com"), site("yellowpages.com")])).toEqual([
      {
        label: "Directory",
        known: true,
        meaning: "Check your listing shows your name, address, phone and hours.",
      },
      {
        label: "Article",
        known: true,
        meaning: "Someone else's page. A note to its author is the only lever.",
      },
    ]);
  });

  it("leaves the business's own site out, since it is not a kind", () => {
    expect(kindLegend([site("joespizza.example", true), site("google.com")])).toEqual([
      expect.objectContaining({ label: "Review site · may ask" }),
    ]);
    expect(kindLegend([site("joespizza.example", true)])).toEqual([]);
  });
});
