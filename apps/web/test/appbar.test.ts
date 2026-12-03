import { describe, expect, it } from "vitest";
import { initialsOf, switcherFor } from "../src/lib/appbar";

const at = (id: string, name: string, city: string, region: string | null = "OR") => ({
  id,
  name,
  city,
  region,
});

const LOCATIONS = [
  at("a", "Harbor Street Dental", "Portland"),
  at("b", "Joe's Pizza", "Raleigh", "NC"),
  at("c", "Northside Clinic", "Salem", null),
  at("d", "the 5th Avenue Shop", "Eugene"),
];

describe("switcherFor", () => {
  it("names the open location, its place, and where it sits in the list", () => {
    expect(switcherFor(LOCATIONS, "b", "Raleigh Pizza Group")).toEqual({
      mark: "JP",
      atLocation: true,
      title: "Joe's Pizza",
      sub: "Raleigh, NC · 2 of 4",
    });
    expect(switcherFor(LOCATIONS, "c", "Raleigh Pizza Group").sub).toBe("Salem · 3 of 4");
  });

  it("reads All locations and the organization away from a location's page", () => {
    expect(switcherFor(LOCATIONS, undefined, "Raleigh Pizza Group")).toEqual({
      mark: "4",
      atLocation: false,
      title: "All locations",
      sub: "Raleigh Pizza Group",
    });
  });

  it("reads All locations while the open location is not in the list yet", () => {
    expect(switcherFor([], "b", "Raleigh Pizza Group")).toEqual({
      mark: "0",
      atLocation: false,
      title: "All locations",
      sub: "Raleigh Pizza Group",
    });
  });
});

describe("initialsOf", () => {
  it("takes the first letter of the first two words", () => {
    expect(initialsOf("Harbor Street Dental")).toBe("HS");
    expect(initialsOf("Joe's Pizza")).toBe("JP");
    expect(initialsOf("the 5th Avenue Shop")).toBe("T5");
  });

  it("splits words at any space, a non-breaking one included", () => {
    expect(initialsOf("Harbor Street")).toBe("HS");
    expect(initialsOf("Harbor\tStreet")).toBe("HS");
  });

  it("takes one letter from a one-word name, and a mark from a name with no letters", () => {
    expect(initialsOf("Zoltan")).toBe("Z");
    expect(initialsOf("  —  ")).toBe("?");
  });
});
