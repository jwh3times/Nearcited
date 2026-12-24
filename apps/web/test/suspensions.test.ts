import type { OwnReviewSuspension, ReviewSuspension } from "@nearcited/shared";
import { describe, expect, it } from "vitest";
import { explained, reaching, suspended } from "../src/lib/suspensions";

const own = (extra: Partial<OwnReviewSuspension> = {}): OwnReviewSuspension => ({
  id: "10000000-0000-4000-8000-000000000001",
  scope: "location",
  location_id: "20000000-0000-4000-8000-000000000002",
  reason: "manipulation",
  suspended_at: "2026-12-21T15:00:00.000Z",
  lifted_at: null,
  lift_reason: null,
  can_appeal: true,
  appeals: [],
  ...extra,
});

describe("what an owner is told about a suspension", () => {
  it("says what stopped, why, and what to correct", () => {
    const words = explained(own());
    expect(words.title).toBe("Review requests are suspended at this location");
    expect(words.why).toContain("steered toward good reviews");
    expect(words.fix).toContain("every customer");
    expect(explained(own({ scope: "organization" })).title).toBe(
      "Review requests are suspended at all your locations",
    );
  });

  it("asks for no correction where there is nothing for the owner to correct", () => {
    for (const reason of ["incident", "recovery"] as const) {
      const words = explained(own({ scope: "service", reason, can_appeal: false }));
      expect(words.title).toBe("Review requests are suspended for every business");
      expect(words.fix).toBe(
        "There is nothing for you to correct. We’ll lift this once it’s safe.",
      );
    }
  });

  it("gives nothing away about another account of the same business", () => {
    const words = explained(
      own({ id: null, scope: "business", reason: null, suspended_at: null, can_appeal: false }),
    );
    expect(words.title).toBe("Review requests are suspended for this business");
    expect(words.why).toBe("This business was restricted under another account.");
    expect(words.fix).toContain("support@nearcited.com");
  });

  it("says a lifted one starts again from a new transaction", () => {
    const words = explained(
      own({ lifted_at: "2026-12-23T15:00:00.000Z", lift_reason: "in_error" }),
    );
    expect(words.title).toBe("Review requests are reinstated at this location");
    expect(words.why).toBe("We suspended them in error.");
    expect(words.fix).toContain("new link");
  });

  it("counts only what is still in force as suspended", () => {
    expect(suspended([])).toBe(false);
    expect(suspended([own({ lifted_at: "2026-12-23T15:00:00.000Z" })])).toBe(false);
    expect(suspended([own({ lifted_at: "2026-12-23T15:00:00.000Z" }), own()])).toBe(true);
  });
});

it("finds the suspensions in force that the operator made for a location", () => {
  const location = {
    id: "20000000-0000-4000-8000-000000000002",
    organization_id: "30000000-0000-4000-8000-000000000003",
  };
  const made = (extra: Partial<ReviewSuspension>): ReviewSuspension => ({
    id: crypto.randomUUID(),
    scope: "location",
    organization_id: location.organization_id,
    organization: "Joe's group",
    location_id: location.id,
    location: "Joe's Pizza",
    reason: "abuse",
    suspended_at: "2026-12-21T15:00:00.000Z",
    lifted_at: null,
    lift_reason: null,
    appeals: [],
    ...extra,
  });
  const here = made({});
  const everywhere = made({ scope: "service", organization_id: null, location_id: null });
  const group = made({ scope: "organization", location_id: null });
  const others = [
    made({ location_id: "40000000-0000-4000-8000-000000000004" }),
    made({
      scope: "organization",
      organization_id: "50000000-0000-4000-8000-000000000005",
      location_id: null,
    }),
    made({ lifted_at: "2026-12-23T15:00:00.000Z", lift_reason: "corrected" }),
  ];
  expect(reaching([here, everywhere, group, ...others], location)).toEqual([
    here,
    everywhere,
    group,
  ]);
});
