import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import config from "../wrangler.jsonc?raw";
import { createMemoryDb, type MemoryDb, memoryStore } from "./memory-store";

/**
 * How often addresses past their deadline are deleted. The schedule itself runs, over the
 * in-memory store, because a deletion that only runs once a day would miss the promised minutes.
 */

let db: MemoryDb;
const failStaleScans = vi.fn(async () => 0);
vi.mock("../src/store/supabase", () => ({
  createAdminClient: () => null,
  createSupabaseStore: () => {
    const store = memoryStore(db, null);
    vi.spyOn(store, "failStaleScans").mockImplementation(failStaleScans);
    return store;
  },
}));
// Only the Worker's bundle holds the private tuning.
vi.mock("../src/tuning", () => ({
  activeTuning: { tuning: { chatgpt: {}, claude: {} }, source: "default" },
}));
const { default: worker } = await import("../src/index");

// Between two quarters of an hour, when nothing else runs.
const NOW = "2026-12-22T18:20:00.000Z";
const env = {
  PROVIDER_MODE: "mock",
  SCAN_QUEUE: { send: async () => {}, sendBatch: async () => {} },
} as unknown as Env;

beforeEach(() => {
  db = createMemoryDb();
  db.now = NOW;
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  failStaleScans.mockClear();
});

/** What the Worker does at `at`, woken by the sweep's own cron as wrangler.jsonc sets it. */
const [daily, sweep = ""] = JSON.parse(config.match(/"crons": (\[[^\]]*\])/)?.[1] ?? "[]");
const run = (at: string) => {
  db.now = at;
  return worker.scheduled?.({ cron: sweep, scheduledTime: Date.parse(at), noRetry: () => {} }, env);
};
const location = "10000000-0000-4000-8000-000000000001";

it("deletes an address past its deadline every five minutes, and logs only how many", async () => {
  expect([daily, sweep]).toEqual(["0 9 * * *", "*/5 * * * *"]);
  db.reviewAddresses.set("spent", { address: "jane@example.test", location, delete_at: NOW });
  db.reviewAddresses.set("held", {
    address: "sam@example.test",
    location,
    delete_at: "2026-12-22T18:20:00.001Z",
  });
  await run(NOW);
  expect(failStaleScans).not.toHaveBeenCalled();
  expect([...db.reviewAddresses.keys()]).toEqual(["held"]);
  const logged = vi.mocked(console.log).mock.calls.flat().join("\n");
  expect(logged).toContain("Deleted 1 addresses typed for a review request");
  expect(logged).not.toContain("example.test");
});

it("deletes the contacts no longer needed, and does its other work, every quarter of an hour", async () => {
  db.customerContacts.push({
    id: crypto.randomUUID(),
    organization_id: crypto.randomUUID(),
    location_id: location,
    sender_id: crypto.randomUUID(),
    address: "jane@example.org",
    masked: "j•••@example.org",
    job_day: "2026-12-01",
    status: "ready",
    sample_data: false,
    received_at: "2026-12-01T18:00:00.000Z",
  });
  await run("2026-12-22T18:40:00.000Z");
  expect(db.customerContacts).toHaveLength(1);
  expect(failStaleScans).not.toHaveBeenCalled();
  await run("2026-12-22T18:45:00.000Z");
  expect(db.customerContacts).toEqual([]);
  expect(failStaleScans).toHaveBeenCalledOnce();
  const logged = vi.mocked(console.log).mock.calls.flat().join("\n");
  expect(logged).toContain("Deleted 1 customer contacts no longer needed");
  expect(logged).not.toContain("example.org");
});
