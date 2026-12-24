import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * Suspending review requests at one location, one organization or everywhere (ADR 0042), from the
 * operator's decision to the owner's appeal and the reinstatement. Every migration runs first, and
 * each test is rolled back.
 */

const migrationsDir = join(import.meta.dirname, "../../../supabase/migrations");
const shim = readFileSync(join(import.meta.dirname, "supabase-shim.sql"), "utf8");
const owner = "a0000000-0000-4000-8000-000000000001";
const other = "b0000000-0000-4000-8000-000000000002";
const admin = "c0000000-0000-4000-8000-000000000003";
const operator = "e0000000-0000-4000-8000-000000000005";
const STOP_KEY = "s".repeat(64);
const JANE = "a".repeat(64);
const SAM = "b".repeat(64);
const KIM = "d".repeat(64);
const FORM = "https://g.page/r/joes/review";

interface Shop {
  org: string;
  location: string;
  owner: string;
}
interface Request {
  token: string;
  receipt: string;
  action: string;
}
interface Appeal {
  statement: string;
  submitted_at: string;
  due_at: string;
  overdue: boolean;
  decided_at: string | null;
  outcome: string | null;
  reason: string | null;
}
interface Suspension {
  id: string;
  scope: string;
  organization_id: string | null;
  organization: string | null;
  location_id: string | null;
  location: string | null;
  reason: string | null;
  suspended_at: string;
  lifted_at: string | null;
  lift_reason: string | null;
  appeals: Appeal[];
}
interface Stepped {
  suspension: Suspension;
  refused: string | null;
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
/** One function's answer, as `userId`, or as the worker. */
const ask = <T>(role: string, userId: string | null, sql: string, params: unknown[] = []) =>
  as(role, userId, () => one<{ value: T }>(`select ${sql} as value`, params)).then(
    (row) => row.value,
  );
const worker = <T>(sql: string, params: unknown[] = []) =>
  ask<T>("service_role", null, sql, params);

/** A sample business that finished its setup, in an organization of its own. */
async function shopOf(name: string, key: string, by = owner): Promise<Shop> {
  const { id: org } = await one<{ id: string }>(
    "insert into public.organizations (name,created_by,is_test) values ($1,$2,true) returning id",
    [name, by],
  );
  await db.query(
    "insert into public.memberships (organization_id,user_id,role) values ($1,$2,'owner')",
    [org, by],
  );
  await db.query("select public.apply_plan($1,'pro',6)", [org]);
  await db.query(
    `update public.organizations set allowances=allowances||'{"review_requests":100}' where id=$1`,
    [org],
  );
  return { org, location: await locationOf(org, key, by), owner: by };
}
async function locationOf(org: string, key: string, by = owner) {
  const { id } = await one<{ id: string }>(
    // In the order they are made, as separate transactions would be.
    `insert into public.locations
       (organization_id,name,city,region,country_code,time_zone,primary_category,created_at)
     values ($1,'Joe''s Pizza','Raleigh','NC','US','America/New_York','Pizza restaurant',
       public.review_clock()) returning id`,
    [org],
  );
  await db.query("insert into public.listings (location_id,site,url) values ($1,'google.com',$2)", [
    id,
    FORM,
  ]);
  await verify(org, id, key, by);
  return id;
}
/** The operator verifies the business, and its owner finishes the setup. */
async function verify(org: string, id: string, key: string, by = owner) {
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
     values ($1,$2,'2026-12-17',now(),now(),now(),now(),'2026-12-21')`,
    [review, by],
  );
}

const place = (token: string, change: object) =>
  worker<boolean>("public.sample_review_place($1,$2)", [token, JSON.stringify(change)]);
const invite = (shop: Shop, transaction: string = crypto.randomUUID()) =>
  ask<string>("authenticated", shop.owner, "public.issue_review_link($1,$2)", [
    shop.location,
    transaction,
  ]);
const prepare = (token: string, receipt: string, fingerprint: string) =>
  place(token, { step: "prepare", receipt, fingerprint, address: "jane@example.test" });
const reserve = (token: string, receipt: string) =>
  place(token, {
    step: "reserve",
    receipt,
    address_key: "c".repeat(64),
    requested_at: new Date().toISOString(),
    consent_version: "2026-12-22",
  });
/** Whether the invitation offers the email. The way straight to the review form is separate. */
const offered = async (token: string) => {
  const open = await ask<{ form: string; sample_offer?: object } | null>(
    "anon",
    null,
    "public.open_review_link($1)",
    [token],
  );
  expect(open?.form).toBe(FORM);
  return open?.sample_offer !== undefined;
};

/** A request whose customer entered their code. */
async function verified(shop: Shop, fingerprint = JANE): Promise<Request> {
  const token = await invite(shop);
  const receipt = crypto.randomUUID();
  expect(await prepare(token, receipt, fingerprint)).toBe(true);
  expect(await reserve(token, receipt)).toBe(true);
  const { action } = await one<{ action: string }>(
    "select action_id as action from public.review_links where token=$1",
    [token],
  );
  return { token, receipt, action };
}
const approve = (shop: Shop) =>
  ask<number>("authenticated", shop.owner, "public.approve_review_requests($1)", [shop.location]);
const setClock = (instant: string) =>
  db.query("select set_config('test.clock',$1,true)", [instant]);
/** Moves the simulation's clock by `minutes` from the present. */
async function later(minutes: number) {
  const { at } = await one<{ at: string }>(
    "select (now()+make_interval(secs=>$1::float8*60))::text as at",
    [minutes],
  );
  await setClock(at);
}
/** Moves the clock to `minutes` past the morning the request is due. */
async function morning(request: Request, minutes = 0) {
  const { at } = await one<{ at: string }>(
    "select (reserved_for+make_interval(mins=>$2))::text as at from public.review_links where token=$1",
    [request.token, minutes],
  );
  await setClock(at);
}
async function handoff(request: Request, response: string, attempt = 1) {
  const { at } = await one<{ at: string }>("select public.review_clock() as at");
  return worker<{ address: string | null } | null>("public.sample_review_message($1,$2)", [
    request.action,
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
  ]);
}
const outcomeOf = (request: Request) =>
  one<{ status: string; lapse_reason: string | null }>(
    "select status,lapse_reason from public.actions where id=$1",
    [request.action],
  );
const SUSPENDED = { status: "lapsed", lapse_reason: "suspended" };
const addresses = async () =>
  (await one<{ n: number }>("select count(*)::integer as n from public.review_addresses")).n;
/** The message a customer's link or the email provider sends in, with no sign-in. */
const reported = (message: object) =>
  as("anon", null, () =>
    db.query("select public.record_review_stop($1,$2)", [STOP_KEY, JSON.stringify(message)]),
  );
const deliveryOf = (request: Request) =>
  one<{ review_delivery: string | null }>(
    "select review_delivery from public.actions where id=$1",
    [request.action],
  ).then((row) => row.review_delivery);
const remaining = (shop: Shop) =>
  ask<{ remaining: number }>("authenticated", shop.owner, "public.review_capacity($1)", [
    shop.location,
  ]).then((capacity) => capacity.remaining);

const work = (change: object, userId: string | null = operator, role = "authenticated") =>
  ask<Stepped | null>(role, userId, "public.operator_review_suspension($1)", [
    JSON.stringify(change),
  ]);
const atLocation = (shop: Shop, reason = "manipulation") => ({
  step: "suspend",
  scope: "location",
  location_id: shop.location,
  reason,
});
const atOrganization = (shop: Shop, reason = "consent") => ({
  step: "suspend",
  scope: "organization",
  organization_id: shop.org,
  reason,
});
const EVERYWHERE = { step: "suspend", scope: "service", reason: "incident" };
/** A step that must go through. */
async function take(change: object): Promise<Suspension> {
  const result = await work(change);
  expect(result?.refused, JSON.stringify(change)).toBeNull();
  if (!result) throw new Error("Not found");
  return result.suspension;
}
const lift = (id: string, reason = "corrected") => take({ step: "reinstate", id, reason });

beforeAll(async () => {
  db = new PGlite();
  await db.exec(shim);
  for (const file of readdirSync(migrationsDir).sort())
    await db.exec(readFileSync(join(migrationsDir, file), "utf8"));
  await db.query(
    `insert into auth.users (id,email) values ($1,'owner@example.com'),($2,'other@example.com'),
       ($3,'admin@example.com'),($4,'operator@example.com')`,
    [owner, other, admin, operator],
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
  // The shops were there before anything the test does.
  await later(-60);
  joes = await shopOf("Joe's group", "joes");
  await setClock("");
  return async () => {
    await db.exec("rollback");
  };
});
afterAll(async () => {
  await db.close();
});

describe("suspending review requests", () => {
  it("ends what waits at one location for good, gives its places back, and leaves the rest", async () => {
    await later(-60);
    const branch = { ...joes, location: await locationOf(joes.org, "joes") };
    await setClock("");
    const before = await remaining(joes);
    const waiting = await verified(joes);
    const approved = await verified(joes, SAM);
    const elsewhere = await verified(branch, KIM);
    await approve(joes);
    const later1 = await verified(joes, "e".repeat(64));
    const typed = await invite(joes);
    expect(await prepare(typed, crypto.randomUUID(), "f".repeat(64))).toBe(true);
    expect(await remaining(joes)).toBe(before - 4);
    expect(await addresses()).toBe(5);

    const made = await take(atLocation(joes));
    expect(made).toMatchObject({
      scope: "location",
      organization_id: joes.org,
      location_id: joes.location,
      location: "Joe's Pizza",
      reason: "manipulation",
      lifted_at: null,
      appeals: [],
    });
    for (const request of [waiting, approved, later1])
      expect(await outcomeOf(request)).toEqual(SUSPENDED);
    expect(await outcomeOf(elsewhere)).toMatchObject({ status: "proposed" });
    expect(await addresses()).toBe(1);
    expect(await remaining(joes)).toBe(before - 1);
    // A suspension is nobody's withdrawal, so the evidence does not record one.
    expect(
      await worker("public.review_consent($1,$2)", [waiting.token, "c".repeat(64)]),
    ).toMatchObject({ outcome: "fail", withdrawn_at: null });

    // Nothing starts again there, and the other location carries on to delivery.
    expect(await offered(typed)).toBe(false);
    await expect(invite(joes)).rejects.toThrow(/suspended/);
    expect(await approve(joes)).toBe(0);
    expect(await approve(branch)).toBe(1);
    await morning(elsewhere);
    expect(await handoff(approved, "accepted")).toBeNull();
    expect(await handoff(elsewhere, "accepted")).toMatchObject({ address: "jane@example.test" });
  });

  it("stops every location of an organization, those added later too, and no other organization", async () => {
    const tacos = await shopOf("Taco group", "tacos", other);
    const here = await verified(joes);
    const there = await verified(tacos, SAM);
    const suspended = await take(atOrganization(joes));
    expect(suspended).toMatchObject({ scope: "organization", organization: "Joe's group" });
    expect(await outcomeOf(here)).toEqual(SUSPENDED);
    const added = { ...joes, location: await locationOf(joes.org, "joes-second") };
    await expect(invite(added)).rejects.toThrow(/suspended/);
    expect(await outcomeOf(there)).toMatchObject({ status: "proposed" });
    await verified(tacos, KIM);
  });

  it("stops everyone at once when the whole service is suspended", async () => {
    const tacos = await shopOf("Taco group", "tacos", other);
    const requests = [await verified(joes), await verified(tacos, SAM)];
    expect(await take(EVERYWHERE)).toMatchObject({
      scope: "service",
      organization_id: null,
      location_id: null,
    });
    for (const request of requests) expect(await outcomeOf(request)).toEqual(SUSPENDED);
    for (const shop of [joes, tacos]) await expect(invite(shop)).rejects.toThrow(/suspended/);
  });

  it("stops a request between two tries, and settles what went out before without sending again", async () => {
    const unknown = await verified(joes);
    const retrying = await verified(joes, SAM);
    const accepted = await verified(joes, KIM);
    await approve(joes);
    await morning(unknown);
    await handoff(unknown, "unknown");
    await handoff(retrying, "temporary");
    await handoff(accepted, "accepted");
    await take(atLocation(joes));
    expect(await outcomeOf(retrying)).toEqual(SUSPENDED);
    for (const attempt of [1, 2]) {
      expect(await handoff(retrying, "accepted", attempt)).toBeNull();
      expect(await handoff(unknown, "accepted", attempt)).toBeNull();
    }
    // The provider's reports still arrive, and each counts once.
    const delivered = { delivery: { action_id: accepted.action, provider_id: accepted.action } };
    for (const event of ["delivered", "delivered"])
      await reported({ delivery: { ...delivered.delivery, event } });
    expect(await deliveryOf(accepted)).toBe("delivered");
    expect(
      await rows("select used from public.allowance_use where organization_id=$1", [joes.org]),
    ).toEqual([{ used: 1 }]);
    await morning(unknown, 24 * 60);
    await worker("public.settle_sample_reviews()");
    expect(await deliveryOf(unknown)).toBe("expired");
  });

  it("keeps a customer's own choices working, and every stop they made", async () => {
    const sam = await verified(joes, SAM);
    const jane = await verified(joes);
    await reported({ choice: sam.receipt, scope: "business" });
    await take(EVERYWHERE);
    // A link in an email they already have still stops the business.
    await reported({ choice: jane.receipt, scope: "business" });
    const kept = async (fingerprint: string, change: object | null = null) =>
      worker<{ business: string; stopped: boolean; filed: { kind: string }[] }>(
        "public.privacy_record($1,$2,$3)",
        [fingerprint, JSON.stringify({ receipt: jane.receipt }), change && JSON.stringify(change)],
      );
    for (const fingerprint of [SAM, JANE])
      expect(await kept(fingerprint)).toMatchObject({ business: "Joe's Pizza", stopped: true });
    expect((await kept(JANE, { step: "deletion" })).filed).toMatchObject([{ kind: "deletion" }]);
    await worker("public.stop_address($1,'complaint')", [KIM]);

    const { id } = (await take(atLocation(joes))) ?? {};
    await later(1);
    await lift(id ?? "");
    const service = await one<{ id: string }>(
      "select id from public.review_suspensions where scope='service'",
    );
    await lift(service.id, "resolved");
    await db.query("update public.review_links set issued_at=now()+interval '2 minutes'");
    await db.exec(
      "alter table public.review_links alter issued_at set default now()+interval '2 minutes'",
    );
    // Reinstating the business lifts nobody's stop.
    for (const fingerprint of [SAM, JANE, KIM])
      expect(await prepare(await invite(joes), crypto.randomUUID(), fingerprint)).toBe(false);
    expect(await prepare(await invite(joes), crypto.randomUUID(), "9".repeat(64))).toBe(true);
  });

  it("records who did it, when, where and why, and refuses a second one for the same place", async () => {
    const waiting = await verified(joes);
    const made = await take(atLocation(joes, "volume"));
    expect(await outcomeOf(waiting)).toEqual(SUSPENDED);
    const again = await work(atLocation(joes, "abuse"));
    expect(again).toMatchObject({ refused: "suspended", suspension: { id: made.id } });
    expect(again?.suspension.reason).toBe("volume");
    await take(atOrganization(joes));
    await later(1);
    await lift(made.id, "in_error");
    const record = await rows<{ detail: object }>(
      `select actor_id,organization_id,detail from public.operator_actions
       where action='review_suspension' and detail->>'suspension'=$1 order by detail->>'step' desc`,
      [made.id],
    );
    const said = { suspension: made.id, scope: "location", location_id: joes.location };
    expect(record).toEqual([
      {
        actor_id: operator,
        organization_id: joes.org,
        detail: { ...said, step: "suspend", reason: "volume", ended: 1 },
      },
      {
        actor_id: operator,
        organization_id: joes.org,
        detail: { ...said, step: "reinstate", reason: "in_error" },
      },
    ]);
  });

  it("takes only a reason from the list, and the whole service only for an incident", async () => {
    for (const change of [
      atLocation(joes, "jane@example.test"),
      atLocation(joes, "recovery"),
      { ...EVERYWHERE, reason: "abuse" },
      { ...EVERYWHERE, scope: "country" },
      { step: "pause" },
      { step: "reject", id: crypto.randomUUID(), reason: "corrected" },
    ])
      await expect(work(change), JSON.stringify(change)).rejects.toThrow();
    expect(await work(atLocation({ ...joes, location: crypto.randomUUID() }))).toBeNull();
    expect(await work(atOrganization({ ...joes, org: crypto.randomUUID() }))).toBeNull();
    expect(await rows("select 1 from public.review_suspensions")).toEqual([]);
  });

  it("ends the requests made from a copied receipt too, and keeps no contact of theirs", async () => {
    const connection = await turnOn(joes);
    const contact = await ready(joes, connection, "kim@example.org");
    const waiting = await legacy(contact);
    const carrying = await legacy(await ready(joes, connection, "lee@example.org"), "carrying");
    const taken = await legacy(await ready(joes, connection, "max@example.org"), "taken");
    await ready(joes, connection, "new@example.org");
    await take(atLocation(joes));
    for (const action of [waiting, taken])
      expect(await outcomeOf({ token: "", receipt: "", action })).toEqual(SUSPENDED);
    // One being sent this moment may be out already, so its worker finishes it.
    expect(await outcomeOf({ token: "", receipt: "", action: carrying })).toMatchObject({
      status: "approved",
    });
    expect(await rows("select 1 from public.customer_contacts")).toEqual([]);
    // Only what the ended one took from the month comes back.
    expect(await rows("select used from public.allowance_use")).toEqual([{ used: 1 }]);
    // Nothing starts it again, and nothing more is taken in.
    await db.query(
      "update public.actions set carrying_since=now()-interval '11 minutes',due_at=now() where id=$1",
      [carrying],
    );
    expect(await worker("public.claim_action($1)", [carrying])).toBe(0);
    expect(await outcomeOf({ token: "", receipt: "", action: carrying })).toEqual(SUSPENDED);
    expect(await rows("select used from public.allowance_use")).toEqual([{ used: 0 }]);
    expect(
      await worker(
        "public.receive_receipt($1,'till@square.example','late@example.org',current_date)",
        [connection],
      ),
    ).toBe("not_on");
    expect(await rows("select 1 from public.customer_contacts")).toEqual([]);
  });
});

it("tells the operator what suspends one location, and which other accounts were reached", async () => {
  const twin = await shopOf("Joe's again", "joes", other);
  const stranger = await shopOf("Taco group", "tacos", other);
  const { id } = await take(atLocation(joes));
  const at = (loc: string, user = operator) =>
    as("authenticated", user, () =>
      one<{ all: { id: string }[] | null }>(
        "select public.operator_review_suspensions($1) as all",
        [loc],
      ),
    ).then((row) => row.all?.map((s) => s.id));
  for (const shop of [joes, twin]) expect(await at(shop.location)).toEqual([id]);
  expect(await at(stranger.location)).toEqual([]);
  expect(await at(joes.location, owner)).toBeUndefined();
  expect(
    await one(
      "select detail->'also' as also from public.operator_actions where detail->>'suspension'=$1",
      [id],
    ),
  ).toEqual({ also: [twin.org] });
  await lift(id);
  expect(await at(joes.location)).toEqual([]);
});

describe("what a suspension leaves alone", () => {
  /** An action of `kind` at the location, standing as `status`. */
  const actionOf = (kind: string, subject: string, status: string) =>
    one<{ id: string }>(
      `insert into public.actions(location_id,kind,subject,basis,summary,written_by,status,
         approved_at,approved_by,done_at,failed_at,failure,lapses_at)
       values ($1,$2,$3,'b','An action','rule',$4::text::public.action_status,
         case when $4<>'proposed' then now() end,case when $4<>'proposed' then $5::uuid end,
         case when $4='done' then now() end,case when $4='failed' then now() end,
         case when $4='failed' then 'Refused.' end,now()+interval '7 days') returning id`,
      [joes.location, kind, subject, status, owner],
    ).then((row) => row.id);
  const statusOf = (id: string) =>
    one<{ status: string }>("select status from public.actions where id=$1", [id]).then(
      (row) => row.status,
    );
  const again = (id: string) =>
    as("authenticated", owner, () => rows("select id from public.retry_action($1)", [id]));

  it("what was already sent or failed, and every other kind of action", async () => {
    const sent = await actionOf("review_request", "contact:sent", "done");
    const failed = await actionOf("review_request", "contact:failed", "failed");
    const page = await actionOf("sample", "page:waiting", "proposed");
    const going = await actionOf("sample", "page:going", "approved");
    const broken = await actionOf("sample", "page:broken", "failed");
    await take(atLocation(joes));
    expect(await statusOf(sent)).toBe("done");
    expect(await statusOf(failed)).toBe("failed");
    expect(await statusOf(page)).toBe("proposed");
    expect(await worker("public.claim_action($1)", [going])).toBe(1);
    expect(await again(broken)).toHaveLength(1);
    // Only the review request is not asked for again.
    await expect(again(failed)).rejects.toThrow(/suspended review requests here/);
  });

  it("one with a worker for five minutes", async () => {
    const connection = await turnOn(joes);
    const carrying = await legacy(await ready(joes, connection, "lee@example.org"), "carrying");
    await db.query(
      "update public.actions set carrying_since=now()-interval '5 minutes' where id=$1",
      [carrying],
    );
    await take(atLocation(joes));
    expect(await statusOf(carrying)).toBe("approved");
    expect(await rows("select used from public.allowance_use")).toEqual([{ used: 1 }]);
  });

  it("a location nobody has verified, unless it could be the suspended one added again", async () => {
    const unverified = async (shop: Shop, key: string) => {
      const location = await locationOf(shop.org, key, shop.owner);
      await db.query("delete from public.business_reviews where location_id=$1", [location]);
      return { ...shop, location };
    };
    const tacos = await shopOf("Taco group", "tacos", other);
    const before = await unverified(joes, "bakery");
    await take(atLocation(joes));
    const since = await unverified(joes, "florist");
    const elsewhere = await unverified(tacos, "tacos two");
    for (const shop of [before, since, elsewhere]) await invite(shop);
    await db.query("delete from public.locations where id=$1", [joes.location]);
    for (const shop of [before, elsewhere]) await invite(shop);
    await expect(invite(since)).rejects.toThrow(/suspended/);
  });

  it("an unrelated business, wherever and whenever it is added", async () => {
    await later(-30);
    const branch = { ...joes, location: await locationOf(joes.org, "bakery") };
    await setClock("");
    await take(atLocation(joes));
    await later(1);
    // Another business in the same account, while the suspended location is still there.
    const added = { ...joes, location: await locationOf(joes.org, "florist") };
    await invite(added);
    await db.query("delete from public.locations where id=$1", [joes.location]);
    // The branch was there first, so it is nobody's way round the suspension.
    await invite(branch);
    // Nor is one verified as another business, though it came later.
    await invite(added);
    await invite(await shopOf("Taco group", "tacos", other));
  });
});

/** The owner turns the location's review requests on, for the older path from copied receipts. */
async function turnOn(shop: Shop): Promise<string> {
  const connection = crypto.randomUUID();
  await as("authenticated", shop.owner, () =>
    db.query(
      "select 1 from public.turn_on_review_requests($1,$2,'google.com','reply@example.com',true)",
      [shop.location, connection],
    ),
  );
  await db.query("update public.connections set status='working' where id=$1", [connection]);
  return connection;
}
/** A customer from a copied receipt, whose sender the owner confirmed. */
async function ready(shop: Shop, connection: string, address: string): Promise<string> {
  await db.query(
    `insert into public.receipt_senders (organization_id,location_id,address,status)
     values ($1,$2,'till@square.example','confirmed') on conflict do nothing`,
    [shop.org, shop.location],
  );
  expect(
    await worker("public.receive_receipt($1,'till@square.example',$2,current_date)", [
      connection,
      address,
    ]),
  ).toBe("ready");
  const { id } = await one<{ id: string }>(
    "select id from public.customer_contacts where address=$1",
    [address],
  );
  return id;
}
/** Its request: waiting, taken from the month, or with a worker this moment. */
async function legacy(contact: string, standing: "waiting" | "taken" | "carrying" = "waiting") {
  await worker("public.propose_review_request($1,$2,'Ask a customer','Hello')", [
    contact,
    contact.replaceAll("-", "").repeat(2),
  ]);
  const { id } = await one<{ id: string }>("select id from public.actions where contact_id=$1", [
    contact,
  ]);
  if (standing !== "waiting") {
    await db.query(
      `update public.actions set status='approved',approved_at=now(),
         allowance_month=date_trunc('month',now() at time zone 'UTC')::date,
         carrying_since=case when $2 then now() end where id=$1`,
      [id, standing === "carrying"],
    );
    await db.query(
      `insert into public.allowance_use (organization_id,kind,month,used)
       select organization_id,'review_requests',date_trunc('month',now() at time zone 'UTC')::date,1
         from public.locations where id=(select location_id from public.actions where id=$1)
       on conflict (organization_id,kind,month) do update set used=allowance_use.used+1`,
      [id],
    );
  }
  return id;
}

/** Suspends, then lifts a minute later, and lets the present pass both. */
async function suspendedOnce(change: object): Promise<Suspension> {
  await later(-10);
  const made = await take(change);
  await later(-5);
  const lifted = await lift(made.id);
  await setClock("");
  return lifted;
}

describe("reinstating", () => {
  it("asks for a new transaction and new consent, and revives nothing", async () => {
    await db.exec(
      "alter table public.review_links alter issued_at set default now()-interval '20 minutes'",
    );
    const transaction = crypto.randomUUID();
    const before = await invite(joes, transaction);
    const receipt = crypto.randomUUID();
    expect(await prepare(before, receipt, JANE)).toBe(true);
    const waiting = await verified(joes, SAM);
    const lifted = await suspendedOnce(atLocation(joes));
    expect(lifted).toMatchObject({ lift_reason: "corrected" });
    expect(lifted.lifted_at).not.toBeNull();

    expect(await outcomeOf(waiting)).toEqual(SUSPENDED);
    // The customer's old invitation still opens the review form, and no longer offers the email.
    expect(await offered(before)).toBe(false);
    expect(await prepare(before, crypto.randomUUID(), JANE)).toBe(false);
    expect(await reserve(before, receipt)).toBe(false);
    // Nor does asking for the same transaction's invitation again renew it.
    expect(await invite(joes, transaction)).toBe(before);
    expect(await offered(before)).toBe(false);

    await db.exec("alter table public.review_links alter issued_at set default now()");
    const fresh = await verified(joes);
    expect(await approve(joes)).toBe(1);
    await morning(fresh);
    expect(await handoff(fresh, "accepted")).toMatchObject({ address: "jane@example.test" });
  });

  it("approves and asks nothing that rests on a choice made before it", async () => {
    // As if the request and the contact had slipped past the suspension that has since been lifted.
    const waiting = await verified(joes);
    await db.query(
      `insert into public.review_suspensions
         (scope,organization_id,location_id,reason,suspended_at,lifted_at,lift_reason)
       values ('location',$1,$2,'volume',now()-interval '1 minute',now()+interval '1 minute','corrected')`,
      [joes.org, joes.location],
    );
    expect(await approve(joes)).toBe(0);
    expect(await outcomeOf(waiting)).toMatchObject({ status: "lapsed" });
  });

  it("asks nobody whose receipt slipped in as the location was suspended", async () => {
    const connection = await turnOn(joes);
    const contact = await ready(joes, connection, "kim@example.org");
    await db.query(
      `insert into public.review_suspensions(scope,organization_id,location_id,reason,suspended_at)
       values ('location',$1,$2,'volume',now())`,
      [joes.org, joes.location],
    );
    expect(
      await worker("public.propose_review_request($1,$2,'Ask a customer','Hello')", [contact, KIM]),
    ).toBe("not_on");
  });

  it("asks again for nothing that failed before it", async () => {
    const connection = await turnOn(joes);
    const failed = await legacy(await ready(joes, connection, "sam@example.org"), "taken");
    await worker("public.finish_action($1,'failed','Refused.')", [failed]);
    const { id } = await take(atLocation(joes));
    await lift(id);
    await expect(
      as("authenticated", owner, () => rows("select id from public.retry_action($1)", [failed])),
    ).rejects.toThrow(/suspended review requests here/);
  });

  it("sends nothing that was with a worker while it was suspended", async () => {
    const connection = await turnOn(joes);
    const carrying = await legacy(await ready(joes, connection, "lee@example.org"), "carrying");
    const { id } = await take(atLocation(joes));
    await lift(id);
    // The worker never came back, so its next try would be allowed.
    await db.query(
      "update public.actions set carrying_since=now()-interval '11 minutes',due_at=now() where id=$1",
      [carrying],
    );
    expect(await worker("public.claim_action($1)", [carrying])).toBe(0);
    expect(
      await one("select status,lapse_reason from public.actions where id=$1", [carrying]),
    ).toEqual({ status: "lapsed", lapse_reason: "suspended" });
  });

  it("lifts only the one suspension it names", async () => {
    await later(-10);
    const location = await take(atLocation(joes));
    const organization = await take(atOrganization(joes));
    const service = await take(EVERYWHERE);
    for (const { id } of [service, location]) {
      await lift(id);
      await expect(invite(joes)).rejects.toThrow(/suspended/);
    }
    await lift(organization.id);
    await setClock("");
    await verified(joes);
    expect(await work({ step: "reinstate", id: service.id, reason: "corrected" })).toMatchObject({
      refused: "lifted",
    });
    expect(
      await work({ step: "reinstate", id: crypto.randomUUID(), reason: "corrected" }),
    ).toBeNull();
    await expect(work({ step: "reinstate", id: service.id, reason: "because" })).rejects.toThrow();
  });

  it("can be followed by another suspension of the same place", async () => {
    const first = await suspendedOnce(atLocation(joes));
    const second = await take(atLocation(joes, "abuse"));
    expect(second.id).not.toBe(first.id);
    await expect(invite(joes)).rejects.toThrow(/suspended/);
  });
});

describe("what does not lift a suspension", () => {
  const stateOf = (location: string) =>
    worker<string>("public.merchant_renewal($1)->>'state'", [location]);

  it("a plan change, new verification and setup, or turning review requests off and on", async () => {
    await take(atOrganization(joes));
    for (const plan of ["free", "pro"])
      await db.query("select public.apply_plan($1,$2,6)", [joes.org, plan]);
    await db.query(
      `update public.organizations set allowances=allowances||'{"review_requests":100}' where id=$1`,
      [joes.org],
    );
    await db.query("update public.business_reviews set current_review=false where location_id=$1", [
      joes.location,
    ]);
    await verify(joes.org, joes.location, "joes");
    await turnOn(joes);
    expect(await stateOf(joes.location)).toBe("restricted");
    await expect(invite(joes)).rejects.toThrow(/suspended/);
  });

  it("adding the same business beside it", async () => {
    await take(atLocation(joes));
    await later(1);
    const beside = { ...joes, location: await locationOf(joes.org, "joes") };
    await expect(invite(beside)).rejects.toThrow(/suspended/);
  });

  it("verifying the business only afterwards, then opening another account for it", async () => {
    await db.query("delete from public.business_reviews where location_id=$1", [joes.location]);
    await take(atLocation(joes));
    await verify(joes.org, joes.location, "joes");
    const twin = await shopOf("Joe's again", "joes", other);
    await expect(invite(twin)).rejects.toThrow(/suspended/);
  });

  it("an earlier date on a location added since", async () => {
    await take(atLocation(joes));
    const beside = { ...joes, location: await locationOf(joes.org, "joes") };
    await db.query("delete from public.locations where id=$1", [joes.location]);
    const again = { ...joes, location: await locationOf(joes.org, "elsewhere") };
    await db.query("delete from public.business_reviews where location_id=$1", [again.location]);
    for (const shop of [beside, again]) {
      await as("authenticated", owner, () =>
        db.query("update public.locations set created_at='2020-01-01' where id=$1", [
          shop.location,
        ]),
      );
      await expect(invite(shop)).rejects.toThrow(/suspended/);
    }
  });

  it("turning another location of the account into the business", async () => {
    const branch = { ...joes, location: await locationOf(joes.org, "bakery") };
    await take(atLocation(joes));
    await invite(branch);
    await db.query("update public.business_reviews set current_review=false where location_id=$1", [
      branch.location,
    ]);
    await verify(joes.org, branch.location, "joes");
    await expect(invite(branch)).rejects.toThrow(/suspended/);
  });

  it("verifying another location that only claimed to be the business", async () => {
    const claim = { ...joes, location: await locationOf(joes.org, "joes") };
    await db.query(
      "update public.business_reviews set status='needs_review' where location_id=$1",
      [claim.location],
    );
    await take(atLocation(joes));
    await expect(invite(claim)).rejects.toThrow(/suspended/);
    await db.query("update public.business_reviews set status='verified' where location_id=$1", [
      claim.location,
    ]);
    await expect(invite(claim)).rejects.toThrow(/suspended/);
  });

  it("removing a location that was never verified and adding one that is", async () => {
    await db.query("delete from public.business_reviews where location_id=$1", [joes.location]);
    await take(atLocation(joes));
    await db.query("delete from public.locations where id=$1", [joes.location]);
    const added = { ...joes, location: await locationOf(joes.org, "joes") };
    await expect(invite(added)).rejects.toThrow(/suspended/);
  });

  it("removing the location and adding it again", async () => {
    await take(atLocation(joes));
    await db.query("delete from public.locations where id=$1", [joes.location]);
    await later(1);
    const again = { ...joes, location: await locationOf(joes.org, "joes") };
    expect(await stateOf(again.location)).toBe("restricted");
    // Even where the operator has not matched it to the business yet.
    const unmatched = { ...joes, location: await locationOf(joes.org, "elsewhere") };
    await db.query("delete from public.business_reviews where location_id=$1", [
      unmatched.location,
    ]);
    await expect(invite(unmatched)).rejects.toThrow(/suspended/);
  });

  it.each(["location", "organization"] as const)(
    "a second account for the same business, when its %s was suspended",
    async (scope) => {
      await later(-30);
      const twin = await shopOf("Joe's again", "joes", other);
      const stranger = await shopOf("Taco group", "tacos", other);
      await setClock("");
      await take(scope === "location" ? atLocation(joes) : atOrganization(joes));
      const later1 = await shopOf("Joe's third", "joes", other);
      for (const shop of [twin, later1]) {
        expect(await stateOf(shop.location)).toBe("restricted");
        await expect(invite(shop)).rejects.toThrow(/suspended/);
      }
      await verified(stranger);
    },
  );

  it("still follows the business once its location is removed, and no other the account had", async () => {
    await later(-30);
    const sold = await locationOf(joes.org, "tacos");
    const tacos = await shopOf("Taco group", "tacos", other);
    await setClock("");
    await take(atLocation(joes));
    await db.query("delete from public.locations where id=any($1)", [[joes.location, sold]]);
    const again = await shopOf("Joe's again", "joes", other);
    expect(await stateOf(again.location)).toBe("restricted");
    await expect(invite(again)).rejects.toThrow(/suspended/);
    expect(await stateOf(tacos.location)).toBe("current");
    await verified(tacos);
  });

  it("nor a shop the organization no longer has and another account runs", async () => {
    const sold = await locationOf(joes.org, "tacos");
    await db.query("delete from public.locations where id=$1", [sold]);
    const tacos = await shopOf("Taco group", "tacos", other);
    await later(1);
    await take(atOrganization(joes));
    expect(await stateOf(tacos.location)).toBe("current");
    await verified(tacos);
  });

  it("but does reach one it removed first and then opened under another account", async () => {
    const closed = await locationOf(joes.org, "tacos");
    await db.query("delete from public.locations where id=$1", [closed]);
    await later(1);
    await take(atOrganization(joes));
    const tacos = await shopOf("Joe's tacos", "tacos", other);
    await expect(invite(tacos)).rejects.toThrow(/suspended/);
  });

  it.each([
    [
      "only claims to be it",
      "update public.business_reviews set status='needs_review' where location_id=$1",
    ],
    ["has removed it too", "delete from public.locations where id=$1"],
  ])("and one it removed, where the other account %s", async (_, change) => {
    const closed = await locationOf(joes.org, "tacos");
    await db.query("delete from public.locations where id=$1", [closed]);
    const former = await shopOf("Taco group", "tacos", other);
    await db.query(change, [former.location]);
    await later(1);
    await take(atOrganization(joes));
    const tacos = await shopOf("Joe's tacos", "tacos", other);
    await expect(invite(tacos)).rejects.toThrow(/suspended/);
  });

  it("and one it added, verified and removed while it was suspended", async () => {
    await take(atOrganization(joes));
    const added = await locationOf(joes.org, "tacos");
    await db.query("delete from public.locations where id=$1", [added]);
    const tacos = await shopOf("Joe's tacos", "tacos", other);
    await expect(invite(tacos)).rejects.toThrow(/suspended/);
  });

  it("nor reaches a business that somebody only claimed to be", async () => {
    await later(-30);
    const claimant = await shopOf("Not Joe's", "claimed", other);
    await db.query(
      `update public.business_reviews set status='needs_review',
         business_key=sha256(convert_to('joes','UTF8')),current_review=false where location_id=$1`,
      [claimant.location],
    );
    await setClock("");
    await take(atOrganization(claimant));
    expect(await stateOf(claimant.location)).toBe("restricted");
    await verified(joes);
  });

  it("closing the account, where keeping the restriction was approved, and otherwise a new account starts unverified", async () => {
    await take(atOrganization(joes));
    await as("service_role", null, () =>
      db.query(
        `insert into public.business_holds(business_key,authority,expires_at)
         values (sha256(convert_to('joes','UTF8')),'approved synthetic decision',now()+interval '1 day')`,
      ),
    );
    await db.query("delete from public.organizations where id=$1", [joes.org]);
    const again = await shopOf("Joe's again", "joes", other);
    expect(await stateOf(again.location)).toBe("restricted");
    expect(await offered(await invite(again))).toBe(false);
    // With no approval nothing of the business is kept, and nobody may send before the operator
    // has verified it afresh.
    expect(await rows("select 1 from public.review_suspensions")).toEqual([]);
    await db.exec("delete from public.business_holds");
    await db.query("delete from public.business_reviews where location_id=$1", [again.location]);
    expect(await stateOf(again.location)).toBe("unstarted");
    expect(await offered(await invite(again))).toBe(false);
  });

  it("a restore from before it, which suspends the whole service until the operator lifts that", async () => {
    await later(-10);
    // The backup was taken before the suspension, so nothing of it is there.
    await rows("select public.end_reviews_after_restore()");
    const [found, ...more] = (await suspensions()) ?? [];
    expect(more).toEqual([]);
    expect(found).toMatchObject({ scope: "service", reason: "recovery", lifted_at: null });
    await expect(invite(joes)).rejects.toThrow(/suspended/);
    // Running it twice, or during a suspension, adds no second one.
    await rows("select public.end_reviews_after_restore()");
    expect(await suspensions()).toHaveLength(1);
    await lift(found?.id ?? "", "resolved");
    await setClock("");
    await verified(joes);
  });

  it("the scheduled runs", async () => {
    const waiting = await verified(joes);
    await approve(joes);
    await take(atLocation(joes));
    await morning(waiting);
    for (const run of [
      "public.drop_review_addresses()",
      "public.lapse_actions()",
      "public.settle_sample_reviews()",
      "public.drop_spent_contacts()",
      `public.claim_action('${waiting.action}')`,
    ])
      await worker(run);
    expect(await handoff(waiting, "accepted")).toBeNull();
    expect(await outcomeOf(waiting)).toEqual(SUSPENDED);
    expect(await suspensions()).toMatchObject([{ lifted_at: null }]);
  });
});

const suspensions = (userId: string | null = operator, role = "authenticated") =>
  ask<Suspension[] | null>(role, userId, "public.operator_review_suspensions()");
interface Shown extends Omit<Suspension, "organization" | "organization_id" | "location"> {
  can_appeal: boolean;
}
/** What the owner is told about one of their locations. */
const told = (shop: Shop, userId: string | null = shop.owner, role = "authenticated") =>
  ask<Shown[] | null>(role, userId, "public.review_suspensions_at($1)", [shop.location]);
const EVIDENCE = "We stopped asking only happy customers and retrained everyone on 20 December.";
const appeal = (id: string, statement = EVIDENCE, userId: string | null = owner) =>
  ask<string | null>("authenticated", userId, "public.appeal_review_suspension($1,$2)", [
    id,
    statement,
  ]);
const iso = (at: string | null | undefined) => (at ? new Date(at).toISOString() : at);
const MONDAY = "2026-12-21T15:00:00.000Z";

describe("an owner's appeal", () => {
  it("tells the owner why, takes their evidence, and is due in five business days", async () => {
    await setClock(MONDAY);
    const { id } = await take(atLocation(joes));
    expect(await told(joes)).toMatchObject([
      { id, scope: "location", reason: "manipulation", can_appeal: true, appeals: [] },
    ]);
    expect(await appeal(id)).toBe("received");
    const [made] = (await told(joes)) ?? [];
    expect(made).toMatchObject({
      can_appeal: false,
      appeals: [{ statement: EVIDENCE, decided_at: null, outcome: null, overdue: false }],
    });
    expect(iso(made?.appeals[0]?.submitted_at)).toBe(MONDAY);
    // The weekend does not count.
    expect(iso(made?.appeals[0]?.due_at)).toBe("2026-12-28T15:00:00.000Z");
    expect(await appeal(id)).toBe("open");
    // An appeal lifts nothing.
    await expect(invite(joes)).rejects.toThrow(/suspended/);
    await setClock("2026-12-28T15:00:00.000Z");
    expect(await suspensions()).toMatchObject([{ id, appeals: [{ overdue: true }] }]);
  });

  it("is turned down with a dated reason, after which the owner may send new evidence", async () => {
    await setClock(MONDAY);
    const { id } = await take(atLocation(joes));
    expect(await work({ step: "reject", id, reason: "unsupported" })).toMatchObject({
      refused: "no_appeal",
    });
    await appeal(id);
    await setClock("2026-12-22T15:00:00.000Z");
    const rejected = await take({ step: "reject", id, reason: "not_corrected" });
    expect(rejected).toMatchObject({
      lifted_at: null,
      appeals: [{ outcome: "rejected", reason: "not_corrected" }],
    });
    expect(iso(rejected.appeals[0]?.decided_at)).toBe("2026-12-22T15:00:00.000Z");
    await expect(invite(joes)).rejects.toThrow(/suspended/);
    expect(await told(joes)).toMatchObject([
      { can_appeal: true, appeals: [{ outcome: "rejected", reason: "not_corrected" }] },
    ]);
    await setClock("2026-12-23T15:00:00.000Z");
    expect(await appeal(id, "Here is the training record you asked us for.")).toBe("received");
    const [again] = (await told(joes)) ?? [];
    expect(again?.appeals.map((item) => item.outcome)).toEqual([null, "rejected"]);
  });

  it("is granted with a dated reinstatement, which the owner reads for thirty days", async () => {
    await setClock(MONDAY);
    const { id } = await take(atOrganization(joes));
    await appeal(id);
    await setClock("2026-12-23T15:00:00.000Z");
    expect(await lift(id)).toMatchObject({
      lift_reason: "corrected",
      appeals: [{ outcome: "reinstated", reason: "corrected" }],
    });
    const [shown] = (await told(joes)) ?? [];
    expect(shown).toMatchObject({ id, lift_reason: "corrected", can_appeal: false });
    expect(iso(shown?.lifted_at)).toBe("2026-12-23T15:00:00.000Z");
    expect(await appeal(id)).toBe("lifted");
    expect(await suspensions()).toHaveLength(1);
    await setClock("2027-01-22T15:00:00.000Z");
    expect(await told(joes)).toEqual([]);
    expect(await suspensions()).toEqual([]);
  });

  it("is not made against a stop of the whole service, or one that belongs to another account", async () => {
    const service = await take(EVERYWHERE);
    expect(await told(joes)).toMatchObject([
      { scope: "service", reason: "incident", can_appeal: false },
    ]);
    expect(await appeal(service.id)).toBeNull();

    // The other account learns that its business is restricted, and nothing of whose doing it was.
    const twin = await shopOf("Joe's again", "joes", other);
    const { id } = await take(atOrganization(joes));
    await appeal(id);
    const seen = (await told(twin))?.find((item) => item.scope !== "service");
    expect(seen).toEqual({
      id: null,
      scope: "business",
      location_id: null,
      reason: null,
      suspended_at: null,
      lifted_at: null,
      lift_reason: null,
      can_appeal: false,
      appeals: [],
    });
    expect(await appeal(id, EVIDENCE, other)).toBeNull();
    await lift(id);
    expect((await told(twin))?.map((item) => item.scope)).toEqual(["service"]);
  });

  it("is told only at the location it is about", async () => {
    await later(-30);
    const branch = { ...joes, location: await locationOf(joes.org, "bakery") };
    await setClock("");
    await take(atLocation(joes));
    expect(await told(branch)).toEqual([]);
  });

  it("holds no customer's address, and no more than a page", async () => {
    const { id } = await take(atLocation(joes));
    for (const statement of [
      "jane@example.test told us she liked being asked",
      "x".repeat(19),
      `${"x".repeat(19)}    `,
      "x".repeat(2001),
      "",
    ])
      expect(await appeal(id, statement), statement.slice(0, 20)).toBe("unusable");
    expect(await told(joes)).toMatchObject([{ appeals: [] }]);
    for (const length of [20, 2000]) {
      expect(await appeal(id, "x".repeat(length)), String(length)).toBe("received");
      await take({ step: "reject", id, reason: "unsupported" });
    }
  });

  it("lists the appeals waiting before anything else, the soonest due first", async () => {
    const tacos = await shopOf("Taco group", "tacos", other);
    const [a, b, c] = [
      await take(atLocation(joes)),
      await take(atLocation(tacos)),
      await take(atOrganization(tacos)),
    ];
    await setClock("2026-12-22T15:00:00.000Z");
    await appeal(b.id, EVIDENCE, other);
    await setClock("2026-12-23T15:00:00.000Z");
    await appeal(a.id);
    expect((await suspensions())?.map((item) => item.id)).toEqual([b.id, a.id, c.id]);
    await lift(b.id);
    expect((await suspensions())?.map((item) => item.id)).toEqual([a.id, c.id, b.id]);
    // What is in force comes before what was lifted, however lately that was made.
    await setClock("2026-12-24T15:00:00.000Z");
    const d = await take(atOrganization(joes));
    await lift(d.id);
    expect((await suspensions())?.map((item) => item.id)).toEqual([a.id, c.id, d.id, b.id]);
  });
});

describe("who may see or change a suspension", () => {
  it("lets only the operator suspend, lift and decide, and only an owner read and appeal", async () => {
    await db.query(
      "insert into public.memberships (organization_id,user_id,role) values ($1,$2,'admin')",
      [joes.org, admin],
    );
    // A second owner's or admin's arrival ends the review, which is not what is tested here.
    const { id } = await take(atLocation(joes));
    await appeal(id);
    for (const user of [owner, admin, other, null]) {
      expect(await work(atOrganization(joes), user)).toBeNull();
      expect(await work({ step: "reinstate", id, reason: "corrected" }, user)).toBeNull();
      expect(await suspensions(user)).toBeNull();
    }
    for (const user of [admin, other, operator, null]) {
      expect(await told(joes, user)).toBeNull();
      expect(await appeal(id, EVIDENCE, user)).toBeNull();
    }
    for (const role of ["anon", "service_role"])
      for (const call of [
        () => work(atLocation(joes), null, role),
        () => suspensions(null, role),
        () => told(joes, null, role),
        () => ask(role, null, "public.appeal_review_suspension($1,$2)", [id, EVIDENCE]),
      ])
        await expect(call()).rejects.toThrow(/permission denied/);
    expect(await rows("select 1 from public.review_suspensions")).toHaveLength(1);
  });

  it("lets no role reach the tables or the functions behind them", async () => {
    await take(atLocation(joes));
    for (const [role, user] of [
      ["anon", null],
      ["authenticated", owner],
      ["authenticated", operator],
      ["service_role", null],
    ] as const)
      for (const sql of [
        "select * from public.review_suspensions",
        "update public.review_suspensions set lifted_at=now(),lift_reason='corrected'",
        "delete from public.review_suspensions",
        "insert into public.review_suspensions(scope,reason,suspended_at) values ('service','incident',now())",
        "select * from public.review_appeals",
        "delete from public.review_appeals",
        `select public.review_suspended('${joes.location}')`,
        "select public.end_suspended_reviews(gen_random_uuid())",
        "select public.lapse_suspended_reviews('{}')",
        "select public.review_appeals_of(gen_random_uuid())",
        "select public.review_suspension_covers(null,gen_random_uuid())",
        "select public.review_suspension_view(gen_random_uuid())",
      ])
        await expect(
          as(role, user, () => rows(sql)),
          `${role} ${sql}`,
        ).rejects.toThrow(/permission denied/);
  });
});
