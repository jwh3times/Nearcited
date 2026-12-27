import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * Deleting the address a customer verified for one simulated review request (ADR 0037): when it
 * goes, what stays, and that neither a returning business nor a restored database gets it back.
 * Every migration runs first, and each test is rolled back.
 */

const migrationsDir = join(import.meta.dirname, "../../../supabase/migrations");
const shim = readFileSync(join(import.meta.dirname, "supabase-shim.sql"), "utf8");
const owner = "a0000000-0000-4000-8000-000000000001";
const operator = "e0000000-0000-4000-8000-000000000005";
const STOP_KEY = "s".repeat(64);
const JANE = "a".repeat(64);
const SAM = "b".repeat(64);
const FORM = "https://g.page/r/joes/review";
// An address goes at local midnight, so the tests of its ten minutes need a zone nowhere near it.
// New York's is at 04:00 or 05:00 UTC, when Los Angeles still has hours to go.
const utcHour = new Date().getUTCHours();
const ZONE = utcHour >= 3 && utcHour <= 5 ? "America/Los_Angeles" : "America/New_York";

interface Shop {
  org: string;
  location: string;
}
interface Request {
  token: string;
  receipt: string;
  action: string;
}

let db: PGlite;
let joes: Shop;

async function as<T>(role: string, userId: string | null, run: () => Promise<T>): Promise<T> {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? ""]);
  await db.exec(`savepoint caller; set role ${role}`);
  try {
    return await run();
  } catch (error) {
    // A refusal aborts the test's transaction. Undo only this call.
    await db.exec("rollback to caller");
    throw error;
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
const worker = <T>(sql: string, params: unknown[] = []) =>
  as("service_role", null, () => one<{ value: T }>(`select ${sql} as value`, params)).then(
    (row) => row.value,
  );

/** A sample business that finished its setup, in an organization of its own. */
async function shopOf(name: string, key = "joes", zone = ZONE): Promise<Shop> {
  const { id: org } = await one<{ id: string }>(
    "insert into public.organizations (name,created_by,is_test) values ($1,$2,true) returning id",
    [name, owner],
  );
  await db.query(
    "insert into public.memberships (organization_id,user_id,role) values ($1,$2,'owner')",
    [org, owner],
  );
  await db.query("select public.apply_plan($1,'pro',6)", [org]);
  await db.query(
    `update public.organizations set allowances=allowances||'{"review_requests":100}' where id=$1`,
    [org],
  );
  return { org, location: await locationOf(org, key, zone) };
}
async function locationOf(org: string, key: string, zone = ZONE) {
  const { id } = await one<{ id: string }>(
    `insert into public.locations
       (organization_id,name,city,region,country_code,time_zone,primary_category)
     values ($1,'Joe''s Pizza','Raleigh','NC','US',$2,'Pizza restaurant') returning id`,
    [org, zone],
  );
  await db.query("insert into public.listings (location_id,site,url) values ($1,'google.com',$2)", [
    id,
    FORM,
  ]);
  await verify(org, id, key);
  return id;
}
/** The operator verifies the business, and its owner finishes the setup. */
async function verify(org: string, id: string, key = "joes") {
  const { id: review } = await one<{ id: string }>(
    `insert into public.business_reviews
       (organization_id,location_id,business_key,status,restricted,facts,evidence)
     values ($1,$2,sha256(convert_to($3,'UTF8')),'verified',false,'\\x00',$4) returning id`,
    [
      org,
      id,
      key,
      JSON.stringify({
        reply_email: "reply@example.com",
        postal_address: "1 Example Road, Raleigh NC 27601",
      }),
    ],
  );
  await db.query(
    `insert into public.merchant_setups
       (review_id,owner_id,version,destination_at,accepted_at,previewed_at,tested_at,email_wording)
     values ($1,$2,'2026-12-17',now(),now(),now(),now(),'2026-12-26')`,
    [review, owner],
  );
}

const place = (token: string, change: object) =>
  worker<boolean>("public.sample_review_place($1,$2)", [token, JSON.stringify(change)]);
const invite = (location: string) =>
  as("authenticated", owner, () =>
    one<{ token: string }>("select public.issue_review_link($1,gen_random_uuid()) as token", [
      location,
    ]),
  ).then((row) => row.token);

/** An invitation whose code went to `address`. */
async function asked(location: string, address: string, fingerprint: string) {
  const token = await invite(location);
  const receipt = crypto.randomUUID();
  expect(await place(token, { step: "prepare", receipt, fingerprint, address })).toBe(true);
  return { token, receipt };
}
const reserve = (token: string, receipt: string) =>
  place(token, {
    step: "reserve",
    receipt,
    address_key: "c".repeat(64),
    requested_at: new Date().toISOString(),
    consent_version: "2026-12-26",
  });
/** The same, once the customer entered their code. */
async function verified(
  location: string,
  address = "jane@example.test",
  fingerprint = JANE,
): Promise<Request> {
  const { token, receipt } = await asked(location, address, fingerprint);
  expect(await reserve(token, receipt)).toBe(true);
  const { action } = await one<{ action: string }>(
    "select action_id as action from public.review_links where token=$1",
    [token],
  );
  return { token, receipt, action };
}
/** The same, approved by the business and due. The clock stands `seconds` past its morning. */
async function due(location: string, seconds = 0, address?: string, fingerprint?: string) {
  const request = await verified(location, address, fingerprint);
  await as("authenticated", owner, () =>
    db.query("select public.approve_review_requests($1)", [location]),
  );
  await morning(request.token, seconds);
  return request;
}
const setClock = (instant: string) =>
  db.query("select set_config('test.clock',$1,true)", [instant]);
/** Moves the clock to `seconds` past the morning the request is due. */
async function morning(token: string, seconds: number) {
  const { at } = await one<{ at: string }>(
    "select (reserved_for+make_interval(secs=>$2))::text as at from public.review_links where token=$1",
    [token, seconds],
  );
  await setClock(at);
}
/** Moves the clock by `minutes` from the present. */
async function later(minutes: number) {
  const { at } = await one<{ at: string }>(
    "select (now()+make_interval(secs=>$1::float8*60))::text as at",
    [minutes],
  );
  await setClock(at);
}
async function handoff(action: string, response: string, attempt = 1) {
  const { at } = await one<{ at: string }>("select public.review_clock() as at");
  return worker<{ address: string | null; receipt: string; wording: string } | null>(
    "public.sample_review_message($1,$2)",
    [
      action,
      JSON.stringify({
        attempt,
        response,
        checked_at: at,
        activated: true,
        sender: true,
        unsubscribe: true,
        complaints: true,
        bounces: true,
      }),
    ],
  );
}
const sweep = () => worker<number>("public.drop_review_addresses()");
const addresses = () =>
  rows<{ address: string }>("select address from public.review_addresses order by address").then(
    (kept) => kept.map((row) => row.address),
  );
const outcomeOf = (request: Request) =>
  one("select status,lapse_reason from public.actions where id=$1", [request.action]);
const signedStop = (receipt: string, scope: string) =>
  as("anon", null, () =>
    db.query("select public.record_review_stop($1,$2)", [
      STOP_KEY,
      JSON.stringify({ choice: receipt, scope }),
    ]),
  );

beforeAll(async () => {
  db = new PGlite();
  await db.exec(shim);
  for (const file of readdirSync(migrationsDir).sort())
    await db.exec(readFileSync(join(migrationsDir, file), "utf8"));
  await db.query(
    "insert into auth.users (id,email) values ($1,'owner@example.com'),($2,'operator@example.com')",
    [owner, operator],
  );
  await db.query("insert into public.platform_roles (user_id,role) values ($1,'operator')", [
    operator,
  ]);
  await db.query(
    "insert into public.review_stop_config(digest) values (encode(sha256(convert_to($1,'UTF8')),'hex'))",
    [STOP_KEY],
  );
  // Only the simulation's clock moves. The present stays where the test's transaction began.
  await db.exec(`create or replace function public.review_clock() returns timestamptz
    language sql as $$ select coalesce(nullif(current_setting('test.clock',true),'')::timestamptz,now()) $$`);
});
beforeEach(async () => {
  await db.exec("begin");
  joes = await shopOf("Joe's group");
  return async () => {
    await db.exec("rollback");
  };
});
afterAll(async () => {
  await db.close();
});

describe("an address nobody has verified", () => {
  it("is deleted once its code can no longer be entered, ten minutes after it was asked for", async () => {
    const { token, receipt } = await asked(joes.location, "jane@example.test", JANE);
    await later(9);
    await sweep();
    expect(await addresses()).toEqual(["jane@example.test"]);
    await later(10);
    expect(await sweep()).toBe(1);
    expect(await addresses()).toEqual([]);
    expect(await reserve(token, receipt)).toBe(false);
  });

  it("is deleted at local midnight where that comes first", async () => {
    // A made-up zone where it is now five minutes to midnight.
    await db.exec("alter table public.locations drop constraint locations_time_zone_check");
    const { zone } = await one<{ zone: string }>(
      `select 'T' || case when s<0 then '-' else '+' end || to_char(make_interval(secs=>abs(s)),'HH24:MI:SS') as zone
       from (select extract(epoch from (now() at time zone 'UTC')::time - time '23:55')::int as s) x`,
    );
    const late = await shopOf("Late group", "late", zone);
    await asked(late.location, "late@example.test", JANE);
    await later(4);
    await sweep();
    expect(await addresses()).toEqual(["late@example.test"]);
    await later(5.1);
    await sweep();
    expect(await addresses()).toEqual([]);
  });

  it("is kept ten more minutes by a new code, and deleted at once with the last wrong one", async () => {
    const { token, receipt } = await asked(joes.location, "jane@example.test", JANE);
    // Its first code can no longer be entered, whether or not the sweep has run yet.
    await db.exec("update public.review_addresses set delete_at=now()");
    expect(await reserve(token, receipt)).toBe(false);
    const again = { step: "prepare", receipt, fingerprint: JANE, address: "jane@example.test" };
    expect(await place(token, again)).toBe(true);
    await later(9);
    await sweep();
    expect(await addresses()).toEqual(["jane@example.test"]);
    expect(await place(token, { step: "forget", receipt })).toBe(true);
    expect(await addresses()).toEqual([]);
    expect(await reserve(token, receipt)).toBe(false);
  });

  it("is refused where the Worker deployed before this one sends none", async () => {
    const token = await invite(joes.location);
    const receipt = crypto.randomUUID();
    expect(await place(token, { step: "prepare", receipt, fingerprint: JANE })).toBe(false);
    expect(await reserve(token, receipt)).toBe(true);
    expect(await addresses()).toEqual([]);
  });

  it("is refused without an error where it is not a made-up one, or is too long to be one", async () => {
    const token = await invite(joes.location);
    // The table would refuse these too, with an error that quotes the address to the log.
    for (const address of ["jane@example.com", `${"a".repeat(250)}@example.test`])
      expect(
        await place(token, {
          step: "prepare",
          receipt: crypto.randomUUID(),
          fingerprint: JANE,
          address,
        }),
      ).toBe(false);
    expect(await addresses()).toEqual([]);
  });

  it("is not deleted through another business's invitation", async () => {
    const { receipt } = await asked(joes.location, "jane@example.test", JANE);
    const other = await shopOf("Other group", "other");
    expect(await place(await invite(other.location), { step: "forget", receipt })).toBe(false);
    expect(await addresses()).toEqual(["jane@example.test"]);
  });

  it("is deleted when the customer cancels or stops, before they verify it", async () => {
    const first = await asked(joes.location, "jane@example.test", JANE);
    await asked(joes.location, "sam@example.test", SAM);
    await signedStop(first.receipt, "cancel");
    expect(await addresses()).toEqual(["sam@example.test"]);
    const second = await asked(joes.location, "jane@example.test", JANE);
    await signedStop(second.receipt, "business");
    expect(await addresses()).toEqual(["sam@example.test"]);
  });
});

describe("a verified address", () => {
  it("is kept for the request's morning, and handed over once with the row deleted", async () => {
    const request = await due(joes.location);
    expect(await sweep()).toBe(0);
    // A failed try keeps it for the next one, and says nothing of it.
    expect(await handoff(request.action, "temporary")).toMatchObject({ address: null });
    expect(await addresses()).toEqual(["jane@example.test"]);
    expect(await handoff(request.action, "accepted", 2)).toMatchObject({
      address: "jane@example.test",
      receipt: request.receipt,
    });
    // Accepted, not confirmed: the address is already gone.
    expect(await addresses()).toEqual([]);
    expect(await outcomeOf(request)).toEqual({ status: "done", lapse_reason: null });
    expect(await handoff(request.action, "accepted", 3)).toBeNull();
  });

  it("is handed over with the wording in force, never an approval kept from the one before", async () => {
    // A former co-owner's, first both in the index and in the table.
    await db.query(
      `insert into public.merchant_setups
         (review_id,owner_id,version,destination_at,accepted_at,previewed_at,tested_at,email_wording)
       select review_id,'00000000-0000-4000-8000-000000000001','2026-12-17/2026-12-21',
         destination_at,accepted_at,previewed_at,tested_at,'2026-12-21'
       from public.merchant_setups`,
    );
    await db.query("update public.merchant_setups set tested_at=now() where version='2026-12-17'");
    const request = await due(joes.location);
    expect(await handoff(request.action, "accepted")).toMatchObject({ wording: "2026-12-26" });
  });

  it("is deleted when delivery is refused, or its outcome is unknown", async () => {
    for (const [response, address, fingerprint] of [
      ["unknown", "jane@example.test", JANE],
      ["failed", "sam@example.test", SAM],
    ] as const) {
      await setClock("");
      const request = await due(joes.location, 0, address, fingerprint);
      expect(await handoff(request.action, response)).toMatchObject({ address: null });
      expect(await addresses(), response).toEqual([]);
      expect(await outcomeOf(request)).toMatchObject({ status: "failed" });
    }
  });

  it("is not forgotten as a code's last mistake, and its request is not sent once it is missing", async () => {
    const request = await due(joes.location);
    expect(await place(request.token, { step: "forget", receipt: request.receipt })).toBe(false);
    expect(await addresses()).toEqual(["jane@example.test"]);
    await db.exec("delete from public.review_addresses");
    expect(await handoff(request.action, "accepted")).toBeNull();
    expect(await outcomeOf(request)).toMatchObject({ status: "approved" });
  });

  it("is deleted with the request when the customer cancels or the business excludes them", async () => {
    const cancelled = await verified(joes.location);
    await signedStop(cancelled.receipt, "cancel");
    expect(await addresses()).toEqual([]);
    const excluded = await verified(joes.location, "sam@example.test", SAM);
    await as("authenticated", owner, () =>
      db.query("select 1 from public.decline_action($1,'Refund')", [excluded.action]),
    );
    expect(await addresses()).toEqual([]);
  });

  it("is deleted when its fifteen minutes pass, and never handed over after them", async () => {
    const request = await due(joes.location, 899);
    expect(await sweep()).toBe(0);
    await morning(request.token, 900);
    await db.exec("savepoint late");
    expect(await handoff(request.action, "accepted")).toBeNull();
    expect(await addresses()).toEqual([]);
    expect(await outcomeOf(request)).toEqual({ status: "lapsed", lapse_reason: "expired" });
    await db.exec("rollback to late");
    expect(await sweep()).toBe(1);
    expect(await addresses()).toEqual([]);
    // The sweep got there first. The late handoff still ends the request, and does not leave it.
    expect(await handoff(request.action, "accepted")).toBeNull();
    expect(await outcomeOf(request)).toEqual({ status: "lapsed", lapse_reason: "expired" });
  });
});

describe("a business whose review no longer stands", () => {
  const endings: [string, () => Promise<unknown>][] = [
    [
      "the operator denies it",
      () =>
        as("authenticated", operator, async () => {
          const { revision } = await one<{ revision: string }>(
            "select public.business_review($1)->>'revision' as revision",
            [joes.location],
          );
          const decision = { revision, outcome: "deny", business_ref: "NC-12345" };
          expect(
            await one("select public.business_review($1,$2) as review", [joes.location, decision]),
          ).toMatchObject({ review: { status: "denied" } });
        }),
    ],
    [
      "its address changes",
      () =>
        db.query("update public.locations set region='SC',city='Greenville' where id=$1", [
          joes.location,
        ]),
    ],
  ];
  it.each(endings)(
    "ends its requests and deletes every address at once when %s",
    async (_, end) => {
      const other = await shopOf("Other group", "other");
      const elsewhere = await verified(other.location, "elsewhere@example.test");
      const approved = await verified(joes.location, "lee@example.test", "d".repeat(64));
      await as("authenticated", owner, () =>
        db.query("select public.approve_review_requests($1)", [joes.location]),
      );
      expect(await outcomeOf(approved)).toMatchObject({ status: "approved" });
      const waiting = await verified(joes.location);
      await asked(joes.location, "sam@example.test", SAM);
      await end();
      expect(await addresses()).toEqual(["elsewhere@example.test"]);
      for (const ended of [approved, waiting])
        expect(await outcomeOf(ended)).toEqual({ status: "lapsed", lapse_reason: "out_of_date" });
      expect(await outcomeOf(elsewhere)).toMatchObject({ status: "proposed" });
    },
  );

  it("keeps no address that was stored while its review was being retired", async () => {
    await verified(joes.location);
    await db.exec("set local session_replication_role=replica");
    await db.exec("update public.business_reviews set current_review=false");
    await db.exec("set local session_replication_role=origin");
    expect(await sweep()).toBe(1);
    expect(await addresses()).toEqual([]);
  });
});

it("deletes addresses past their deadline whatever becomes of the other clean-up", async () => {
  await asked(joes.location, "jane@example.test", JANE);
  await later(10);
  await db.exec(`create function public.refuse() returns trigger language plpgsql as
    $$ begin raise exception 'stuck'; end $$;
    create trigger refuse before delete on public.review_mail_choices
      for each statement execute function public.refuse()`);
  await expect(worker("public.drop_spent_contacts()")).rejects.toThrow(/stuck/);
  expect(await sweep()).toBe(1);
  expect(await addresses()).toEqual([]);
});

/**
 * Turns review requests on for a location, as its owner. That ends its business review, so the
 * operator verifies it again. The connection's ID.
 */
async function turnOn({ org, location }: Shop) {
  const connection = crypto.randomUUID();
  await as("authenticated", owner, () =>
    db.query(
      "select 1 from public.turn_on_review_requests($1,$2,'google.com','owner@example.com',true)",
      [location, connection],
    ),
  );
  await verify(org, location);
  return connection;
}

describe("a location that stops using review requests", () => {
  const endings: [string, (shop: Shop, connection: string) => Promise<unknown>][] = [
    [
      "its owner turns them off",
      (_, connection) =>
        as("authenticated", owner, () =>
          db.query("select 1 from public.request_connection_removal($1)", [connection]),
        ),
    ],
    [
      "its plan stops including them",
      (shop) => db.query("select public.apply_plan($1,'pro',6)", [shop.org]),
    ],
    [
      "its plan pauses the location",
      (shop) =>
        db.query("update public.locations set paused_by_plan=true where id=$1", [shop.location]),
    ],
    [
      "its account starts closing",
      (shop) =>
        db.query("update public.organizations set closing_at=now() where id=$1", [shop.org]),
    ],
  ];
  it.each(endings)(
    "ends its requests and deletes every address at once when %s",
    async (_, end) => {
      const connection = await turnOn(joes);
      const other = await shopOf("Other group", "other");
      const elsewhere = await verified(other.location, "elsewhere@example.test");
      const waiting = await verified(joes.location);
      const unverified = await asked(joes.location, "sam@example.test", SAM);
      await end(joes, connection);
      expect(await addresses()).toEqual(["elsewhere@example.test"]);
      expect(await outcomeOf(waiting)).toEqual({ status: "lapsed", lapse_reason: "turned_off" });
      expect(await outcomeOf(elsewhere)).toMatchObject({ status: "proposed" });
      expect(await reserve(unverified.token, unverified.receipt)).toBe(false);
    },
  );

  it("ends the requests of one that never turned them on when its plan stops including them", async () => {
    const waiting = await verified(joes.location);
    await db.query("select public.apply_plan($1,'pro',6)", [joes.org]);
    expect(await addresses()).toEqual([]);
    expect(await outcomeOf(waiting)).toEqual({ status: "lapsed", lapse_reason: "turned_off" });
  });

  it("stops a request between two tries, and takes no new address while they are off", async () => {
    const connection = await turnOn(joes);
    const request = await due(joes.location);
    await handoff(request.action, "temporary");
    const next = await invite(joes.location);
    await as("authenticated", owner, () =>
      db.query("select 1 from public.request_connection_removal($1)", [connection]),
    );
    expect(await handoff(request.action, "accepted", 2)).toBeNull();
    expect(await outcomeOf(request)).toEqual({ status: "lapsed", lapse_reason: "turned_off" });
    const prepare = {
      step: "prepare",
      receipt: crypto.randomUUID(),
      fingerprint: SAM,
      address: "sam@example.test",
    };
    expect(await place(next, { step: "available" })).toBe(false);
    expect(await place(next, prepare)).toBe(false);
    // Nor a request whose receipt was never registered, as before this one took addresses.
    expect(await reserve(next, prepare.receipt)).toBe(false);
    await worker("public.finish_connection_removal($1) is not null", [connection]);
    await verify(joes.org, joes.location);
    expect(await place(await invite(joes.location), prepare)).toBe(false);
    await turnOn(joes);
    expect(await place(await invite(joes.location), prepare)).toBe(true);
  });

  it("keeps what was accepted, its evidence and the duplicate check through closure and a new account", async () => {
    const request = await due(joes.location);
    await handoff(request.action, "accepted");
    await setClock("");
    const stopped = await verified(joes.location, "sam@example.test", SAM);
    await signedStop(stopped.receipt, "business");
    await db.query("delete from public.organizations where id=$1", [joes.org]);
    expect(await addresses()).toEqual([]);

    // The same business comes back under a new account.
    const again = await shopOf("Joe's again");
    const refused = await invite(again.location);
    expect(
      await place(refused, {
        step: "prepare",
        receipt: crypto.randomUUID(),
        fingerprint: SAM,
        address: "sam@example.test",
      }),
    ).toBe(false);
    const repeat = await due(again.location);
    expect(await handoff(repeat.action, "accepted")).toBeNull();
    // The new account learns nothing of the old one, and the evidence is still there for a dispute.
    const read = await as("authenticated", owner, () =>
      one<{ text: string }>("select public.export_organization($1)::text as text", [again.org]),
    );
    for (const secret of [request.token, request.action, JANE, SAM, "example.test"])
      expect(read.text).not.toContain(secret);
    expect(
      await worker("public.review_consent($1,$2)->>'outcome'", [request.token, "c".repeat(64)]),
    ).toBe("sample_accepted");

    // Another business may ask the same mailbox.
    await setClock("");
    const other = await shopOf("Other group", "other");
    const theirs = await due(other.location);
    expect(await handoff(theirs.action, "accepted")).toMatchObject({
      address: "jane@example.test",
    });
  });
});

describe("a database restored from a backup", () => {
  /** Puts the rows of `tables` back as `change` found them, as a restore does. */
  async function restoredAfter(change: () => Promise<unknown>) {
    const tables = [
      "review_mail_choices",
      "review_addresses",
      "review_consents",
      "review_links",
      "actions",
    ];
    for (const table of tables)
      await db.exec(`create temp table old_${table} on commit drop as table public.${table}`);
    await change();
    // Triggers off: a restore writes rows, and runs none of the rules that led to them.
    await db.exec("set local session_replication_role=replica");
    for (const table of tables.toReversed()) await db.exec(`delete from public.${table}`);
    for (const table of tables) {
      const { columns } = await one<{ columns: string }>(
        `select string_agg(quote_ident(attname),',') as columns from pg_attribute
         where attrelid=$1::regclass and attnum>0 and not attisdropped and attgenerated=''`,
        [`public.${table}`],
      );
      await db.exec(`insert into public.${table}(${columns}) select ${columns} from old_${table}`);
    }
    await db.exec("set local session_replication_role=origin");
  }

  it("deletes an address again once its own deadline passed, without being told of the restore", async () => {
    const request = await due(joes.location, 0);
    await restoredAfter(() => handoff(request.action, "accepted"));
    expect(await addresses()).toEqual(["jane@example.test"]);
    await morning(request.token, 3600);
    expect(await handoff(request.action, "accepted")).toBeNull();
    await sweep();
    expect(await addresses()).toEqual([]);
  });

  it("asks nobody who may have withdrawn since the backup, once its first step has run", async () => {
    // A customer copied on a receipt, whose sender nobody confirmed.
    const connection = await turnOn(joes);
    await worker(
      "public.receive_receipt($1,'till@square.example','kim@example.org',current_date)",
      [connection],
    );
    const request = await due(joes.location, 0);
    await setClock("");
    const waiting = await verified(joes.location, "lee@example.test", "d".repeat(64));
    await morning(request.token, 0);
    const pending = await asked(joes.location, "sam@example.test", SAM);
    await restoredAfter(() => signedStop(request.receipt, "cancel"));
    expect(await outcomeOf(request)).toMatchObject({ status: "approved" });
    for (const [role, user] of [
      ["anon", null],
      ["authenticated", owner],
      ["authenticated", operator],
      ["service_role", null],
    ] as const)
      await expect(
        as(role, user, () => rows("select public.end_reviews_after_restore()")),
      ).rejects.toThrow(/permission denied/);

    expect(await one("select public.end_reviews_after_restore() as ended")).toEqual({ ended: 2 });
    expect(await addresses()).toEqual([]);
    expect(await rows("select 1 from public.customer_contacts")).toEqual([]);
    for (const ended of [request, waiting])
      expect(await outcomeOf(ended)).toEqual({ status: "lapsed", lapse_reason: "out_of_date" });
    expect(await handoff(request.action, "accepted")).toBeNull();
    expect(await reserve(pending.token, pending.receipt)).toBe(false);
    // The customer never cancelled this copy, so its evidence does not claim they did.
    expect(
      await worker("public.review_consent($1,$2)->>'outcome'", [request.token, "c".repeat(64)]),
    ).toBe("fail");
    // Asking again waits for the operator, and starts from the customer.
    await setClock("");
    await expect(invite(joes.location)).rejects.toThrow(/suspended/);
    const [stop] = await as("authenticated", operator, () =>
      rows<{ id: string }>(
        "select s->>'id' as id from jsonb_array_elements(public.operator_review_suspensions()) s",
      ),
    );
    await as("authenticated", operator, () =>
      db.query("select public.operator_review_suspension($1)", [
        JSON.stringify({ step: "reinstate", id: stop?.id, reason: "resolved" }),
      ]),
    );
    // An invitation is only good if it was made after that, in a later transaction.
    await db.exec(
      "alter table public.review_links alter issued_at set default now()+interval '1 day'",
    );
    await verified(joes.location);
  });
});

it("lets nobody but these functions reach a stored address", async () => {
  const request = await verified(joes.location);
  for (const [role, user] of [
    ["anon", null],
    ["authenticated", owner],
    ["authenticated", operator],
    ["service_role", null],
  ] as const) {
    for (const sql of [
      "select * from public.review_addresses",
      "delete from public.review_addresses",
      "update public.review_addresses set delete_at=now()+interval '1 year'",
    ])
      await expect(
        as(role, user, () => rows(sql)),
        `${role} ${sql}`,
      ).rejects.toThrow(/permission denied/);
  }
  for (const [role, user] of [
    ["anon", null],
    ["authenticated", owner],
    ["authenticated", operator],
  ] as const)
    await expect(
      as(role, user, () => rows("select public.drop_review_addresses()")),
    ).rejects.toThrow(/permission denied/);
  // Neither an owner's history nor their download carries it.
  const seen = await as("authenticated", owner, () =>
    one<{ text: string }>(
      "select public.export_organization($1)::text || (select jsonb_agg(to_jsonb(a.summary)) from public.actions a)::text as text",
      [joes.org],
    ),
  );
  expect(seen.text).toContain("Sample Google review request");
  for (const secret of ["example.test", request.token, request.receipt, JANE])
    expect(seen.text).not.toContain(secret);
});
