import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * The moment a location's next scheduled scan runs (issues #382 and #402): the first daily run
 * still to come at which it is due, worked out by the same rule the schedule uses to pick the
 * locations it scans, so the two can't disagree.
 */

const migrationsDir = join(import.meta.dirname, "../../../supabase/migrations");
const shim = readFileSync(join(import.meta.dirname, "supabase-shim.sql"), "utf8");

const owner = "a0000000-0000-4000-8000-000000000001";

type Role = "anon" | "authenticated" | "service_role";

let db: PGlite;

async function as<T>(role: Role, userId: string | null, run: () => Promise<T>): Promise<T> {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? ""]);
  await db.exec(`set role ${role}`);
  try {
    return await run();
  } finally {
    await db.exec("reset role");
  }
}

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const [row] = await rows<T>(sql, params);
  if (!row) throw new Error(`No row: ${sql}`);
  return row;
}

/** The owner's organization, scanned every `every` days, with a location that has one prompt. */
async function locationOf(every = 7) {
  const { id: org } = await as("authenticated", owner, () =>
    one<{ id: string }>("select id from public.create_organization('Joe''s Pizza')"),
  );
  await db.query("update public.organizations set scan_every_days = $2 where id = $1", [
    org,
    every,
  ]);
  const { id: location } = await one<{ id: string }>(
    "insert into public.locations (organization_id, name, city) values ($1, 'Joe''s Pizza', 'Raleigh') returning id",
    [org],
  );
  await db.query(
    "insert into public.tracked_queries (location_id, kind, text) values ($1, 'ai_prompt', 'late night pizza')",
    [location],
  );
  return { org, location };
}

/** The day every reading below is taken on. */
const readingDay = "2026-12-03";
/** A moment on `day` at `time` UTC, as the readings below write it. */
const utc = (time: string, day = readingDay) => `${day} ${time}:00`;

/** What the owner reads, at the moment `at` (UTC), as the location's next scan. */
const nextScanAfter = (location: string, at: string) =>
  as("authenticated", owner, () =>
    one<{ next: string | null }>(
      `select (public.next_scan_after(l, $2::timestamp at time zone 'utc') at time zone 'utc')::text as next
       from public.locations l where l.id = $1`,
      [location, at],
    ),
  ).then((row) => row.next);

/** What the owner, or with `role` the worker, reads now as the location's next scan. */
const nextScanAt = (location: string, role: "authenticated" | "service_role" = "authenticated") =>
  as(role, role === "authenticated" ? owner : null, () =>
    one<{ next: string | null }>(
      "select public.next_scan_at(l)::text as next from public.locations l where l.id = $1",
      [location],
    ),
  ).then((row) => row.next);

/**
 * Sets the location's last scan so that it falls due at `due` (UTC): its last scan the interval
 * less 4 hours before then.
 */
const dueAt = (location: string, due: string, every = 7) =>
  db.query(
    `update public.locations
       set last_scanned_at = ($2::timestamp at time zone 'utc') - make_interval(days => $3::int) + interval '4 hours'
     where id = $1`,
    [location, due, every],
  );

describe("a location's next scan", () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(shim);
    for (const file of readdirSync(migrationsDir).sort()) {
      await db.exec(readFileSync(join(migrationsDir, file), "utf8"));
    }
    await db.query("insert into auth.users (id, email) values ($1, 'owner@example.com')", [owner]);
  });
  afterAll(async () => {
    await db.close();
  });
  beforeEach(async () => {
    await db.query("delete from public.organizations");
  });

  it("is today's run for a location never scanned, until the run's time", async () => {
    const { location } = await locationOf();
    expect(await nextScanAfter(location, utc("08:00"))).toBe(utc("09:00"));
    expect(await nextScanAfter(location, utc("08:59"))).toBe(utc("09:00"));
  });

  it("is tomorrow's run for a location never scanned, from the run's time on", async () => {
    const { location } = await locationOf();
    expect(await nextScanAfter(location, utc("09:00"))).toBe(utc("09:00", "2026-12-04"));
    expect(await nextScanAfter(location, utc("23:00"))).toBe(utc("09:00", "2026-12-04"));
  });

  it("is today's run for a location due before it, until the run's time", async () => {
    const { location } = await locationOf();
    await dueAt(location, utc("07:00"));
    expect(await nextScanAfter(location, utc("08:00"))).toBe(utc("09:00"));
  });

  it("is tomorrow's run for a location due before today's, once today's has passed", async () => {
    const { location } = await locationOf();
    await dueAt(location, utc("07:00"));
    expect(await nextScanAfter(location, utc("10:00"))).toBe(utc("09:00", "2026-12-04"));
  });

  it("is the run of the later day a location falls due on", async () => {
    const { location } = await locationOf();
    await dueAt(location, utc("08:59", "2026-12-06"));
    expect(await nextScanAfter(location, utc("08:00"))).toBe(utc("09:00", "2026-12-06"));
    expect(await nextScanAfter(location, utc("10:00"))).toBe(utc("09:00", "2026-12-06"));
  });

  it("is tomorrow's run for a location that falls due after today's", async () => {
    const { location } = await locationOf();
    await dueAt(location, utc("10:00"));
    expect(await nextScanAfter(location, utc("08:00"))).toBe(utc("09:00", "2026-12-04"));
    // Due at the very time of the run is not due before it.
    await dueAt(location, utc("09:00"));
    expect(await nextScanAfter(location, utc("08:00"))).toBe(utc("09:00", "2026-12-04"));
  });

  it("is never a run in the past", async () => {
    const { location } = await locationOf();
    await dueAt(location, utc("08:00", "2026-12-01"));
    expect(await nextScanAfter(location, utc("08:00"))).toBe(utc("09:00"));
    expect(await nextScanAfter(location, utc("10:00"))).toBe(utc("09:00", "2026-12-04"));
  });

  it("is read at the moment it is asked for", async () => {
    const { location } = await locationOf();
    const { next, now, time } = await as("authenticated", owner, () =>
      one<{ next: string; now: string; time: string }>(
        `select public.next_scan_at(l)::text as next, now()::text as now,
                (public.next_scan_at(l) at time zone 'utc')::time::text as time
         from public.locations l where l.id = $1`,
        [location],
      ),
    );
    // A location never scanned is taken by the first run still to come: after now, within a day.
    expect(time).toBe("09:00:00");
    expect(Date.parse(next)).toBeGreaterThan(Date.parse(now));
    expect(Date.parse(next) - Date.parse(now)).toBeLessThanOrEqual(24 * 3_600_000);
  });

  it("is null for a location paused by its plan", async () => {
    const { location } = await locationOf();
    await db.query("update public.locations set paused_by_plan = true where id = $1", [location]);
    expect(await nextScanAt(location)).toBeNull();
    expect(await nextScanAfter(location, utc("08:00"))).toBeNull();
  });

  it("is null for a location with no active prompt", async () => {
    const { location } = await locationOf();
    await db.query("update public.tracked_queries set is_active = false where location_id = $1", [
      location,
    ]);
    expect(await nextScanAt(location)).toBeNull();
  });

  it("is null for a location whose organization is closing", async () => {
    const { org, location } = await locationOf();
    // Read as the worker: the closing puts the organization out of its members' reach.
    await db.query("update public.organizations set closing_at = now() where id = $1", [org]);
    expect(await nextScanAt(location, "service_role")).toBeNull();
  });

  it("no longer has next_scan_on(), and keeps the rest of the rule", async () => {
    // Dropped (#403) once no deployed Worker selected it.
    const exists = (signature: string) =>
      one<{ found: boolean }>("select to_regprocedure($1) is not null as found", [
        `public.${signature}`,
      ]).then((row) => row.found);
    expect(await exists("next_scan_on(public.locations)")).toBe(false);
    for (const kept of [
      "next_scan_at(public.locations)",
      "next_scan_after(public.locations, timestamptz)",
      "location_due_at(public.locations)",
      "daily_scan_time()",
      "locations_due_for_scan(integer)",
    ]) {
      expect(await exists(kept), kept).toBe(true);
    }
  });

  it("runs at the time of the Worker's daily cron", async () => {
    const wrangler = readFileSync(
      join(import.meta.dirname, "../../../apps/api/wrangler.jsonc"),
      "utf8",
    );
    const crons = [...(wrangler.match(/"crons":\s*\[([^\]]*)\]/)?.[1] ?? "").matchAll(/"([^"]+)"/g)]
      .map((match) => match[1] ?? "")
      .filter((cron) => /^\d+ \d+ \* \* \*$/.test(cron));
    // One run a day, and only one.
    expect(crons).toHaveLength(1);
    const [minute, hour] = (crons[0] ?? "").split(" ").map(Number);
    const { run } = await one<{ run: string }>("select public.daily_scan_time()::text as run");
    expect(run).toBe(`${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00`);
  });
});

/** The migration that brought in the due rule, applied in the middle of the next test. */
const migration = "20261203000000_next_scan_on.sql";

describe("the locations due for a scan", () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(shim);
    for (const file of readdirSync(migrationsDir).sort()) {
      if (file >= migration) break;
      await db.exec(readFileSync(join(migrationsDir, file), "utf8"));
    }
  });
  afterAll(async () => {
    await db.close();
  });

  it("are the same set as before the due rule moved, with every migration since", async () => {
    const org = (every: number, closing = false) =>
      one<{ id: string }>(
        `insert into public.organizations (name, scan_every_days, closing_at, max_locations, max_queries_per_location)
         values ('Org', $1, case when $2 then now() end, 100, 100) returning id`,
        [every, closing],
      ).then((row) => row.id);
    /** A location last scanned `ago` before now (never, when null), with prompts as given. */
    const place = async (
      organization: string,
      ago: string | null,
      prompts: boolean[] = [true],
      paused = false,
    ) => {
      const { id } = await one<{ id: string }>(
        `insert into public.locations (organization_id, name, city, last_scanned_at, paused_by_plan)
         values ($1, 'Place', 'Raleigh', now() - $2::interval, $3) returning id`,
        [organization, ago, paused],
      );
      for (const [n, active] of prompts.entries()) {
        await db.query(
          "insert into public.tracked_queries (location_id, kind, text, is_active) values ($1, 'ai_prompt', $2, $3)",
          [id, `pizza ${n}`, active],
        );
      }
      return id;
    };
    const queued = (location: string, ago: string) =>
      db.query(
        "insert into public.scans (location_id, status, trigger, created_at) values ($1, 'queued', 'scheduled', now() - $2::interval)",
        [location, ago],
      );

    const weekly = await org(7);
    const daily = await org(1);
    const closing = await org(1, true);
    await place(weekly, null);
    await place(weekly, "1 day");
    await place(weekly, "6 days 21 hours");
    await place(weekly, "6 days 19 hours");
    await place(weekly, "30 days", [true], true);
    await place(weekly, null, []);
    await place(weekly, null, [false]);
    await place(weekly, "30 days", [false, true]);
    await queued(await place(weekly, "10 days"), "1 hour");
    await queued(await place(weekly, "10 days"), "7 hours");
    await place(daily, "21 hours");
    await place(daily, "19 hours");
    await place(closing, null);

    const due = async () =>
      (
        await as("service_role", null, () =>
          rows<{ id: string }>("select public.locations_due_for_scan(1000) as id"),
        )
      )
        .map((row) => row.id)
        .sort();
    const before = await due();
    // Five of the thirteen are due, so the set says something: the one never scanned, the one
    // past due, the one whose queued scan is over 6 hours old, the one with an active prompt
    // beside an inactive one, and the daily one past 20 hours.
    expect(before).toHaveLength(5);

    for (const file of readdirSync(migrationsDir).sort()) {
      if (file < migration) continue;
      await db.exec(readFileSync(join(migrationsDir, file), "utf8"));
    }
    expect(await due()).toEqual(before);
  });
});
