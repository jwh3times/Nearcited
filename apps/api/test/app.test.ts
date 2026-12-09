import {
  type CitedPage,
  LocationDetailSchema,
  LocationSchema,
  MeSchema,
  OperatorAccountsSchema,
  OperatorAuditSchema,
  OperatorOverviewSchema,
  OperatorPlanSchema,
  OperatorSpendSchema,
  OrganizationSchema,
  type Plan,
  PlanImpactSchema,
  PlanSchema,
  type ScanMessage,
  ScanSchema,
  SURFACES,
  TrackedQuerySchema,
} from "@nearcited/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import type { Env } from "../src/env";
import type { Store } from "../src/store/types";
import { createMemoryDb, type MemoryDb, memoryStore } from "./memory-store";

const alice = "a0000000-0000-4000-8000-000000000001";
const bob = "b0000000-0000-4000-8000-000000000002";

let db: MemoryDb;
let sent: ScanMessage[];
let env: Env;

/** In these tests the bearer token is simply the user's ID. */
const app = createApp({
  authenticate: async (request) => {
    const userId = request.headers.get("Authorization")?.replace("Bearer ", "");
    return userId
      ? { user: { id: userId, email: `${userId}@example.com` }, store: memoryStore(db, userId) }
      : null;
  },
  publicStore: () => memoryStore(db, "nobody"),
  deployment: {
    models: { chatgpt: "test-gpt", claude: "test-claude" },
    rates: {
      "test-gpt": {
        input_per_million: 2,
        cached_input_per_million: 0.5,
        output_per_million: 10,
        per_thousand_searches: 10,
      },
    },
  },
});

function call(user: string | null, method: string, path: string, body?: unknown) {
  return app.request(
    `/api${path}`,
    {
      method,
      headers: {
        ...(user ? { Authorization: `Bearer ${user}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    },
    env,
  );
}

async function errorCode(response: Response): Promise<string> {
  const body = (await response.json()) as { error: { code: string } };
  return body.error.code;
}

/** Alice's organization with one location and one tracked prompt. */
async function seed() {
  const organization = OrganizationSchema.parse(
    await (await call(alice, "POST", "/organizations", { name: "Raleigh Pizza Group" })).json(),
  );
  const location = LocationSchema.parse(
    await (
      await call(alice, "POST", `/organizations/${organization.id}/locations`, {
        name: "Joe's Pizza",
        city: "Raleigh",
      })
    ).json(),
  );
  const query = TrackedQuerySchema.parse(
    await (
      await call(alice, "POST", `/locations/${location.id}/queries`, {
        kind: "ai_prompt",
        text: "best pizza in Raleigh",
      })
    ).json(),
  );
  return { organization, location, query };
}

beforeEach(() => {
  db = createMemoryDb();
  sent = [];
  env = {
    PROVIDER_MODE: "mock",
    COMMIT: "abc1234",
    SCAN_QUEUE: {
      send: async (message: ScanMessage) => {
        sent.push(message);
      },
      sendBatch: async (messages: { body: ScanMessage }[]) => {
        sent.push(...messages.map((message) => message.body));
      },
    },
  } as unknown as Env;
});

describe("access", () => {
  it("answers the health check without a token", async () => {
    const response = await call(null, "GET", "/health");
    expect(response.status).toBe(200);
  });

  it("rejects everything else without a token", async () => {
    const response = await call(null, "GET", "/me");
    expect(response.status).toBe(401);
    expect(await errorCode(response)).toBe("unauthenticated");
  });

  it("returns JSON for an unknown route", async () => {
    const response = await call(alice, "GET", "/nope");
    expect(response.status).toBe(404);
    expect(await errorCode(response)).toBe("not_found");
  });
});

const plan = (key: string, position: number, change: Partial<Plan> = {}): Plan => ({
  key,
  name: key,
  position,
  on_sale: true,
  price_cents: position * 1000,
  included_locations: 1,
  extra_location_price_cents: null,
  max_queries_per_location: 5,
  assistants: 1,
  scan_every_days: 2,
  max_manual_scans_per_month: 2,
  emails_report: true,
  stronger_price_cents: null,
  allowances: {},
  ...change,
});

describe("plans", () => {
  it("shows the price list to anyone, cheapest first, without a sign-in", async () => {
    db.plans.push(plan("standard", 2), plan("free", 0), plan("retired", 9, { on_sale: false }));
    const response = await call(null, "GET", "/plans");
    expect(response.status).toBe(200);
    const plans = PlanSchema.array().parse(await response.json());
    expect(plans.map((row) => row.key)).toEqual(["free", "standard"]);
  });

  it("lets an owner choose their assistant within the plan, and nobody else", async () => {
    db.plans.push(plan("free", 0), plan("standard", 2, { assistants: 2 }));
    const { organization } = await seed();
    const path = `/organizations/${organization.id}/assistants`;
    const mine = db.organizations.find((row) => row.id === organization.id);
    if (!mine) throw new Error("organization missing");

    // Set by hand: there is no plan to choose within.
    const byHand = await call(alice, "PUT", path, { surfaces: ["claude"] });
    expect(byHand.status).toBe(409);
    expect(await errorCode(byHand)).toBe("limit_reached");

    mine.plan_key = "free";
    expect((await call(bob, "PUT", path, { surfaces: ["claude"] })).status).toBe(404);
    expect((await call(null, "PUT", path, { surfaces: ["claude"] })).status).toBe(401);
    for (const bad of [{ surfaces: [] }, { surfaces: ["gemini"] }, {}]) {
      expect((await call(alice, "PUT", path, bad)).status, JSON.stringify(bad)).toBe(422);
    }
    expect((await call(alice, "PUT", path, { surfaces: ["chatgpt", "claude"] })).status).toBe(409);
    expect(mine.surfaces).toBeNull();

    const chosen = OrganizationSchema.parse(
      await (await call(alice, "PUT", path, { surfaces: ["claude"] })).json(),
    );
    expect(chosen.surfaces).toEqual(["claude"]);
  });

  it("brings a paused location back into use, in place of one that is named", async () => {
    const { organization, location } = await seed();
    const mine = db.organizations.find((row) => row.id === organization.id);
    if (!mine) throw new Error("organization missing");
    mine.max_locations = 2;
    const second = LocationSchema.parse(
      await (
        await call(alice, "POST", `/organizations/${organization.id}/locations`, {
          name: "Second Shop",
          city: "Durham",
        })
      ).json(),
    );
    // The plan shrinks to one location: the newer one is paused.
    mine.max_locations = 1;
    const paused = db.locations.find((row) => row.id === second.id);
    if (paused) paused.paused_by_plan = true;
    const path = `/locations/${second.id}/activate`;

    expect((await call(bob, "POST", path, {})).status).toBe(404);
    expect((await call(null, "POST", path, {})).status).toBe(401);
    // A paused location is not scanned by hand.
    expect((await call(alice, "POST", `/locations/${second.id}/scans`)).status).toBe(409);
    // No room, and nothing named to make room.
    const full = await call(alice, "POST", path, {});
    expect(full.status).toBe(409);
    expect(await errorCode(full)).toBe("limit_reached");

    const swapped = LocationSchema.parse(
      await (await call(alice, "POST", path, { instead_of: location.id })).json(),
    );
    expect(swapped.paused_by_plan).toBe(false);
    expect(db.locations.map((row) => [row.name, row.paused_by_plan])).toEqual([
      ["Joe's Pizza", true],
      ["Second Shop", false],
    ]);
  });

  it("shows a plan taken off sale to the organization still on it", async () => {
    db.plans.push(plan("free", 0), plan("retired", 9, { on_sale: false }));
    const { organization } = await seed();
    const mine = db.organizations.find((row) => row.id === organization.id);
    if (mine) mine.plan_key = "retired";
    expect((await memoryStore(db, alice).listPlans()).map((row) => row.key)).toEqual([
      "free",
      "retired",
    ]);
    expect((await memoryStore(db, bob).listPlans()).map((row) => row.key)).toEqual(["free"]);
  });
});

describe("organizations and locations", () => {
  it("creates an organization and lists it for its creator only", async () => {
    await seed();

    // One for each account: a second would be a second free plan.
    const second = await call(alice, "POST", "/organizations", { name: "Another" });
    expect(second.status).toBe(409);
    expect(await errorCode(second)).toBe("limit_reached");
    expect(db.organizations).toHaveLength(1);

    const mine = MeSchema.parse(await (await call(alice, "GET", "/me")).json());
    expect(mine.organizations.map((organization) => organization.name)).toEqual([
      "Raleigh Pizza Group",
    ]);
    expect(mine.sample_data).toBe(true);
    // The limits travel with the organization, so the app can show them before they are hit.
    expect(mine.organizations[0]).toMatchObject({
      max_locations: expect.any(Number),
      max_queries_per_location: expect.any(Number),
      max_manual_scans_per_month: expect.any(Number),
      scan_every_days: expect.any(Number),
      surfaces: null,
    });

    const theirs = MeSchema.parse(await (await call(bob, "GET", "/me")).json());
    expect(theirs.organizations).toEqual([]);
  });

  it("reports live mode as not sample data", async () => {
    env.PROVIDER_MODE = "live";
    const me = MeSchema.parse(await (await call(alice, "GET", "/me")).json());
    expect(me.sample_data).toBe(false);
  });

  it("rejects a body that is not JSON", async () => {
    const response = await call(alice, "POST", "/organizations", "{nope");
    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("invalid_json");
  });

  it("rejects invalid input and says which field", async () => {
    const { organization } = await seed();
    const response = await call(alice, "POST", `/organizations/${organization.id}/locations`, {
      name: "",
      city: "Raleigh",
      website: "ftp://example.com",
    });
    expect(response.status).toBe(422);
    const body = (await response.json()) as { error: { message: string } };
    expect(body.error.message).toContain("name:");
    expect(body.error.message).toContain("website:");
  });

  it("refuses to add a location to an organization the caller is not in", async () => {
    const { organization } = await seed();
    const response = await call(bob, "POST", `/organizations/${organization.id}/locations`, {
      name: "Planted",
      city: "Raleigh",
    });
    expect(response.status).toBe(403);
    expect(db.locations).toHaveLength(1);
  });

  it("returns a location with its queries, latest scan and recommendations", async () => {
    const { location, query } = await seed();
    const detail = LocationDetailSchema.parse(
      await (await call(alice, "GET", `/locations/${location.id}`)).json(),
    );
    expect(detail.location.id).toBe(location.id);
    expect(detail.queries.map((q) => q.id)).toEqual([query.id]);
    expect(detail.latest_scan).toBeNull();
    expect(detail.window).toEqual({
      size: 7,
      scans: 0,
      cells: [],
      earlier: null,
      answers: 0,
      sources: [],
      competitors: [],
    });
    // Sample data covers every surface, Google's only where the allowances include it.
    expect(detail.surfaces).toEqual(["chatgpt", "gemini", "perplexity", "claude"]);
    expect(detail.recommendations).toEqual([]);
  });

  it("lists only the surfaces the organization's plan covers", async () => {
    const { location } = await seed();
    const organization = db.organizations.find((o) => o.id === location.organization_id);
    if (!organization) throw new Error("no organization");
    // Google is covered by the allowance for Google results, whatever the assistants say.
    organization.surfaces = ["claude", "google_local_pack"];
    const surfaces = async () =>
      LocationDetailSchema.parse(
        await (await call(alice, "GET", `/locations/${location.id}`)).json(),
      ).surfaces;
    expect(await surfaces()).toEqual(["claude"]);

    organization.allowances = { ...organization.allowances, google_results: true };
    expect(await surfaces()).toEqual([
      "claude",
      "google_ai_overview",
      "google_local_pack",
      "google_organic",
      "google_ai_mode",
    ]);
  });

  it("returns how often the business was named over the recent successful scans", async () => {
    const { location, query } = await seed();
    const worker = memoryStore(db, null);
    const result = (mentioned: boolean) => ({
      tracked_query_id: query.id,
      surface: "chatgpt" as const,
      mentioned,
      position: mentioned ? 1 : null,
      competitors: [],
      cited_urls: ["https://reviews.example/best-pizza"],
      answer_excerpt: null,
      phones: [],
    });
    for (const mentioned of [true, false, true]) {
      const scan = await worker.createScan(location.id, "scheduled", null);
      await worker.markScanRunning(scan.id, true);
      await worker.completeScan(scan.id, {
        score: 0,
        results: [result(mentioned)],
        recommendations: [],
      });
    }
    // A failed scan and one of the other kind are not counted.
    const failed = await worker.createScan(location.id, "scheduled", null);
    await worker.markScanRunning(failed.id, true);
    await worker.failScan(failed.id, "upstream 503");
    const real = await worker.createScan(location.id, "scheduled", null);
    await worker.markScanRunning(real.id, false);
    await worker.completeScan(real.id, { score: 0, results: [result(false)], recommendations: [] });

    const detail = LocationDetailSchema.parse(
      await (await call(alice, "GET", `/locations/${location.id}`)).json(),
    );
    expect(detail.window).toEqual({
      size: 7,
      scans: 3,
      cells: [
        {
          tracked_query_id: query.id,
          surface: "chatgpt",
          checks: 3,
          mentions: 2,
          not_shown: 0,
          history: ["named", "not_named", "named"],
          positions: [1, 1],
        },
      ],
      // Fewer than eight scans, so the change is measured from the oldest, which named it.
      earlier: {
        scans_back: 2,
        surfaces: [{ surface: "chatgpt", checks: 1, mentions: 1 }],
      },
      // The sites those three answers cited, and how many of the answers named the business.
      answers: 3,
      sources: [
        {
          host: "reviews.example",
          answers: 3,
          named: 2,
          own: false,
          urls: ["https://reviews.example/best-pizza"],
        },
      ],
      competitors: [],
    });
  });

  it("returns the action plan and the website check from the latest successful scan", async () => {
    const { location, query } = await seed();
    const worker = memoryStore(db, null);
    const site = {
      url: "https://joes.example/",
      status: 200,
      checks: [
        { id: "reachable" as const, passed: true },
        { id: "text_content" as const, passed: false },
      ],
      blocked_crawlers: [],
      words: 12,
    };
    const answer = (mentioned: boolean, cited: string) => ({
      tracked_query_id: query.id,
      surface: "chatgpt" as const,
      mentioned,
      position: mentioned ? 1 : null,
      competitors: ["Tony's Slice House"],
      cited_urls: [cited],
      answer_excerpt: null,
      phones: [],
    });
    for (const result of [
      answer(false, "https://yelp.example/raleigh"),
      answer(false, "https://yelp.example/raleigh"),
      answer(true, "https://maps.example/joes"),
    ]) {
      const scan = await worker.createScan(location.id, "scheduled", null);
      await worker.markScanRunning(scan.id, true);
      await worker.completeScan(scan.id, {
        score: 0,
        results: [result],
        recommendations: [],
        site,
      });
    }

    const detail = LocationDetailSchema.parse(
      await (await call(alice, "GET", `/locations/${location.id}`)).json(),
    );
    expect(detail.site).toEqual(site);
    expect(
      detail.action_plan.map((step) => [step.id, step.items.map((item) => item.label)]),
    ).toEqual([
      ["get_listed", ["yelp.example"]],
      ["keep_listings", ["maps.example"]],
      ["competitors", ["Tony's Slice House"]],
    ]);
    // Only an assistant was checked, so the plan does not say Google's results are among them.
    expect(detail.action_plan.find((step) => step.id === "competitors")?.summary).not.toContain(
      "Google",
    );

    // A stranger sees neither.
    expect((await call(bob, "GET", `/locations/${location.id}`)).status).toBe(404);
    expect(await memoryStore(db, bob).getSiteCheck(location.id)).toBeNull();
  });

  it("counts who is named instead once, over the window's checks, for the card and the plan alike, and never the business", async () => {
    const { location, query } = await seed();
    const keyword = TrackedQuerySchema.parse(
      await (
        await call(alice, "POST", `/locations/${location.id}/queries`, {
          kind: "search_keyword",
          text: "pizza raleigh",
        })
      ).json(),
    );
    const worker = memoryStore(db, null);
    const check = (
      surface: "chatgpt" | "google_organic" | "google_local_pack",
      competitors: string[],
      shown = true,
    ) => ({
      tracked_query_id: surface === "chatgpt" ? query.id : keyword.id,
      surface,
      mentioned: surface === "google_organic",
      position: surface === "google_organic" ? 2 : null,
      competitors,
      cited_urls: [],
      answer_excerpt: null,
      phones: [],
      shown,
    });
    for (const spelling of ["Tony's Slice House", "Tony's Slice House, LLC"]) {
      const scan = await worker.createScan(location.id, "scheduled", null);
      await worker.markScanRunning(scan.id, true);
      await worker.completeScan(scan.id, {
        score: 0,
        results: [
          // A result kept before "JoesPizza" was known as Joe's own spelling.
          check("chatgpt", [spelling, "Mellow Mushroom", "JoesPizza"]),
          check("google_organic", [spelling]),
          // Google showed nothing: it names nobody and counts neither way.
          check("google_local_pack", ["Mellow Mushroom"], false),
        ],
        recommendations: [],
      });
    }

    const detail = LocationDetailSchema.parse(
      await (await call(alice, "GET", `/locations/${location.id}`)).json(),
    );
    // Two scans of a written answer and an organic result: four checks, two of them naming Joe's.
    const sum = (field: "checks" | "mentions") =>
      detail.window.cells.reduce((total, cell) => total + cell[field], 0);
    expect([sum("checks"), sum("mentions")]).toEqual([4, 2]);
    expect(detail.window.competitors).toEqual([
      { name: "Tony's Slice House", count: 4 },
      { name: "Mellow Mushroom", count: 2 },
    ]);
    expect(detail.action_plan.find((step) => step.id === "competitors")?.items).toEqual([
      { label: "Tony's Slice House", detail: "Named in 4 of 4 checks", url: null },
      { label: "Mellow Mushroom", detail: "Named in 2 of 4 checks", url: null },
    ]);
    expect(detail.action_plan.find((step) => step.id === "competitors")?.summary).toContain(
      "Google's results included",
    );
  });

  it("hides another organization's location as a 404, for reads and writes", async () => {
    const { location, query } = await seed();
    for (const [method, path, body] of [
      ["GET", `/locations/${location.id}`, undefined],
      ["PATCH", `/locations/${location.id}`, { name: "Defaced", city: "Raleigh" }],
      ["DELETE", `/locations/${location.id}`, undefined],
      ["POST", `/locations/${location.id}/queries`, { kind: "ai_prompt", text: "x" }],
      ["PATCH", `/queries/${query.id}`, { is_active: false }],
      ["GET", `/locations/${location.id}/scans`, undefined],
      ["POST", `/locations/${location.id}/scans`, undefined],
    ] as const) {
      const response = await call(bob, method, path, body);
      expect(response.status, `${method} ${path}`).toBe(404);
    }
    expect(db.locations).toHaveLength(1);
    expect(db.locations[0]?.name).toBe(location.name);
    expect(db.queries).toHaveLength(1);
    expect(sent).toEqual([]);
  });

  it("treats a malformed ID as not found", async () => {
    const response = await call(alice, "GET", "/locations/not-a-uuid");
    expect(response.status).toBe(404);
  });

  it("reports a duplicate query as a conflict", async () => {
    const { location } = await seed();
    const response = await call(alice, "POST", `/locations/${location.id}/queries`, {
      kind: "ai_prompt",
      text: "best pizza in Raleigh",
    });
    expect(response.status).toBe(409);
  });

  it("retires a prompt and restores it, without deleting anything", async () => {
    const { query } = await seed();
    const retired = await call(alice, "PATCH", `/queries/${query.id}`, { is_active: false });
    expect(retired.status).toBe(200);
    expect(await retired.json()).toMatchObject({ id: query.id, is_active: false });
    expect(db.queries).toHaveLength(1);

    const restored = await call(alice, "PATCH", `/queries/${query.id}`, { is_active: true });
    expect(await restored.json()).toMatchObject({ id: query.id, is_active: true });
  });

  it("has no way to delete a prompt", async () => {
    const { query } = await seed();
    expect((await call(alice, "DELETE", `/queries/${query.id}`)).status).toBe(404);
    expect(db.queries).toHaveLength(1);
  });

  it("restores a retired prompt when the same wording is added again", async () => {
    const { location, query } = await seed();
    await call(alice, "PATCH", `/queries/${query.id}`, { is_active: false });

    const added = await call(alice, "POST", `/locations/${location.id}/queries`, {
      kind: query.kind,
      text: query.text,
    });
    expect(added.status).toBe(200);
    expect(await added.json()).toMatchObject({ id: query.id, is_active: true });
    expect(db.queries).toHaveLength(1);
  });

  it("rejects an update that does not say whether the prompt is active", async () => {
    const { query } = await seed();
    expect((await call(alice, "PATCH", `/queries/${query.id}`, {})).status).toBe(422);
  });

  it("refuses a location past the organization's limit, saying what the limit is", async () => {
    const { location } = await seed();
    const organization = db.organizations.find((o) => o.id === location.organization_id);
    if (!organization) throw new Error("no organization");
    organization.max_locations = 1;

    const response = await call(alice, "POST", `/organizations/${organization.id}/locations`, {
      name: "Second Shop",
      city: "Durham",
    });
    expect(response.status).toBe(409);
    const body = (await response.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("limit_reached");
    expect(body.error.message).toContain("1 location");
    expect(db.locations).toHaveLength(1);
  });

  it("gives each location read the moment of its next scheduled scan", async () => {
    // Before the day's 09:00 run.
    db.now = "2026-12-02T08:00:00.000Z";
    const { organization, location } = await seed();
    const mine = db.organizations.find((row) => row.id === organization.id);
    if (!mine) throw new Error("organization missing");
    mine.max_locations = 3;
    mine.scan_every_days = 7;
    const list = async () =>
      LocationSchema.array().parse(
        await (await call(alice, "GET", `/organizations/${organization.id}/locations`)).json(),
      );

    // Never scanned, with an active prompt: today's run, until it has passed.
    expect((await list()).map((row) => row.next_scan_at)).toEqual(["2026-12-02T09:00:00.000Z"]);
    db.now = "2026-12-02T12:00:00.000Z";
    expect((await list()).map((row) => row.next_scan_at)).toEqual(["2026-12-03T09:00:00.000Z"]);

    // Scanned on 28 November at 10:00: due a week less 4 hours later, at 06:00 on 5 December,
    // which that day's run takes.
    const stored = db.locations.find((row) => row.id === location.id);
    if (!stored) throw new Error("location missing");
    stored.last_scanned_at = "2026-11-28T10:00:00.000Z";
    const detail = (await (await call(alice, "GET", `/locations/${location.id}`)).json()) as {
      location: unknown;
    };
    expect(LocationSchema.parse(detail.location).next_scan_at).toBe("2026-12-05T09:00:00.000Z");

    // Scanned 6 days 22 hours before midday: due at 10:00 today, after today's run, so tomorrow's.
    stored.last_scanned_at = "2026-11-25T14:00:00.000Z";
    const updated = LocationSchema.parse(
      await (
        await call(alice, "PATCH", `/locations/${location.id}`, {
          name: "Joe's Pizza",
          city: "Raleigh",
        })
      ).json(),
    );
    expect(updated.next_scan_at).toBe("2026-12-03T09:00:00.000Z");

    const activated = LocationSchema.parse(
      await (await call(alice, "POST", `/locations/${location.id}/activate`, {})).json(),
    );
    expect(activated.next_scan_at).toBe("2026-12-03T09:00:00.000Z");

    // A new location has no prompt yet, so no scheduled run would scan it.
    const created = LocationSchema.parse(
      await (
        await call(alice, "POST", `/organizations/${organization.id}/locations`, {
          name: "Second Shop",
          city: "Durham",
        })
      ).json(),
    );
    expect(created.next_scan_at).toBeNull();

    // Paused by the plan: none either.
    stored.paused_by_plan = true;
    expect((await list()).map((row) => [row.name, row.next_scan_at])).toEqual([
      ["Joe's Pizza", null],
      ["Second Shop", null],
    ]);
  });

  it("gives no run gone by, none without an active prompt, and none while closing", async () => {
    db.now = "2026-12-02T08:00:00.000Z";
    const { organization, location } = await seed();
    const mine = db.organizations.find((row) => row.id === organization.id);
    if (!mine) throw new Error("organization missing");
    mine.max_locations = 2;
    mine.scan_every_days = 7;
    const stored = db.locations.find((row) => row.id === location.id);
    if (!stored) throw new Error("location missing");
    const read = async (id: string) =>
      LocationDetailSchema.parse(await (await call(alice, "GET", `/locations/${id}`)).json())
        .location.next_scan_at;

    // Overdue by weeks: today's run while it is still to come, and tomorrow's once it has passed.
    stored.last_scanned_at = "2026-10-01T10:00:00.000Z";
    expect(await read(location.id)).toBe("2026-12-02T09:00:00.000Z");
    db.now = "2026-12-02T09:00:00.000Z";
    expect(await read(location.id)).toBe("2026-12-03T09:00:00.000Z");
    db.now = "2026-12-02T12:00:00.000Z";
    expect(await read(location.id)).toBe("2026-12-03T09:00:00.000Z");
    // Due at 09:30 today, just after the 09:00 run: tomorrow's.
    stored.last_scanned_at = "2026-11-25T13:30:00.000Z";
    expect(await read(location.id)).toBe("2026-12-03T09:00:00.000Z");

    // A location whose only prompt is retired has none.
    const second = LocationSchema.parse(
      await (
        await call(alice, "POST", `/organizations/${organization.id}/locations`, {
          name: "Second Shop",
          city: "Durham",
        })
      ).json(),
    );
    const prompt = TrackedQuerySchema.parse(
      await (
        await call(alice, "POST", `/locations/${second.id}/queries`, {
          kind: "ai_prompt",
          text: "pizza in Durham",
        })
      ).json(),
    );
    expect(await read(second.id)).toBe("2026-12-03T09:00:00.000Z");
    await call(alice, "PATCH", `/queries/${prompt.id}`, { is_active: false });
    expect(await read(second.id)).toBeNull();

    // Brought back from a pause, it has its run again.
    stored.paused_by_plan = true;
    expect(await read(location.id)).toBeNull();
    const activated = LocationSchema.parse(
      await (await call(alice, "POST", `/locations/${location.id}/activate`, {})).json(),
    );
    expect(activated.next_scan_at).toBe("2026-12-03T09:00:00.000Z");

    // The operator's list of every location carries it, and an organization being closed, which
    // only the operator still reads, has none.
    const operator = "c0000000-0000-4000-8000-000000000003";
    db.operators.add(operator);
    const runs = async () =>
      (await memoryStore(db, operator).listEveryLocation()).map((row) => [
        row.name,
        row.next_scan_at,
      ]);
    expect(await runs()).toEqual([
      ["Joe's Pizza", "2026-12-03T09:00:00.000Z"],
      ["Second Shop", null],
    ]);
    await memoryStore(db, alice).requestClosing(organization.id, organization.name);
    expect(await runs()).toEqual([
      ["Joe's Pizza", null],
      ["Second Shop", null],
    ]);
  });

  it("counts only active prompts toward the limit, so retiring one makes room", async () => {
    const { location, query } = await seed();
    const organization = db.organizations.find((o) => o.id === location.organization_id);
    if (!organization) throw new Error("no organization");
    organization.max_queries_per_location = 1;
    const add = (text: string) =>
      call(alice, "POST", `/locations/${location.id}/queries`, { kind: "ai_prompt", text });

    const refused = await add("another prompt");
    expect(refused.status).toBe(409);
    expect(await errorCode(refused)).toBe("limit_reached");

    await call(alice, "PATCH", `/queries/${query.id}`, { is_active: false });
    expect((await add("another prompt")).status).toBe(201);
    // Restoring the first would make two active, which is over the limit again.
    const restore = await call(alice, "PATCH", `/queries/${query.id}`, { is_active: true });
    expect(restore.status).toBe(409);
    expect(await errorCode(restore)).toBe("limit_reached");
  });

  it("shows a test organization its generated results, in a deployment that is live", async () => {
    env.PROVIDER_MODE = "live";
    db.testAccounts.add(bob);
    const organization = OrganizationSchema.parse(
      await (await call(bob, "POST", "/organizations", { name: "Smoke test" })).json(),
    );
    expect(organization.is_test).toBe(true);
    const location = LocationSchema.parse(
      await (
        await call(bob, "POST", `/organizations/${organization.id}/locations`, {
          name: "Joe's Pizza",
          city: "Raleigh",
        })
      ).json(),
    );
    const detail = LocationDetailSchema.parse(
      await (await call(bob, "GET", `/locations/${location.id}`)).json(),
    );
    // No live provider is set up here, yet every surface is listed: generated data covers them.
    expect(detail.surfaces).toEqual([...SURFACES]);

    // An ordinary organization in the same deployment is told only what is really checked.
    const real = await seed();
    const theirs = LocationDetailSchema.parse(
      await (await call(alice, "GET", `/locations/${real.location.id}`)).json(),
    );
    expect(real.organization.is_test).toBe(false);
    expect(theirs.surfaces).toEqual([]);
  });

  it("tells an account its platform role, which nearly nobody has", async () => {
    await seed();
    const role = async (user: string) =>
      MeSchema.parse(await (await call(user, "GET", "/me")).json()).platform_role;
    expect(await role(alice)).toBeNull();
    db.operators.add(alice);
    db.testAccounts.add(bob);
    expect(await role(alice)).toBe("operator");
    expect(await role(bob)).toBe("test");
  });

  it("shows the operator every organization, and nobody else that there is anything to show", async () => {
    const { organization, location } = await seed();
    await call(bob, "POST", "/organizations", { name: "Bob's Bakery" });

    // To anyone else the operator's routes do not exist.
    for (const path of ["/operator/overview", `/operator/organizations/${organization.id}`]) {
      expect((await call(alice, "GET", path)).status, path).toBe(404);
      expect((await call(null, "GET", path)).status, path).toBe(401);
    }

    db.operators.add(bob);
    const overview = OperatorOverviewSchema.parse(
      await (await call(bob, "GET", "/operator/overview")).json(),
    );
    expect(overview.totals).toMatchObject({ organizations: 2, locations: 1 });
    expect(overview.organizations.map((row) => [row.name, row.is_yours])).toEqual([
      ["Bob's Bakery", true],
      ["Raleigh Pizza Group", false],
    ]);
    expect(overview.deployment).toEqual({
      sample_data: true,
      models: { chatgpt: "test-gpt", claude: "test-claude" },
      commit: "abc1234",
    });
    expect(
      OrganizationSchema.parse(
        await (await call(bob, "GET", `/operator/organizations/${organization.id}`)).json(),
      ).name,
    ).toBe("Raleigh Pizza Group");

    // The operator reads a customer's pages and can change nothing on them.
    expect((await call(bob, "GET", `/locations/${location.id}`)).status).toBe(200);
    expect((await call(bob, "GET", `/organizations/${organization.id}/locations`)).status).toBe(
      200,
    );
    for (const [method, path, body] of [
      ["PATCH", `/locations/${location.id}`, { name: "Defaced", city: "Raleigh" }],
      ["DELETE", `/locations/${location.id}`, undefined],
      ["PATCH", `/organizations/${organization.id}`, { name: "Defaced" }],
      ["POST", `/locations/${location.id}/queries`, { kind: "ai_prompt", text: "best pizza" }],
      ["POST", `/locations/${location.id}/scans`, undefined],
      ["POST", `/organizations/${organization.id}/locations`, { name: "Planted", city: "X" }],
    ] as const) {
      const response = await call(bob, method, path, body);
      expect([403, 404], `${method} ${path}`).toContain(response.status);
    }
    expect(db.locations.map((row) => row.name)).toEqual(["Joe's Pizza"]);
    expect(db.organizations.map((row) => row.name).sort()).toEqual([
      "Bob's Bakery",
      "Raleigh Pizza Group",
    ]);
    // And being able to read them all does not make them the operator's.
    const me = MeSchema.parse(await (await call(bob, "GET", "/me")).json());
    expect(me.organizations.map((row) => row.name)).toEqual(["Bob's Bakery"]);
  });

  it("tells the operator what each month cost, and nobody else, without the rates", async () => {
    const { organization } = await seed();
    await call(bob, "POST", "/organizations", { name: "Bob's Bakery" });
    const used = (model: string, searches: number) => ({
      surface: "chatgpt" as const,
      model,
      calls: 1,
      input_tokens: 1_000_000,
      cached_input_tokens: 0,
      output_tokens: 0,
      searches,
      created_at: new Date().toISOString(),
    });
    const scan = { organization_id: organization.id, scan_id: crypto.randomUUID() };
    db.usage.push(
      { ...scan, ...used("test-gpt", 100) },
      { ...scan, ...used("unknown-model", 0) },
      { audit_id: crypto.randomUUID(), ...used("test-gpt", 0) },
      // Long ago: outside the months shown.
      { ...scan, ...used("test-gpt", 0), created_at: "2020-01-01T00:00:00.000Z" },
    );

    expect((await call(alice, "GET", "/operator/spend")).status).toBe(404);
    expect((await call(null, "GET", "/operator/spend")).status).toBe(401);

    db.operators.add(bob);
    const response = await call(bob, "GET", "/operator/spend");
    const text = await response.text();
    const spend = OperatorSpendSchema.parse(JSON.parse(text));
    expect(spend.months).toHaveLength(3);
    expect(spend.months[0]).toEqual({
      month: new Date().toISOString().slice(0, 7),
      total: 5,
      organizations: [
        { organization_id: organization.id, name: "Raleigh Pizza Group", is_yours: false, cost: 3 },
      ],
      audits: 2,
      deleted: 0,
      unpriced: [{ model: "unknown-model", calls: 1 }],
    });
    expect(spend.months.slice(1).map((month) => month.total)).toEqual([0, 0]);
    // Dollars leave the server. What a model costs does not, here or on the overview.
    expect(text).not.toContain("per_million");
    expect(await (await call(bob, "GET", "/operator/overview")).text()).not.toContain(
      "per_million",
    );
  });

  it("lets the operator change an organization's limits, and nobody else", async () => {
    const { organization } = await seed();
    const path = `/operator/organizations/${organization.id}/limits`;
    const limits = {
      max_locations: 3,
      max_queries_per_location: 20,
      max_manual_scans_per_month: 10,
      scan_every_days: 1,
      allowances: {},
    };

    // Not its owner, and not by reaching the route signed out.
    expect((await call(alice, "PUT", path, limits)).status).toBe(404);
    expect((await call(null, "PUT", path, limits)).status).toBe(401);
    expect(db.organizations[0]).toMatchObject({ max_locations: organization.max_locations });

    db.operators.add(bob);
    for (const bad of [
      { ...limits, scan_every_days: 0 },
      { ...limits, max_locations: -1 },
      { ...limits, max_queries_per_location: 2.5 },
      { max_locations: 3 },
    ]) {
      expect((await call(bob, "PUT", path, bad)).status, JSON.stringify(bad)).toBe(422);
    }
    expect(
      (await call(bob, "PUT", `/operator/organizations/${crypto.randomUUID()}/limits`, limits))
        .status,
    ).toBe(404);

    // Limits set by hand take the organization off any plan, so nothing puts the plan's back.
    const mine = db.organizations.find((row) => row.id === organization.id);
    if (mine) mine.plan_key = "standard";
    const changed = OrganizationSchema.parse(await (await call(bob, "PUT", path, limits)).json());
    expect(changed).toEqual({ ...organization, ...limits, plan_key: null });
    // The owner now has room for a second location, which the default plan refused.
    const me = MeSchema.parse(await (await call(alice, "GET", "/me")).json());
    expect(me.organizations[0]).toMatchObject(limits);
  });

  it("lets the operator make an audit and queues each prompt, and nobody else", async () => {
    await seed();
    env.APP_URL = "https://app.example/";
    const input = {
      business_name: " Tony's Slice House ",
      website: "tonys.example",
      city: "Raleigh",
      region: "",
      prompts: ["best pizza in Raleigh", "late night food"],
      samples: 2,
    };

    expect((await call(alice, "POST", "/operator/audits", input)).status).toBe(404);
    expect((await call(null, "POST", "/operator/audits", input)).status).toBe(401);

    db.operators.add(bob);
    // A prospect reads an audit as a measurement, so it is never made from sample data.
    const refused = await call(bob, "POST", "/operator/audits", input);
    expect(refused.status).toBe(409);
    expect(await errorCode(refused)).toBe("audits_unavailable");

    env.PROVIDER_MODE = "live";
    for (const bad of [
      { ...input, prompts: [] },
      { ...input, prompts: ["best pizza", "Best Pizza"] },
      { ...input, prompts: Array.from({ length: 6 }, (_, i) => `prompt number ${i}`) },
      { ...input, samples: 6 },
      { ...input, business_name: "" },
      { ...input, website: "not a site" },
    ]) {
      expect((await call(bob, "POST", "/operator/audits", bad)).status, JSON.stringify(bad)).toBe(
        422,
      );
    }
    expect(db.audits).toEqual([]);
    expect(sent).toEqual([]);

    const response = await call(bob, "POST", "/operator/audits", input);
    expect(response.status).toBe(201);
    const made = OperatorAuditSchema.parse(await response.json());
    expect(made).toMatchObject({
      business_name: "Tony's Slice House",
      city: "Raleigh",
      region: null,
      status: "queued",
    });
    expect(db.audits).toHaveLength(1);
    expect(db.audits[0]).toMatchObject({
      website: "https://tonys.example",
      country_code: "US",
      prompts: input.prompts,
      samples: 2,
    });
    expect(made.link).toBe(`https://app.example/audit/${db.audits[0]?.token}`);
    expect(sent).toEqual([
      { audit_id: made.id, prompt_index: 0 },
      { audit_id: made.id, prompt_index: 1 },
    ]);
    // And it is on the operator's list.
    const list = OperatorAuditSchema.array().parse(
      await (await call(bob, "GET", "/operator/audits")).json(),
    );
    expect(list.map((audit) => audit.id)).toEqual([made.id]);
  });

  it("lists every account and every audit for the operator, and for nobody else", async () => {
    const { organization } = await seed();
    db.operators.add(bob);
    db.accounts.push(
      {
        user_id: alice,
        email: "alice@example.com",
        created_at: "2026-10-01T00:00:00.000Z",
        last_sign_in_at: "2026-10-07T00:00:00.000Z",
      },
      {
        user_id: bob,
        email: "bob@example.com",
        created_at: "2026-09-01T00:00:00.000Z",
        last_sign_in_at: null,
      },
    );
    db.audits.push({
      id: "c0000000-0000-4000-8000-000000000003",
      token: "ab".repeat(32),
      business_name: "Tony's Slice House",
      website: null,
      city: "Raleigh",
      region: "NC",
      country_code: "US",
      prompts: ["best pizza"],
      samples: 3,
      status: "ready",
      parts: {},
      error: null,
      revoked_at: null,
      created_at: "2026-10-07T00:00:00.000Z",
      expires_at: "2999-01-01T00:00:00.000Z",
    });
    env.APP_URL = "https://app.example/";

    for (const path of ["/operator/accounts", "/operator/audits"]) {
      expect((await call(alice, "GET", path)).status, path).toBe(404);
    }

    const accounts = OperatorAccountsSchema.parse(
      await (await call(bob, "GET", "/operator/accounts")).json(),
    );
    expect(
      accounts.accounts.map((account) => [account.email, account.stage, account.platform_role]),
    ).toEqual([
      ["alice@example.com", "location", null],
      ["bob@example.com", "signed_up", "operator"],
    ]);
    expect(accounts.accounts[0]).toMatchObject({
      organization_id: organization.id,
      organization_name: "Raleigh Pizza Group",
    });
    expect(accounts.funnel).toEqual([
      { stage: "signed_up", count: 2 },
      { stage: "organization", count: 1 },
      { stage: "location", count: 1 },
      { stage: "scanned", count: 0 },
      { stage: "active", count: 0 },
    ]);

    const audits = OperatorAuditSchema.array().parse(
      await (await call(bob, "GET", "/operator/audits")).json(),
    );
    expect(audits).toEqual([
      expect.objectContaining({
        business_name: "Tony's Slice House",
        city: "Raleigh",
        status: "ready",
        link: `https://app.example/audit/${"ab".repeat(32)}`,
      }),
    ]);
    // A revoked audit is still listed, and its link, which now leads nowhere, is not.
    const [audit] = db.audits;
    if (audit) audit.revoked_at = "2026-10-08T00:00:00.000Z";
    const after = OperatorAuditSchema.array().parse(
      await (await call(bob, "GET", "/operator/audits")).json(),
    );
    expect(after[0]).toMatchObject({ revoked_at: "2026-10-08T00:00:00.000Z", link: null });
  });

  it("renames an organization, and only for someone in it", async () => {
    const { organization } = await seed();
    const path = `/organizations/${organization.id}`;

    const renamed = await call(alice, "PATCH", path, { name: "  Triangle Pizza Group " });
    expect(renamed.status).toBe(200);
    expect(OrganizationSchema.parse(await renamed.json())).toEqual({
      ...organization,
      name: "Triangle Pizza Group",
    });
    const me = MeSchema.parse(await (await call(alice, "GET", "/me")).json());
    expect(me.organizations[0]?.name).toBe("Triangle Pizza Group");

    // A blank name is refused, and a stranger's rename finds nothing to rename.
    expect((await call(alice, "PATCH", path, { name: "   " })).status).toBe(422);
    expect((await call(bob, "PATCH", path, { name: "Defaced" })).status).toBe(404);
    expect((await call(alice, "PATCH", "/organizations/not-an-id", { name: "x" })).status).toBe(
      404,
    );
    expect(db.organizations[0]?.name).toBe("Triangle Pizza Group");
  });

  it("edits every field of a location, and the change shows on the next load", async () => {
    const { location } = await seed();
    const edit = {
      name: "  Joe's Pizzeria ",
      website: "https://joespizzeria.example",
      phone: "(416) 555-0100",
      address_line: "12 Queen St W",
      city: "Toronto",
      region: "ON",
      postal_code: "m5h2n2",
      country_code: "ca",
      google_place_id: "ChIJN1t_tDeuEmsRUsoyG83frY4",
      primary_category: "Pizza restaurant",
    };
    const response = await call(alice, "PATCH", `/locations/${location.id}`, edit);
    expect(response.status).toBe(200);
    // Stored tidied: the name trimmed, the phone with its country code, the codes in upper case.
    const saved = {
      ...edit,
      name: "Joe's Pizzeria",
      phone: "+14165550100",
      postal_code: "M5H 2N2",
      country_code: "CA",
    };
    // Made before its prompt, it had no next scan; it has one now.
    expect(LocationSchema.parse(await response.json())).toEqual({
      ...location,
      ...saved,
      next_scan_at: expect.any(String),
    });

    const loaded = LocationDetailSchema.parse(
      await (await call(alice, "GET", `/locations/${location.id}`)).json(),
    );
    expect(loaded.location).toMatchObject(saved);
  });

  it("clears a field left blank, and refuses an edit that would not pass as a new location", async () => {
    const { location } = await seed();
    const cleared = await call(alice, "PATCH", `/locations/${location.id}`, {
      name: location.name,
      city: location.city,
      website: "",
    });
    expect(LocationSchema.parse(await cleared.json()).website).toBeNull();

    const invalid = await call(alice, "PATCH", `/locations/${location.id}`, {
      name: "",
      city: location.city,
    });
    expect(invalid.status).toBe(422);
    expect(db.locations[0]?.name).toBe(location.name);
  });

  it("keeps what the business says it does unless an edit says otherwise", async () => {
    const { location } = await seed();
    expect(location.what_we_do).toBeNull();
    const whole = { name: location.name, city: location.city };
    const edit = async (body: Record<string, unknown>) => {
      const response = await call(alice, "PATCH", `/locations/${location.id}`, {
        ...whole,
        ...body,
      });
      return LocationSchema.parse(await response.json()).what_we_do;
    };

    expect(await edit({ what_we_do: "  Wood-fired pizza, family-run since 1998. " })).toBe(
      "Wood-fired pizza, family-run since 1998.",
    );
    // A page opened before the field existed sends the whole form without it.
    expect(await edit({ website: "joespizza.example" })).toBe(
      "Wood-fired pizza, family-run since 1998.",
    );
    expect(await edit({ what_we_do: "" })).toBeNull();

    const long = await call(alice, "PATCH", `/locations/${location.id}`, {
      ...whole,
      what_we_do: "a".repeat(601),
    });
    expect(long.status).toBe(422);
    // A stranger finds no location, and changes nothing.
    await edit({ what_we_do: "Pizza." });
    const strangers = await call(bob, "PATCH", `/locations/${location.id}`, {
      ...whole,
      what_we_do: "Defaced.",
    });
    expect(strangers.status).toBe(404);
    expect(db.locations[0]?.what_we_do).toBe("Pizza.");
  });

  it("keeps a time zone it was given, refuses one that is none, and saves without one", async () => {
    const { location } = await seed();
    expect(location.time_zone).toBeNull();
    const whole = { name: location.name, city: location.city };
    const edit = (body: Record<string, unknown>) =>
      call(alice, "PATCH", `/locations/${location.id}`, { ...whole, ...body });
    const zone = async (body: Record<string, unknown>) =>
      LocationSchema.parse(await (await edit(body)).json()).time_zone;

    // A location with none saves as before.
    expect(await zone({ website: "joespizza.example" })).toBeNull();
    expect(await zone({ time_zone: "america/chicago" })).toBe("America/Chicago");
    // A page opened before the field existed sends the whole form without it.
    expect(await zone({ website: "joes.example" })).toBe("America/Chicago");

    const invalid = await edit({ time_zone: "America/Springfield" });
    expect(invalid.status).toBe(422);
    expect(db.locations[0]?.time_zone).toBe("America/Chicago");

    const loaded = LocationDetailSchema.parse(
      await (await call(alice, "GET", `/locations/${location.id}`)).json(),
    );
    expect(loaded.location.time_zone).toBe("America/Chicago");
    expect(await zone({ time_zone: "" })).toBeNull();
  });

  it("deletes a location", async () => {
    const { location } = await seed();
    expect((await call(alice, "DELETE", `/locations/${location.id}`)).status).toBe(204);
    expect((await call(alice, "DELETE", `/locations/${location.id}`)).status).toBe(404);
  });
});

describe("scans", () => {
  it("queues a manual scan and puts its ID on the queue", async () => {
    const { location } = await seed();
    const response = await call(alice, "POST", `/locations/${location.id}/scans`);
    expect(response.status).toBe(202);
    const scan = ScanSchema.parse(await response.json());
    expect(scan).toMatchObject({ status: "queued", trigger: "manual" });
    expect(sent).toEqual([{ scan_id: scan.id }]);
  });

  it("refuses a second scan when the database reports one in flight, even if the check missed it", async () => {
    const { location } = await seed();
    // Two requests arriving together both pass the read; the second insert is what fails.
    const racing = memoryStore(db, alice);
    const store: Store = { ...racing, listScans: async () => [] };
    await store.createScan(location.id, "manual", alice);

    const racingApp = createApp({
      authenticate: async () => ({ user: { id: alice, email: "alice@example.com" }, store }),
    });
    const response = await racingApp.request(
      `/api/locations/${location.id}/scans`,
      { method: "POST" },
      env,
    );
    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe("scan_in_progress");
    expect(sent).toEqual([]);
  });

  it("refuses a manual scan past the daily limit, and says so", async () => {
    const { location } = await seed();
    const organization = db.organizations.find((o) => o.id === location.organization_id);
    if (!organization) throw new Error("no organization");
    organization.max_manual_scans_per_month = 1;

    const first = await call(alice, "POST", `/locations/${location.id}/scans`);
    expect(first.status).toBe(202);
    const scan = ScanSchema.parse(await first.json());
    await memoryStore(db, null).failScan(scan.id, "upstream 503");

    const second = await call(alice, "POST", `/locations/${location.id}/scans`);
    expect(second.status).toBe(409);
    expect(await errorCode(second)).toBe("limit_reached");
    expect(sent).toHaveLength(1);
  });

  it("refuses a second scan while one is under way", async () => {
    const { location } = await seed();
    await call(alice, "POST", `/locations/${location.id}/scans`);
    const response = await call(alice, "POST", `/locations/${location.id}/scans`);
    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe("scan_in_progress");
    expect(sent).toHaveLength(1);
  });

  it("returns a scan with its results to a member and a 404 to anyone else", async () => {
    const { location } = await seed();
    const scan = ScanSchema.parse(
      await (await call(alice, "POST", `/locations/${location.id}/scans`)).json(),
    );
    expect((await call(alice, "GET", `/scans/${scan.id}`)).status).toBe(200);
    expect((await call(bob, "GET", `/scans/${scan.id}`)).status).toBe(404);
  });
});

describe("recommendations", () => {
  it("lets a member change the status and hides it from anyone else", async () => {
    const { location } = await seed();
    const id = crypto.randomUUID();
    db.recommendations.push({
      id,
      location_id: location.id,
      scan_id: null,
      rule: "add_website",
      title: "Add the website",
      detail: "Detail",
      status: "open",
      acted_at: null,
      acted_by_action: null,
      created_at: "2026-10-01T00:00:00Z",
    });

    expect((await call(bob, "PATCH", `/recommendations/${id}`, { status: "done" })).status).toBe(
      404,
    );
    expect(
      (await call(alice, "PATCH", `/recommendations/${id}`, { status: "nonsense" })).status,
    ).toBe(422);
    const response = await call(alice, "PATCH", `/recommendations/${id}`, { status: "done" });
    expect(response.status).toBe(200);
    expect(db.recommendations[0]?.status).toBe("done");
  });
});

describe("alerts", () => {
  type KeptDrop = Extract<MemoryDb["alerts"][number], { kind: "drop" }>;
  /** A drop, as a scan's rule would have kept it. The app in these tests serves sample data. */
  function raise(locationId: string, queryId: string, overrides: Partial<KeptDrop> = {}) {
    const alert: KeptDrop = {
      id: crypto.randomUUID(),
      location_id: locationId,
      kind: "drop",
      subject: `${queryId}|chatgpt`,
      sample_data: true,
      tracked_query_id: queryId,
      surface: "chatgpt",
      tier: "standard",
      facts: { prompt: "best pizza in Raleigh", missed: 3, checks_before: 4, named_before: 4 },
      since: "2026-10-05T09:00:00Z",
      scan_id: null,
      raised_at: "2026-10-07T09:00:00Z",
      cleared_at: null,
      clear_reason: null,
      dismissed_at: null,
      dismissed_by_email: null,
      told_at: null,
      cleared_told_at: null,
      ...overrides,
    };
    db.alerts.push(alert);
    return alert;
  }

  const alertsOf = async (user: string, locationId: string) =>
    LocationDetailSchema.parse(await (await call(user, "GET", `/locations/${locationId}`)).json())
      .alerts;

  it("shows a location's alerts to its members, with what each rests on", async () => {
    const { location, query } = await seed();
    const alert = raise(location.id, query.id);

    const alerts = await alertsOf(alice, location.id);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      id: alert.id,
      kind: "drop",
      surface: "chatgpt",
      tracked_query_id: query.id,
      facts: { prompt: "best pizza in Raleigh", missed: 3, checks_before: 4, named_before: 4 },
      since: "2026-10-05T09:00:00Z",
    });
    // What the database keeps to tell one thing from another is not sent.
    expect(alerts[0]).not.toHaveProperty("subject");
    expect((await call(bob, "GET", `/locations/${location.id}`)).status).toBe(404);
  });

  it("leaves out an alert that was cleared, dismissed, or raised by the other kind of scan", async () => {
    const { location, query } = await seed();
    raise(location.id, query.id, {
      cleared_at: "2026-10-08T09:00:00Z",
      clear_reason: "named_again",
    });
    raise(location.id, query.id, { dismissed_at: "2026-10-08T09:00:00Z" });
    raise(location.id, query.id, { sample_data: false });
    expect(await alertsOf(alice, location.id)).toEqual([]);
  });

  it("leaves out a drop on a prompt retired since the last scan", async () => {
    const { location, query } = await seed();
    raise(location.id, query.id);
    await call(alice, "PATCH", `/queries/${query.id}`, { is_active: false });
    expect(await alertsOf(alice, location.id)).toEqual([]);
  });

  it("shows a first sighting with what it was counted over, whatever became of its prompts", async () => {
    const { location, query } = await seed();
    const {
      tracked_query_id: _query,
      surface: _surface,
      facts: _facts,
      ...row
    } = raise(location.id, query.id);
    db.alerts.length = 0;
    const counted = { answers: 3, scans: 2, of_scans: 3 };
    db.alerts.push(
      {
        ...row,
        id: crypto.randomUUID(),
        kind: "competitor",
        subject: "oak and ember",
        facts: {
          name: "Oak & Ember",
          ...counted,
          places: [{ prompt: "best pizza in Raleigh", surfaces: ["chatgpt"] }],
          prompts: 1,
        },
      },
      {
        ...row,
        id: crypto.randomUUID(),
        kind: "site",
        subject: "raleighfood.example",
        facts: { host: "raleighfood.example", ...counted, named: 0, own: false, url: null },
      },
    );
    await call(alice, "PATCH", `/queries/${query.id}`, { is_active: false });

    const alerts = await alertsOf(alice, location.id);
    expect(alerts.map((alert) => [alert.kind, alert.facts])).toEqual([
      ["competitor", expect.objectContaining({ name: "Oak & Ember", prompts: 1 })],
      ["site", expect.objectContaining({ host: "raleighfood.example", named: 0 })],
    ]);
    // Neither is about one prompt on one surface, and neither says it is.
    expect(alerts[0]).not.toHaveProperty("tracked_query_id");
    expect(alerts[1]).not.toHaveProperty("surface");
  });

  it("lets a member dismiss one, and keeps who did and when", async () => {
    const { location, query } = await seed();
    db.emails.set(alice, "alice@example.com");
    const alert = raise(location.id, query.id);

    const response = await call(alice, "POST", `/alerts/${alert.id}/dismiss`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id: alert.id,
      dismissed_by_email: "alice@example.com",
    });
    expect(db.alerts[0]?.dismissed_at).not.toBeNull();
    expect(await alertsOf(alice, location.id)).toEqual([]);

    // Dismissing it again changes nothing.
    const at = db.alerts[0]?.dismissed_at;
    expect((await call(alice, "POST", `/alerts/${alert.id}/dismiss`)).status).toBe(200);
    expect(db.alerts[0]?.dismissed_at).toBe(at);
  });

  it("does not find an alert for anyone who is not a member, the operator included", async () => {
    const { location, query } = await seed();
    const alert = raise(location.id, query.id);
    db.operators.add(bob);

    expect((await call(bob, "POST", `/alerts/${alert.id}/dismiss`)).status).toBe(404);
    expect((await call(null, "POST", `/alerts/${alert.id}/dismiss`)).status).toBe(401);
    expect((await call(alice, "POST", `/alerts/${crypto.randomUUID()}/dismiss`)).status).toBe(404);
    expect(db.alerts[0]?.dismissed_at).toBeNull();
    // The operator reads a customer's alerts, as every other row, and changes none.
    expect(await alertsOf(bob, location.id)).toHaveLength(1);
  });
});

describe("the fix for a page with no structured business details", () => {
  const missing = {
    rule: "site:structured_data",
    title: "No structured details",
    detail: "Detail",
  };

  /**
   * Runs one scan of two answers, of which `cited` cited the business's own website. `found`
   * says whether the on-page check found structured details on the page.
   */
  async function scanOnce(locationId: string, queryId: string, cited: number, found = false) {
    const worker = memoryStore(db, null);
    const scan = await worker.createScan(locationId, "scheduled", null);
    await worker.markScanRunning(scan.id, true);
    await worker.completeScan(scan.id, {
      score: 0,
      results: (["chatgpt", "claude"] as const).map((surface, index) => ({
        tracked_query_id: queryId,
        surface,
        mentioned: index < cited,
        position: null,
        competitors: [],
        cited_urls: [index < cited ? "https://joes.example/menu" : "https://www.yelp.com/biz/x"],
        answer_excerpt: null,
        phones: [],
      })),
      recommendations: found ? [] : [missing],
    });
  }
  const fixOf = async (user: string, locationId: string) =>
    LocationDetailSchema.parse(await (await call(user, "GET", `/locations/${locationId}`)).json())
      .details_fix;
  /** A location with a website, which is what its own citations are told by. */
  async function seedWithSite() {
    const scene = await seed();
    for (const location of db.locations) location.website = "https://joes.example";
    return scene;
  }

  it("is nothing until the on-page check has found the details missing", async () => {
    const { location, query } = await seedWithSite();
    expect(await fixOf(alice, location.id)).toBeNull();
    await scanOnce(location.id, query.id, 0, true);
    expect(await fixOf(alice, location.id)).toBeNull();
  });

  it("stands unmarked once they are found missing, with nothing yet to compare", async () => {
    const { location, query } = await seedWithSite();
    await scanOnce(location.id, query.id, 0);
    expect(await fixOf(alice, location.id)).toEqual({
      id: db.recommendations[0]?.id,
      acted_at: null,
      acted_by_action: null,
      checked_since: false,
      before: null,
      since: null,
    });
  });

  it("lets a member mark it done, and sets the answers before beside the answers since", async () => {
    const { location, query } = await seedWithSite();
    await scanOnce(location.id, query.id, 0);
    await scanOnce(location.id, query.id, 1);
    const fix = await fixOf(alice, location.id);
    if (!fix) throw new Error("no fix");

    expect((await call(bob, "PATCH", `/recommendations/${fix.id}`, { acted: true })).status).toBe(
      404,
    );
    expect((await call(alice, "PATCH", `/recommendations/${fix.id}`, { acted: true })).status).toBe(
      200,
    );
    // Four answers before the mark, one of which cited the website. No scan has looked since.
    expect(await fixOf(alice, location.id)).toMatchObject({
      id: fix.id,
      checked_since: false,
      before: { answers: 4, cited: 1 },
      since: { answers: 0, cited: 0 },
    });

    // A scan since that still finds no details on the page: it has looked, and says so.
    await scanOnce(location.id, query.id, 2);
    expect(await fixOf(alice, location.id)).toMatchObject({
      checked_since: true,
      before: { answers: 4, cited: 1 },
      since: { answers: 2, cited: 2 },
    });

    // Then one that finds them. The mark and the counts stay where they were put.
    await scanOnce(location.id, query.id, 1, true);
    const after = await fixOf(alice, location.id);
    expect(after).toMatchObject({
      id: fix.id,
      checked_since: true,
      before: { answers: 4, cited: 1 },
      since: { answers: 4, cited: 3 },
    });
    expect(after?.acted_at).not.toBeNull();
  });

  it("lets the mark be taken back, and compares nothing without one", async () => {
    const { location, query } = await seedWithSite();
    await scanOnce(location.id, query.id, 1);
    const fix = await fixOf(alice, location.id);
    await call(alice, "PATCH", `/recommendations/${fix?.id}`, { acted: true });
    await call(alice, "PATCH", `/recommendations/${fix?.id}`, { acted: false });
    expect(await fixOf(alice, location.id)).toMatchObject({
      acted_at: null,
      checked_since: false,
      before: null,
      since: null,
    });
  });

  it("is shown to the operator reading through, who cannot mark it", async () => {
    const { location, query } = await seedWithSite();
    await scanOnce(location.id, query.id, 0);
    db.operators.add(bob);
    const fix = await fixOf(bob, location.id);
    expect(fix).toMatchObject({ acted_at: null });
    expect((await call(bob, "PATCH", `/recommendations/${fix?.id}`, { acted: true })).status).toBe(
      404,
    );
  });
});

describe("tasks", () => {
  const yelp = { rule: "source:yelp.com", title: "Check your listing", detail: "Detail" };

  /** Runs one scan whose single answer cited yelp.com, and named the business or did not. */
  async function scanOnce(locationId: string, queryId: string, mentioned: boolean, fires = true) {
    const worker = memoryStore(db, null);
    const scan = await worker.createScan(locationId, "scheduled", null);
    await worker.markScanRunning(scan.id, true);
    await worker.completeScan(scan.id, {
      score: 0,
      results: [
        {
          tracked_query_id: queryId,
          surface: "chatgpt",
          mentioned,
          position: null,
          competitors: [],
          cited_urls: ["https://www.yelp.com/biz/somewhere"],
          answer_excerpt: null,
          phones: [],
        },
      ],
      recommendations: fires ? [yelp] : [],
    });
  }
  const tasksOf = async (locationId: string) =>
    LocationDetailSchema.parse(await (await call(alice, "GET", `/locations/${locationId}`)).json())
      .tasks;

  it("gives a task for a source the answers read without naming the business", async () => {
    const { location, query } = await seed();
    await scanOnce(location.id, query.id, false);
    await scanOnce(location.id, query.id, false);

    const [task] = await tasksOf(location.id);
    expect(task).toMatchObject({
      host: "yelp.com",
      kind: "reviews_unasked",
      url: "https://www.yelp.com/biz/somewhere",
      open: true,
      acted_at: null,
      before: null,
      since: null,
    });
  });

  it("lets a member mark it done, and shows the scans before beside the scans since", async () => {
    const { location, query } = await seed();
    await scanOnce(location.id, query.id, false);
    await scanOnce(location.id, query.id, false);
    const [task] = await tasksOf(location.id);
    if (!task) throw new Error("no task");

    expect((await call(bob, "PATCH", `/recommendations/${task.id}`, { acted: true })).status).toBe(
      404,
    );
    expect((await call(alice, "PATCH", `/recommendations/${task.id}`, {})).status).toBe(422);
    const marked = await call(alice, "PATCH", `/recommendations/${task.id}`, { acted: true });
    expect(marked.status).toBe(200);
    expect(await tasksOf(location.id)).toMatchObject([
      { before: { answers: 2, named: 0 }, since: { answers: 0, named: 0 } },
    ]);

    // Later scans leave the mark where it was put, whether the rule still fires or has stopped.
    await scanOnce(location.id, query.id, false);
    await scanOnce(location.id, query.id, true, false);
    const [after] = await tasksOf(location.id);
    expect(after).toMatchObject({
      id: task.id,
      open: false,
      before: { answers: 2, named: 0 },
      since: { answers: 2, named: 1 },
    });
    expect(after?.acted_at).not.toBeNull();
  });

  it("lets the mark be taken back", async () => {
    const { location, query } = await seed();
    await scanOnce(location.id, query.id, false);
    const [task] = await tasksOf(location.id);
    if (!task) throw new Error("no task");

    await call(alice, "PATCH", `/recommendations/${task.id}`, { acted: true });
    const undone = await call(alice, "PATCH", `/recommendations/${task.id}`, { acted: false });
    expect(undone.status).toBe(200);
    expect(await tasksOf(location.id)).toMatchObject([
      { acted_at: null, before: null, since: null },
    ]);
  });

  it("carries what the latest scan's cited-page check found, on a directory task only", async () => {
    const { location, query } = await seed();
    const shown: CitedPage = {
      host: "yellowpages.com",
      url: "https://www.yellowpages.com/raleigh/joes",
      not_read: null,
      status: 200,
      names_business: true,
      phone: { found: "differs", shown: "+19195550199" },
      address: "matches",
    };
    const scanWith = async (cited_pages: CitedPage[] | null) => {
      const worker = memoryStore(db, null);
      const scan = await worker.createScan(location.id, "scheduled", null);
      await worker.markScanRunning(scan.id, false);
      await worker.completeScan(scan.id, {
        score: 0,
        results: [
          {
            tracked_query_id: query.id,
            surface: "chatgpt",
            mentioned: false,
            position: null,
            competitors: [],
            cited_urls: [
              "https://www.yelp.com/biz/somewhere",
              "https://www.yellowpages.com/raleigh/joes",
            ],
            answer_excerpt: null,
            phones: [],
          },
        ],
        recommendations: [
          yelp,
          { rule: "source:yellowpages.com", title: "Check your listing", detail: "Detail" },
        ],
        cited_pages,
      });
    };

    await scanWith([shown]);
    const tasks = await tasksOf(location.id);
    expect(tasks.find((task) => task.host === "yellowpages.com")?.cited_page).toEqual(shown);
    expect(tasks.find((task) => task.host === "yelp.com")?.cited_page).toBeNull();
    expect((await call(bob, "GET", `/locations/${location.id}`)).status).toBe(404);

    // A later scan that did not look leaves the latest that did.
    await scanWith(null);
    const later = await tasksOf(location.id);
    expect(later.find((task) => task.host === "yellowpages.com")?.cited_page).toEqual(shown);
    // One that looked and had nothing to read leaves nothing to show.
    await scanWith([]);
    const after = await tasksOf(location.id);
    expect(after.find((task) => task.host === "yellowpages.com")?.cited_page).toBeNull();
  });

  it("has none for a dismissed recommendation", async () => {
    const { location, query } = await seed();
    await scanOnce(location.id, query.id, false);
    const [task] = await tasksOf(location.id);
    if (!task) throw new Error("no task");

    await call(alice, "PATCH", `/recommendations/${task.id}`, { status: "dismissed" });
    expect(await tasksOf(location.id)).toEqual([]);
  });
});

describe("the operator's plans", () => {
  const settings = {
    name: "Standard",
    on_sale: true,
    max_queries_per_location: 10,
    assistants: 2,
    scan_every_days: 2,
    max_manual_scans_per_month: 10,
    emails_report: true,
    allowances: {},
  };

  /** Alice's organization on Standard with a location and a prompt, and Bob as the operator. */
  async function onStandard() {
    db.plans.push(plan("free", 0), plan("standard", 2, { ...settings, name: "standard" }));
    const seeded = await seed();
    await memoryStore(db, null).applyPlan(seeded.organization.id, "standard");
    db.operators.add(bob);
    return seeded;
  }

  it("lists every plan with who is on it, for the operator alone", async () => {
    const { organization } = await onStandard();
    db.plans.push(plan("retired", 9, { on_sale: false }));
    db.subscriptions.set(organization.id, {
      stripe_customer_id: "cus_1",
      stripe_subscription_id: "sub_1",
      status: "active",
    });
    expect((await call(alice, "GET", "/operator/plans")).status).toBe(404);

    const plans = OperatorPlanSchema.array().parse(
      await (await call(bob, "GET", "/operator/plans")).json(),
    );
    expect(plans.map((row) => [row.key, row.organizations, row.subscribers])).toEqual([
      ["free", 0, 0],
      ["standard", 1, 1],
      ["retired", 0, 0],
    ]);
  });

  it("changes what a plan allows, for every organization on it at once", async () => {
    const { organization } = await onStandard();
    const response = await call(bob, "PUT", "/operator/plans/standard", {
      ...settings,
      name: "  Standard  ",
      max_queries_per_location: 12,
      scan_every_days: 1,
      emails_report: false,
    });
    expect(response.status).toBe(200);
    expect(PlanSchema.parse(await response.json())).toMatchObject({
      name: "Standard",
      max_queries_per_location: 12,
      scan_every_days: 1,
    });
    expect(db.organizations.find((o) => o.id === organization.id)).toMatchObject({
      plan_key: "standard",
      max_queries_per_location: 12,
      scan_every_days: 1,
      emails_report: false,
    });
  });

  it("leaves an organization whose limits were set by hand as it is", async () => {
    const { organization } = await onStandard();
    await memoryStore(db, bob).setOrganizationLimits(organization.id, {
      max_locations: 40,
      max_queries_per_location: 40,
      max_manual_scans_per_month: 40,
      scan_every_days: 1,
      allowances: {},
    });
    await call(bob, "PUT", "/operator/plans/standard", {
      ...settings,
      max_queries_per_location: 1,
    });
    expect(db.organizations.find((o) => o.id === organization.id)).toMatchObject({
      plan_key: null,
      max_queries_per_location: 40,
    });
  });

  it("keeps the free plan on sale, since every new organization starts on it", async () => {
    await onStandard();
    const response = await call(bob, "PUT", "/operator/plans/free", {
      ...settings,
      name: "Free",
      on_sale: false,
    });
    expect(response.status).toBe(409);
    expect(await errorCode(response)).toBe("limit_reached");
    expect(db.plans.find((row) => row.key === "free")).toMatchObject({ on_sale: true });
    // Everything else about it can still be changed.
    const renamed = await call(bob, "PUT", "/operator/plans/free", { ...settings, name: "Free" });
    expect(renamed.status).toBe(200);
  });

  it("says who lowering a limit would reach, and changes nothing by asking", async () => {
    const { organization } = await onStandard();
    const impact = async (max_queries_per_location: number) =>
      PlanImpactSchema.parse(
        await (
          await call(bob, "POST", "/operator/plans/standard/impact", {
            ...settings,
            max_queries_per_location,
          })
        ).json(),
      );
    expect(await impact(0)).toEqual({ organizations: 1, prompts_set_aside: 1 });
    expect(await impact(1)).toEqual({ organizations: 1, prompts_set_aside: 0 });
    expect(db.organizations.find((o) => o.id === organization.id)?.max_queries_per_location).toBe(
      10,
    );
  });

  it("refuses values a plan cannot have, a plan that does not exist, and everyone but the operator", async () => {
    await onStandard();
    for (const bad of [
      { name: " " },
      { assistants: 3 },
      { assistants: 0 },
      { scan_every_days: 0 },
      { max_queries_per_location: -1 },
      { on_sale: "yes" },
    ]) {
      const response = await call(bob, "PUT", "/operator/plans/standard", { ...settings, ...bad });
      expect(response.status, JSON.stringify(bad)).toBe(422);
    }
    expect((await call(bob, "PUT", "/operator/plans/nonesuch", settings)).status).toBe(404);
    expect((await call(bob, "PUT", "/operator/plans/Not%20A%20Key", settings)).status).toBe(404);
    for (const path of ["/operator/plans/standard", "/operator/plans/standard/impact"]) {
      const method = path.endsWith("impact") ? "POST" : "PUT";
      expect((await call(alice, method, path, settings)).status, path).toBe(404);
      expect((await call(null, method, path, settings)).status, path).toBe(401);
    }
    expect(db.plans.find((row) => row.key === "standard")?.name).toBe("standard");
  });
});
