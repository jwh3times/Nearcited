import { type Location, LocationInputSchema } from "@nearcited/shared";
import { describe, expect, it } from "vitest";
import {
  DELETE_LOCATION_SUB,
  deleteLocationAsk,
  googlePointLine,
  inFlight,
  listStatus,
  locationFormValues,
  scanningLine,
  scheduleLine,
  startingKind,
  wantsGoogleKeyword,
} from "../src/lib/location";

const location: Location = {
  id: "c0000000-0000-4000-8000-000000000003",
  organization_id: "d0000000-0000-4000-8000-000000000004",
  name: "Joe's Pizza",
  website: "https://joes.example",
  phone: null,
  address_line: "12 Fayetteville St",
  city: "Raleigh",
  region: null,
  postal_code: "27601",
  country_code: "US",
  google_place_id: null,
  latitude: null,
  longitude: null,
  point_source: null,
  geocoded_from: null,
  primary_category: "Pizza restaurant",
  what_we_do: null,
  time_zone: "America/New_York",
  paused_by_plan: false,
  last_scanned_at: "2026-10-07T09:00:00.000Z",
  next_scan_at: null,
  created_at: "2026-10-04T00:00:00.000Z",
};

describe("locationFormValues", () => {
  it("fills the edit form with everything a user may set, blank where nothing is on file", () => {
    expect(locationFormValues(location)).toEqual({
      name: "Joe's Pizza",
      website: "https://joes.example",
      phone: "",
      address_line: "12 Fayetteville St",
      city: "Raleigh",
      region: "",
      postal_code: "27601",
      country_code: "US",
      google_place_id: "",
      primary_category: "Pizza restaurant",
      what_we_do: "",
      time_zone: "America/New_York",
    });
  });

  it("shows the stored time zone, and the browser's where none is stored", () => {
    expect(locationFormValues(location, "America/Chicago").time_zone).toBe("America/New_York");
    const unset = { ...location, time_zone: null };
    expect(locationFormValues(unset, "America/Chicago").time_zone).toBe("America/Chicago");
    expect(locationFormValues(unset, null).time_zone).toBe("");
  });

  it("saves a location with no time zone as before when the browser gives none", () => {
    const unset = { ...location, time_zone: null };
    expect({ ...unset, ...LocationInputSchema.parse(locationFormValues(unset, null)) }).toEqual(
      unset,
    );
  });

  it("shows a stored phone number the way it is written, and saves it back as it was", () => {
    const withPhone = { ...location, phone: "+19195550100" };
    expect(locationFormValues(withPhone).phone).toBe("(919) 555-0100");
    expect(LocationInputSchema.parse(locationFormValues(withPhone)).phone).toBe("+19195550100");
  });

  it("carries what the business says it does, so saving the form keeps it", () => {
    const said = { ...location, what_we_do: "Wood-fired pizza, family-run since 1998." };
    expect(locationFormValues(said).what_we_do).toBe(said.what_we_do);
    expect(LocationInputSchema.parse(locationFormValues(said)).what_we_do).toBe(said.what_we_do);
  });

  it("saves back unchanged as the location it was read from", () => {
    expect({ ...location, ...LocationInputSchema.parse(locationFormValues(location)) }).toEqual(
      location,
    );
  });
});

describe("googlePointLine", () => {
  const found = {
    ...location,
    latitude: 35.7795897,
    longitude: -78.6381787,
    point_source: "address" as const,
    geocoded_from: "12 Fayetteville St, Raleigh 27601, US",
  };

  it("says Google is checked from the street address it was found at", () => {
    expect(googlePointLine(found)).toBe(
      "Google results are checked from 12 Fayetteville St, Raleigh.",
    );
  });

  it("says a new address is checked from the next scan", () => {
    expect(googlePointLine({ ...found, address_line: "9 Oak Ave" })).toBe(
      "Google results will be checked from 9 Oak Ave, Raleigh, from the next scan.",
    );
  });

  it("asks for the street address when the city is all there is", () => {
    const city = { ...location, address_line: null, postal_code: null };
    const message =
      "Google results are checked from the middle of Raleigh. Add the street address to check them from your door.";
    expect(googlePointLine(city)).toBe(message);
    expect(
      googlePointLine({
        ...city,
        latitude: 35.77,
        longitude: -78.63,
        point_source: "city",
        geocoded_from: "Raleigh, US",
      }),
    ).toBe(message);
  });

  it("says when the street address could not be found, and that the city is used", () => {
    expect(googlePointLine({ ...found, latitude: 35.77, point_source: "city" })).toBe(
      "12 Fayetteville St couldn't be found on the map, so Google results are checked from the middle of Raleigh. Check the street address.",
    );
  });

  it("says when the city could not be found, with no street address to look for", () => {
    expect(
      googlePointLine({
        ...location,
        address_line: null,
        postal_code: null,
        geocoded_from: "Raleigh, US",
      }),
    ).toBe(
      "Raleigh couldn't be found on the map, so Google results aren't checked. Check the city.",
    );
  });

  it("says when the location could not be placed at all", () => {
    expect(
      googlePointLine({
        ...found,
        latitude: null,
        longitude: null,
        point_source: null,
      }),
    ).toBe(
      "Neither 12 Fayetteville St nor Raleigh could be found on the map, so Google results aren't checked. Check the address.",
    );
  });
});

describe("wantsGoogleKeyword", () => {
  const keyword = { kind: "search_keyword" as const, is_active: true };
  const prompt = { kind: "ai_prompt" as const, is_active: true };

  it("is true where Google is checked and the location has no Google keyword", () => {
    expect(wantsGoogleKeyword(["chatgpt", "google_local_pack"], [prompt])).toBe(true);
    expect(
      wantsGoogleKeyword(
        ["chatgpt", "google_local_pack"],
        [prompt, { ...keyword, is_active: false }],
      ),
    ).toBe(true);
  });

  it("is false with a Google keyword, or where Google is not checked", () => {
    expect(wantsGoogleKeyword(["chatgpt", "google_local_pack"], [prompt, keyword])).toBe(false);
    expect(wantsGoogleKeyword(["chatgpt"], [prompt])).toBe(false);
  });
});

describe("startingKind", () => {
  const google = ["chatgpt", "google_local_pack"] as const;
  const prompt = { kind: "ai_prompt" as const, is_active: true };

  it("starts a new location on a prompt, whatever is checked", () => {
    expect(startingKind(google, [])).toBe("ai_prompt");
    expect(startingKind(google, [{ ...prompt, is_active: false }])).toBe("ai_prompt");
  });

  it("starts on a keyword where Google is checked and the location has prompts but no keyword", () => {
    expect(startingKind(google, [prompt])).toBe("search_keyword");
    expect(startingKind(google, [prompt, { kind: "search_keyword", is_active: true }])).toBe(
      "ai_prompt",
    );
    expect(startingKind(["chatgpt"], [prompt])).toBe("ai_prompt");
  });
});

describe("scanningLine", () => {
  const prompt = { kind: "ai_prompt" as const, is_active: true };
  const keyword = { kind: "search_keyword" as const, is_active: true };

  it("names the assistants and counts the prompts asked of them", () => {
    expect(
      scanningLine({
        assistants: ["ChatGPT (stronger)", "Claude"],
        surfaces: ["chatgpt", "claude"],
        queries: [prompt, prompt, prompt, prompt, prompt],
      }),
    ).toBe("Asking ChatGPT (stronger) and Claude your 5 prompts.");
  });

  it("adds Google's search for the keywords, counted apart from the prompts", () => {
    expect(
      scanningLine({
        assistants: ["ChatGPT", "Claude"],
        surfaces: ["chatgpt", "claude", "google_local_pack", "google_organic"],
        queries: [prompt, prompt, prompt, keyword, keyword],
      }),
    ).toBe("Asking ChatGPT and Claude your 3 prompts, and searching Google for your 2 keywords.");
  });

  it("leaves out the keywords where Google is not checked", () => {
    expect(
      scanningLine({
        assistants: ["ChatGPT"],
        surfaces: ["chatgpt"],
        queries: [prompt, prompt, keyword],
      }),
    ).toBe("Asking ChatGPT your 2 prompts.");
  });

  it("says only the search where there are no prompts", () => {
    expect(
      scanningLine({
        assistants: ["ChatGPT"],
        surfaces: ["chatgpt", "google_local_pack"],
        queries: [keyword, keyword, keyword, { ...prompt, is_active: false }],
      }),
    ).toBe("Searching Google for your 3 keywords.");
  });

  it("counts one prompt and one keyword in the singular", () => {
    const google = ["claude", "google_organic"] as const;
    expect(
      scanningLine({ assistants: ["Claude"], surfaces: google, queries: [prompt, keyword] }),
    ).toBe("Asking Claude your 1 prompt, and searching Google for your 1 keyword.");
    expect(scanningLine({ assistants: ["Claude"], surfaces: google, queries: [keyword] })).toBe(
      "Searching Google for your 1 keyword.",
    );
  });

  it("says nothing where nothing is asked or searched", () => {
    expect(
      scanningLine({ assistants: ["ChatGPT"], surfaces: ["chatgpt"], queries: [keyword] }),
    ).toBeNull();
  });

  it("speaks of the assistants in general before their names are known", () => {
    expect(scanningLine({ assistants: [], surfaces: [], queries: [prompt, prompt] })).toBe(
      "Asking the assistants your 2 prompts.",
    );
  });
});

describe("scheduleLine", () => {
  const prompt = { is_active: true };
  const line = {
    scanEveryDays: 1,
    pausedByPlan: false,
    scannedOn: "ChatGPT, Claude and Google",
    surfaces: ["chatgpt", "claude", "google_organic"] as const,
    queries: [prompt],
  };

  it("says how often and on what while a prompt or keyword is active", () => {
    expect(scheduleLine(line)).toBe("Scanned daily on ChatGPT, Claude and Google");
  });

  it("says the location is not scanned, and why, when nothing is active", () => {
    const nothing = "Not being scanned: no prompt or keyword is active";
    expect(scheduleLine({ ...line, queries: [{ is_active: false }] })).toBe(nothing);
    expect(scheduleLine({ ...line, queries: [] })).toBe(nothing);
  });

  it("is left out while the plan pauses the location, or before the organization loads", () => {
    expect(scheduleLine({ ...line, pausedByPlan: true, queries: [] })).toBeNull();
    expect(scheduleLine({ ...line, scanEveryDays: undefined })).toBeNull();
  });

  it("is left out where nothing is checked, with or without a prompt", () => {
    expect(scheduleLine({ ...line, surfaces: [] })).toBeNull();
    expect(scheduleLine({ ...line, surfaces: [], queries: [] })).toBeNull();
  });
});

describe("listStatus", () => {
  const due = { paused_by_plan: false, next_scan_at: "2026-12-10T06:00:00Z" };

  it("says when the plan pauses the location, or nothing in it is scanned", () => {
    expect(listStatus({ ...due, paused_by_plan: true, next_scan_at: null })).toBe(
      "paused by your plan",
    );
    expect(listStatus({ ...due, next_scan_at: null })).toBe("nothing to scan");
  });

  it("says nothing of a location a run will scan", () => {
    expect(listStatus(due)).toBeNull();
  });
});

describe("inFlight", () => {
  it("is true while a scan waits for the worker or runs, and false once it ends", () => {
    expect(inFlight({ status: "queued" })).toBe(true);
    expect(inFlight({ status: "running" })).toBe(true);
    expect(inFlight({ status: "succeeded" })).toBe(false);
    expect(inFlight({ status: "failed" })).toBe(false);
    expect(inFlight(null)).toBe(false);
  });
});

describe("deleting a location", () => {
  it("asks by the location's name and says everything that goes, and that it can't be undone", () => {
    expect(deleteLocationAsk("Joe's Pizza")).toEqual({
      title: "Delete Joe's Pizza?",
      body: "This removes the location and everything recorded for it: its prompts and keywords, every scan, its alerts, tasks and drafts, its actions and their history, the pages Nearcited hosts for it, the visits and fetches counted for it, and its customer contacts. Its answer subdomain and receipt address stop working. A page already published on your own site stays there. This can't be undone.",
      confirm: "Delete location",
    });
  });

  it("says on the Settings card what the dialog's first sentence says", () => {
    expect(DELETE_LOCATION_SUB).toBe(
      "This removes the location and everything recorded for it: its prompts and keywords, every scan, its alerts, tasks and drafts, its actions and their history, the pages Nearcited hosts for it, the visits and fetches counted for it, and its customer contacts.",
    );
  });
});
