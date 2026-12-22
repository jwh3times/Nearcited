import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

/**
 * Opting out of review requests, and stopping at a bounce or a complaint (issue #293, part of
 * #146). A customer's opt-out holds for every location of the organization they opted out of and
 * for no other; an address that bounced hard or complained is asked by no organization again.
 * Both are kept only as the keyed fingerprint of the address, and only the worker records them.
 * Every migration runs first.
 */

const migrationsDir = join(import.meta.dirname, "../../../supabase/migrations");
const shim = readFileSync(join(import.meta.dirname, "supabase-shim.sql"), "utf8");

const owner = "a0000000-0000-4000-8000-000000000001";
const stranger = "b0000000-0000-4000-8000-000000000002";
const member = "c0000000-0000-4000-8000-000000000003";
const operator = "e0000000-0000-4000-8000-000000000005";

const ZONE = "America/New_York";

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
  if (row === undefined) throw new Error(`No row: ${sql}`);
  return row;
}

async function provision(key: string) {
  await db.query(
    `insert into public.review_stop_config(digest) values (encode(sha256(convert_to($1,'UTF8')),'hex'))
     on conflict (singleton) do update set digest=excluded.digest`,
    [key],
  );
}

/** An organization of `by`'s on a plan that includes review requests. */
async function organizationOf(name: string, by: string) {
  const { id: org } = await one<{ id: string }>(
    "insert into public.organizations (name, created_by) values ($1, $2) returning id",
    [name, by],
  );
  await db.query(
    "insert into public.memberships (organization_id, user_id, role) values ($1, $2, 'owner')",
    [org, by],
  );
  await db.query("select public.apply_plan($1, 'pro', 6)", [org]);
  await db.query(
    `update public.organizations
     set allowances = allowances || '{"review_requests": 100}'::jsonb where id = $1`,
    [org],
  );
  return org;
}

/** A location of `org`'s with review requests on. */
async function askingLocation(org: string, by: string, name: string) {
  const { id: location } = await one<{ id: string }>(
    `insert into public.locations (organization_id, name, city, time_zone, primary_category)
     values ($1, $2, 'Raleigh', $3, 'Pizza restaurant') returning id`,
    [org, name, ZONE],
  );
  await db.query(
    "insert into public.listings (location_id, site, url) values ($1, 'google.com', 'https://g.page/r/x/review')",
    [location],
  );
  const connection = crypto.randomUUID();
  await as("authenticated", by, () =>
    db.query("select 1 from public.turn_on_review_requests($1, $2, 'google.com', $3, true)", [
      location,
      connection,
      "owner@example.com",
    ]),
  );
  return connection;
}

/** A ready contact of `connection`'s for a job today. Its ID. */
async function contactOf(connection: string, customer: string) {
  await as("service_role", null, () =>
    db.query(
      "select public.receive_receipt($1, 'orders@square.example', $2, (now() at time zone $3)::date)",
      [connection, customer, ZONE],
    ),
  );
  await db.query("update public.receipt_senders set status = 'confirmed'");
  await db.query("update public.customer_contacts set status = 'ready'");
  const { id } = await one<{ id: string }>(
    `select c.id from public.customer_contacts c
     join public.review_request_settings s on s.location_id = c.location_id
     where c.address = $1 and s.connection_id = $2 and c.status = 'ready'`,
    [customer, connection],
  );
  return id;
}

/** What the worker's proposing makes of one contact. */
const propose = (contact: string, fingerprint: string) =>
  as("service_role", null, () =>
    one<{ outcome: string }>(
      "select public.propose_review_request($1, $2, 'Ask a customer for a review', 'The wording') as outcome",
      [contact, fingerprint],
    ),
  ).then((row) => row.outcome);

const record = (org: string, fingerprint: string) =>
  as("service_role", null, () =>
    one<{ opted_out: boolean }>("select opted_out from public.asking_record($1, $2)", [
      org,
      fingerprint,
    ]),
  ).then((row) => row.opted_out);

const optOut = (org: string, fingerprint: string) =>
  as("service_role", null, () =>
    db.query("select public.opt_out_address($1, $2)", [org, fingerprint]),
  );

const stop = (fingerprint: string, reason: string) =>
  as("service_role", null, () =>
    db.query("select public.stop_address($1, $2)", [fingerprint, reason]),
  );

describe("opting out, and stopping at a bounce or a complaint", () => {
  let org: string;
  let north: string;
  let south: string;
  let other: string;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(shim);
    for (const file of readdirSync(migrationsDir).sort()) {
      await db.exec(readFileSync(join(migrationsDir, file), "utf8"));
    }
    await db.query(
      `insert into auth.users (id, email) values
        ($1, 'owner@example.com'), ($2, 'stranger@example.com'), ($3, 'member@example.com'),
        ($4, 'operator@example.com')`,
      [owner, stranger, member, operator],
    );
    await db.query("insert into public.platform_roles (user_id, role) values ($1, 'operator')", [
      operator,
    ]);
    org = await organizationOf("Raleigh Pizza Group", owner);
    await db.query(
      "insert into public.memberships (organization_id, user_id, role) values ($1, $2, 'member')",
      [org, member],
    );
    north = await askingLocation(org, owner, "Joe's Pizza North");
    south = await askingLocation(org, owner, "Joe's Pizza South");
    other = await askingLocation(await organizationOf("Durham Tacos", stranger), stranger, "Tacos");
  });
  afterEach(async () => {
    await db.exec("delete from public.review_stop_config; reset app.review_stop_digest");
  });
  afterAll(async () => {
    await db.close();
  });

  it("stops proposals at every location of the organization opted out of, and at no other", async () => {
    await optOut(org, "f-out");
    // Opting out twice, from two emails, is the same as once.
    await optOut(org, "f-out");
    expect(await record(org, "f-out")).toBe(true);

    for (const shop of [north, south]) {
      const contact = await contactOf(shop, "out@example.org");
      expect(await propose(contact, "f-out")).toBe("opted_out");
      expect(await rows("select 1 from public.customer_contacts where id = $1", [contact])).toEqual(
        [],
      );
    }
    expect(await propose(await contactOf(other, "out@example.org"), "f-out")).toBe("proposed");
  });

  it("ignores a session setting when the owner has not provisioned a review stop digest", async () => {
    const key = "x".repeat(64);
    const message = { stopped: { fingerprint: "b".repeat(64), reason: "bounce" } };
    await as("anon", null, async () => {
      await db.query(
        "select set_config('app.review_stop_digest',encode(sha256(convert_to($1,'UTF8')),'hex'),false)",
        [key],
      );
      await expect(
        db.query("select public.record_review_stop($1,$2)", [key, JSON.stringify(message)]),
      ).rejects.toThrow(/denied/);
    });
  });

  it("protects withdrawal records and requires a separate capability for signed stops", async () => {
    const org = await organizationOf("Test shop", owner);
    const key = "s".repeat(32);
    const message = { opt_out: { organization_id: org, fingerprint: "f".repeat(64) } };
    const write = (secret: string) =>
      as("anon", null, () =>
        db.query("select public.record_review_stop($1,$2)", [secret, JSON.stringify(message)]),
      );
    await expect(write(key)).rejects.toThrow(/denied/);
    await provision(key);
    await db.exec(
      readFileSync(join(migrationsDir, "20261220010000_review_stop_config.sql"), "utf8"),
    );
    await expect(write("x".repeat(64))).rejects.toThrow(/denied/);
    await write(key);
    await write(key);
    await provision("s".repeat(31));
    await expect(write("s".repeat(31))).rejects.toThrow(/denied/);
    await provision("r".repeat(64));
    await expect(write(key)).rejects.toThrow(/denied/);
    await write("r".repeat(64));
    expect(
      await rows("select fingerprint from public.opted_out_addresses where organization_id=$1", [
        org,
      ]),
    ).toEqual([{ fingerprint: "f".repeat(64) }]);
    for (const table of ["review_mail_choices", "business_review_stops"])
      await expect(
        as("authenticated", stranger, () => rows("select * from public." + table)),
      ).rejects.toThrow(/permission denied/);
  });

  it("relays a durable sample stop only to its verified merchant and never reopens completion", async () => {
    const key = "s".repeat(64);
    const secret = "x".repeat(64);
    const receipt = crypto.randomUUID();
    const customer = crypto.randomUUID();
    const shop = await organizationOf("Sample", owner);
    await provision(key);
    await db.query(
      `insert into public.review_mail_choices(receipt,invitation,organization_id,business_key,fingerprint)
      values ($1,gen_random_uuid(),$2,sha256(uuid_send($2)),repeat('e',64))`,
      [receipt, shop],
    );
    const status = (submit = false, capability = key) =>
      as("anon", null, () =>
        rows("select public.marketing_choice($1,$2,$3) as state", [capability, receipt, submit]),
      );
    expect(await status()).toEqual([{ state: "unavailable" }]);
    await expect(status(false, "w".repeat(64))).rejects.toThrow(/denied/);
    for (const table of ["marketing_routes", "marketing_stops"])
      await expect(
        as("authenticated", stranger, () => rows("select * from public." + table)),
      ).rejects.toThrow(/permission denied/);
    await db.query(
      `insert into public.marketing_routes(business_key,digest,verified_at,completion_window)
      values (sha256(uuid_send($1)),sha256(convert_to($2,'UTF8')),now(),interval '1 hour'),
      (sha256(uuid_send($3)),sha256(convert_to($4,'UTF8')),now(),interval '1 hour')`,
      [shop, secret, org, "y".repeat(64)],
    );
    await db.query(
      `insert into public.marketing_stops(business_key,fingerprint,customer)
      values (sha256(uuid_send($1)),repeat('e',64),$2)`,
      [shop, customer],
    );
    expect(await status()).toEqual([{ state: "unavailable" }]);
    await db.query("update public.organizations set is_test=true where id=$1", [shop]);
    await db.query(
      "update public.marketing_routes set verified_at=null where business_key=sha256(uuid_send($1))",
      [shop],
    );
    expect(await status(true)).toEqual([{ state: "unavailable" }]);
    await db.query(
      "update public.marketing_routes set verified_at=now() where business_key=sha256(uuid_send($1))",
      [shop],
    );
    expect(await status()).toEqual([{ state: "available" }]);
    await expect(status(true)).rejects.toThrow(/local stop/);
    await as("anon", null, () =>
      db.query("select public.record_review_stop($1,$2)", [
        key,
        JSON.stringify({ choice: receipt, scope: "business" }),
      ]),
    );
    expect(await status(true)).toEqual([{ state: "pending" }]);
    const relay = async (step: string, id?: string, token = secret) =>
      as(
        "anon",
        null,
        async () =>
          (
            await rows<{ result: { stop: { id: string } | null } | null }>(
              "select public.marketing_relay($1,$2,$3) result",
              [key, token, JSON.stringify({ step, id })],
            )
          )[0]?.result,
      );
    const [job] = await rows<{ id: string }>(
      "select id from public.marketing_stops where customer=$1",
      [customer],
    );
    expect(await relay("completed", job?.id)).toBeNull();
    expect(await relay("pickup", undefined, "y".repeat(64))).toEqual({ stop: null });
    const delivery = await relay("pickup");
    expect(delivery).toEqual({ stop: { id: expect.any(String), customer } });
    const id = delivery?.stop?.id;
    expect(await relay("completed", id, "y".repeat(64))).toBeNull();
    expect(await relay("received", id)).toEqual({ stop: null });
    expect(await status(true)).toEqual([{ state: "pending" }]);
    expect(await relay("pickup")).toEqual(delivery);
    await relay("failed", id);
    expect(await status()).toEqual([{ state: "pending" }]);
    const localStop = () =>
      rows(
        "select 1 as stopped from public.business_review_stops where business_key=sha256(uuid_send($1)) and fingerprint=repeat('e',64)",
        [shop],
      );
    expect(await localStop()).toEqual([{ stopped: 1 }]);
    for (const step of ["completed", "completed", "failed", "received"]) {
      expect(await relay(step, id)).toEqual({ stop: null });
      expect(await status(true)).toEqual([{ state: "completed" }]);
    }
    expect(await relay("pickup")).toEqual({ stop: null });
    expect(await localStop()).toEqual([{ stopped: 1 }]);
  });

  it("keeps the single review stop digest inaccessible to every API role", async () => {
    await provision("d".repeat(64));
    await expect(
      db.query("insert into public.review_stop_config(digest) values(repeat('a',64))"),
    ).rejects.toThrow(/duplicate key/);
    for (const digest of ["a".repeat(63), "a".repeat(65), "G".repeat(64)]) {
      await expect(
        db.query("update public.review_stop_config set digest=$1", [digest]),
      ).rejects.toThrow(/check constraint/);
    }
    await expect(
      db.query(
        "insert into public.review_stop_config(singleton,digest) values(false,repeat('b',64))",
      ),
    ).rejects.toThrow(/check constraint/);
    expect(
      await rows(
        "select relrowsecurity from pg_class where oid='public.review_stop_config'::regclass",
      ),
    ).toEqual([{ relrowsecurity: true }]);
    for (const [role, id] of [
      ["anon", null],
      ["authenticated", stranger],
      ["authenticated", owner],
      ["authenticated", operator],
      ["service_role", null],
    ] as const) {
      for (const sql of [
        "select digest from public.review_stop_config",
        "update public.review_stop_config set digest=repeat('a',64)",
        "delete from public.review_stop_config",
        "insert into public.review_stop_config(digest) values(repeat('a',64))",
      ]) {
        await expect(as(role, id, () => db.query(sql))).rejects.toThrow(/permission denied/);
      }
    }
  });

  it.each([
    { reason: "an expired receipt", lifetime: "-1 day", sender: "a".repeat(64) },
    { reason: "a different sender", lifetime: "1 day", sender: "b".repeat(64) },
  ])("rejects a business stop from $reason without withdrawing", async ({ lifetime, sender }) => {
    const key = "k".repeat(64);
    await provision(key);
    const choice = crypto.randomUUID();
    await db.query(
      `insert into public.review_mail_choices
         (receipt, invitation, organization_id, business_key, fingerprint, expires_at)
       values ($1, gen_random_uuid(), $2, sha256(uuid_send($1)), repeat('a',64), now()+$3::interval)`,
      [choice, org, lifetime],
    );
    await expect(
      as("anon", null, () =>
        db.query("select public.record_review_stop($1,$2)", [
          key,
          JSON.stringify({ choice, scope: "business", sender }),
        ]),
      ),
    ).rejects.toThrow(/unavailable/);
    expect(
      await rows(
        `select c.cancelled_at, s.fingerprint as stopped
         from public.review_mail_choices c
         left join public.business_review_stops s using (business_key, fingerprint)
         where c.receipt=$1`,
        [choice],
      ),
    ).toEqual([{ cancelled_at: null, stopped: null }]);
  });

  it("restricts a signed business stop to that identity even inside a shared organization", async () => {
    const shop = await organizationOf("Shared", owner);
    const secret = "p".repeat(64);
    await provision(secret);
    const fp = "d".repeat(64);
    const receipts = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    for (const [i, id] of receipts.entries()) {
      await db.query(
        "insert into public.review_mail_choices(receipt,invitation,organization_id,business_key,fingerprint) values($1,gen_random_uuid(),$2,sha256(convert_to($3,'UTF8')),$4)",
        [id, shop, i === 2 ? "unrelated" : "same", fp],
      );
    }
    const stop = (choice: string, scope: string) =>
      as("anon", null, () =>
        db.query("select public.record_review_stop($1,$2)", [
          secret,
          JSON.stringify({ choice, scope }),
        ]),
      );
    const cancelled = () =>
      rows(
        "select receipt from public.review_mail_choices where fingerprint=$1 and cancelled_at is not null",
        [fp],
      );
    await stop(receipts[0] ?? "", "cancel");
    expect(await cancelled()).toEqual([{ receipt: receipts[0] }]);
    await stop(receipts[0] ?? "", "business");
    expect(await cancelled()).toHaveLength(2);
    expect(await cancelled()).not.toContainEqual({ receipt: receipts[2] });
    expect(
      await rows("select 1 from public.opted_out_addresses where organization_id=$1", [shop]),
    ).toEqual([]);
  });

  it("records nothing for an organization that is not there", async () => {
    await optOut(crypto.randomUUID(), "f-nobody");
    expect(
      await rows("select 1 from public.opted_out_addresses where fingerprint = 'f-nobody'"),
    ).toEqual([]);
  });

  it("stops proposals at every organization once an address bounced hard or complained", async () => {
    await stop("f-bounced", "bounce");
    await stop("f-complained", "complaint");
    await stop("f-bounced", "complaint");

    for (const [fingerprint, customer] of [
      ["f-bounced", "gone@example.org"],
      ["f-complained", "angry@example.org"],
    ] as const) {
      expect(await record(org, fingerprint)).toBe(true);
      for (const shop of [north, other]) {
        const contact = await contactOf(shop, customer);
        expect(await propose(contact, fingerprint)).toBe("stopped");
        expect(
          await rows("select 1 from public.customer_contacts where id = $1", [contact]),
        ).toEqual([]);
      }
    }
    await expect(stop("f-soft", "soft_bounce")).rejects.toThrow();
  });

  it("keeps the stopped addresses and both records from every API role, the operator included", async () => {
    for (const [role, user] of [
      ["authenticated", owner],
      ["authenticated", member],
      ["authenticated", operator],
      ["authenticated", stranger],
      ["anon", null],
    ] as const) {
      await expect(
        as(role, user, () => db.query("select * from public.stopped_addresses")),
        `${role} ${user}`,
      ).rejects.toThrow(/permission denied/);
      await expect(
        as(role, user, () => db.query("select public.opt_out_address($1, 'f')", [org])),
      ).rejects.toThrow(/permission denied/);
      await expect(
        as(role, user, () => db.query("select public.stop_address('f', 'bounce')")),
      ).rejects.toThrow(/permission denied/);
    }
  });
});
