import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

/**
 * A new edition of what customers read (`customer_wording()`): an owner's approval of the edition
 * before it no longer counts, and their record of it stays.
 */

const MIGRATION = "20261226000000_customer_wording.sql";
const migrationsDir = join(import.meta.dirname, "../../../supabase/migrations");
const shim = readFileSync(join(import.meta.dirname, "supabase-shim.sql"), "utf8");
const owner = "a0000000-0000-4000-8000-000000000001";
const coOwner = "b0000000-0000-4000-8000-000000000002";
const operator = "e0000000-0000-4000-8000-000000000005";
/** The day these tests run on: the week after the earlier wording was approved. */
const TODAY = "2026-12-29T15:00:00.000Z";

let db: PGlite;

async function as<T>(role: string, userId: string | null, run: () => Promise<T>): Promise<T> {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? ""]);
  await db.exec(`set role ${role}`);
  try {
    return await run();
  } finally {
    await db.exec("reset role");
  }
}
async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const [row] = (await db.query<T>(sql, params)).rows;
  if (row === undefined) throw new Error(`No row: ${sql}`);
  return row;
}
async function migrate(wanted: (file: string) => boolean) {
  for (const file of readdirSync(migrationsDir).sort().filter(wanted))
    await db.exec(readFileSync(join(migrationsDir, file), "utf8"));
}

beforeAll(async () => {
  // Postgres takes the time from here too. On the real date, the agreement below runs out once it
  // is a year old.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(TODAY) });
  db = new PGlite();
  await db.exec(shim);
  await migrate((file) => file < MIGRATION);
  await db.query(
    `insert into auth.users (id,email) values
      ($1,'owner@example.com'),($2,'co@example.com'),($3,'operator@example.com')`,
    [owner, coOwner, operator],
  );
  await db.query("insert into public.platform_roles (user_id,role) values ($1,'operator')", [
    operator,
  ]);
});
afterAll(async () => {
  await db.close();
  vi.useRealTimers();
});

it("runs on the same day, whatever the date is", async () => {
  const { now } = await one<{ now: Date }>("select now() as now");
  expect(now.toISOString()).toBe(TODAY);
});

it("asks an owner who approved the earlier wording to approve the new one, and keeps the rest", async () => {
  const { id: org } = await one<{ id: string }>(
    "insert into public.organizations (name,created_by,is_test) values ('Pizza',$1,true) returning id",
    [owner],
  );
  await db.query(
    "insert into public.memberships (organization_id,user_id,role) values ($1,$2,'owner'),($1,$3,'owner')",
    [org, owner, coOwner],
  );
  const { id: location } = await one<{ id: string }>(
    `insert into public.locations
       (organization_id,name,city,region,country_code,time_zone,primary_category)
     values ($1,'Joe''s Pizza','Raleigh','NC','US','America/New_York','Pizza restaurant') returning id`,
    [org],
  );
  await db.query(
    "insert into public.listings (location_id,site,url) values ($1,'google.com','https://g.page/r/joes/review')",
    [location],
  );
  const decide = (decision: object | null) =>
    as("authenticated", operator, () =>
      one<{ value: { revision: string } }>("select public.business_review($1,$2) as value", [
        location,
        decision && JSON.stringify(decision),
      ]),
    ).then((row) => row.value.revision);
  await decide({
    revision: await decide(null),
    outcome: "verify",
    business_ref: "NC-99812",
    legal_name: "Sample Pizza LLC",
    control: "listing",
    business_email: "office@example.com",
    reply_email: "reply@example.com",
    postal_address: "1 Example Road, Raleigh NC 27601",
    all_owners_confirmed: true,
    authority_confirmed: true,
    address_authorized: true,
    mailboxes_confirmed: true,
    identity_confirmed: true,
  });
  const { id: review } = await one<{ id: string }>(
    "select id from public.business_reviews where location_id=$1 and current_review",
    [location],
  );
  // One owner finished the setup last week. The other has yet to accept the agreement.
  await db.query(
    `insert into public.merchant_setups
       (review_id,owner_id,version,confirmed_at,destination_at,accepted_at,previewed_at,tested_at,email_wording)
     values ($1,$2,'2026-12-17','2026-12-18T15:00Z','2026-12-18T15:01Z','2026-12-18T15:02Z',
       '2026-12-22T15:00Z','2026-12-22T15:01Z','2026-12-21'),
       ($1,$3,'2026-12-17','2026-12-19T15:00Z','2026-12-19T15:01Z',null,null,null,null)`,
    [review, owner, coOwner],
  );

  const setup = (user: string, change?: object) =>
    as("authenticated", user, () =>
      one<{ value: Record<string, unknown> | null }>(
        "select public.merchant_email_setup($1,$2) as value",
        [
          location,
          change ? JSON.stringify({ review_id: review, version: "2026-12-17", ...change }) : null,
        ],
      ),
    ).then((row) => row.value);
  const renewal = (user: string | null) =>
    as(user ? "authenticated" : "service_role", user, () =>
      one<{ state: string }>("select public.merchant_renewal($1)->>'state' as state", [location]),
    ).then((row) => row.state);
  const agreed = Date.parse("2026-12-18T15:02:00Z");
  expect(await renewal(null)).toBe("current");

  await migrate((file) => file >= MIGRATION);

  // No offer, approval or handoff goes on with the earlier approval: each asks for `current`.
  expect(await renewal(null)).toBe("setup");
  const now = await setup(owner);
  expect(now).toMatchObject({ step: "preview", tested_at: null });
  expect(Date.parse(String(now?.accepted_at))).toBe(agreed);
  expect(await setup(coOwner)).toMatchObject({ step: "agreement", accepted_at: null });

  // The page an owner had open before the change cannot approve wording it never showed.
  const approve = { step: "preview", approved: true };
  expect(await setup(owner, { ...approve, wording: "2026-12-21" })).toBeNull();
  expect(await setup(owner, { ...approve, wording: "2026-12-26" })).toMatchObject({ step: "test" });
  expect(await setup(owner, { step: "test", code: "482615" })).toMatchObject({ step: "pending" });
  expect(await renewal(null)).toBe("current");

  // What they approved before, and when, is still on record.
  const kept = await one<{ previewed_at: Date; accepted_at: Date }>(
    "select previewed_at,accepted_at from public.merchant_setups where email_wording='2026-12-21'",
  );
  expect(kept.previewed_at.getTime()).toBe(Date.parse("2026-12-22T15:00:00Z"));
  expect(kept.accepted_at.getTime()).toBe(agreed);
  // Only an approval is archived, not the setup of an owner who had given none.
  const archived = await db.query(
    "select owner_id from public.merchant_setups where version='2026-12-17/2026-12-21'",
  );
  expect(archived.rows).toEqual([{ owner_id: owner }]);

  // No caller can read the edition for itself.
  for (const role of ["anon", "authenticated", "service_role"])
    await expect(
      as(role, owner, () => db.query("select public.customer_wording()")),
    ).rejects.toThrow(/permission denied/);
});
