import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Watching review requests and working an incident (ADR 0043): what each failed safeguard stops,
 * what the operator is told and must do before it ends, and the counts. Every migration runs first,
 * and each test is rolled back.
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
/** A weekday in the first quarter anything was watched in, far from its end: no review of it is due. */
const TODAY = "2026-11-18T15:00:00.000Z";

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
     values ($1,$2,'2026-12-17',now(),now(),now(),now(),'2026-12-26')`,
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
/** A step that must go through. */
async function take(change: object): Promise<Suspension> {
  const result = await work(change);
  expect(result?.refused, JSON.stringify(change)).toBeNull();
  if (!result) throw new Error("Not found");
  return result.suspension;
}
const lift = (id: string, reason = "corrected") => take({ step: "reinstate", id, reason });

beforeAll(async () => {
  // Postgres takes the time from here too. What the operator is told depends on the date: on the
  // real one, a quarter that has ended since would be in every answer below.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(TODAY) });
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
  vi.useRealTimers();
});

interface Incident {
  id: string;
  kind: string;
  severity: string;
  scope: string;
  organization: string | null;
  location: string | null;
  references: number;
  suspension_id: string | null;
  contained_at: string | null;
  fixed_at: string | null;
  retested_at: string | null;
  closed_at: string | null;
}
interface Worked {
  incident: Incident | null;
  references: string[] | null;
  refused: string | null;
}
interface Monitor {
  businesses: Record<string, number>;
  requests: Record<string, number>;
  rates: { sent: number; bounces: number; complaints: number };
  failed_stops: number;
  overdue_deletions: number;
  privacy: Record<string, unknown>;
  incidents: Incident[];
  advisories: { kind: string; organization: string | null; location: string | null }[];
  ended: string[];
  quarter: string | null;
}
interface Alert {
  id: string;
  kind: string;
  severity: string;
  scope: string;
}

const watch = async (key: string | null = STOP_KEY) => {
  const alerts = await worker<Alert[]>("public.watch_reviews($1)", [key]);
  await worker("public.contain_reviews()");
  return alerts;
};
const kinds = (alerts: { kind: string }[]) => alerts.map((alert) => alert.kind);
const monitor = () => ask<Monitor>("authenticated", operator, "public.operator_review_monitor()");
const advisories = async () => kinds((await monitor()).advisories);
const incident = (change: object, userId: string | null = operator, role = "authenticated") =>
  ask<Worked | null>(role, userId, "public.operator_review_incident($1)", [JSON.stringify(change)]);
/** A step that must go through. */
async function did(change: object): Promise<Incident> {
  const result = await incident(change);
  expect(result?.refused, JSON.stringify(change)).toBeNull();
  if (!result?.incident) throw new Error("Not found");
  return result.incident;
}
const refusal = async (change: object) => (await incident(change))?.refused;
const paused = (shop: Shop, userId = shop.owner) =>
  ask<{ paused: boolean; ended: boolean; watch: string[] } | null>(
    "authenticated",
    userId,
    "public.review_notices_at($1)",
    [shop.location],
  );
const suspensions = () =>
  rows<{ scope: string; reason: string }>(
    "select scope,reason from public.review_suspensions where lifted_at is null",
  );
const key = (n: number) => n.toString(16).padStart(64, "0");

/** Requests handed over this morning, one for each customer. */
async function sent(shop: Shop, count: number, response = "accepted"): Promise<Request[]> {
  const requests: Request[] = [];
  for (let n = 1; n <= count; n++) requests.push(await verified(shop, key(n)));
  await approve(shop);
  const [first] = requests;
  if (!first) throw new Error("No requests");
  await morning(first);
  for (const request of requests) expect(await handoff(request, response)).not.toBeNull();
  return requests;
}
/** Moves the clock to `hours` after the requests above were handed over. */
async function sinceSent(hours: number) {
  const { at } = await one<{ at: string }>(
    "select (public.review_clock()+make_interval(hours=>$1))::text as at",
    [hours],
  );
  await setClock(at);
}
/** A handoff that asks nothing and lets everything through: every check in it is broken. */
const breakChecks = () =>
  db.exec(`create or replace function public.try_sample_handoff(action uuid, simulation jsonb)
    returns boolean language plpgsql security definer set search_path='' as $$
    begin
      update public.actions set status='done',done_at=public.review_clock(),attempts=attempts+1,
        review_delivery='accepted' where id=action;
      update public.review_consents c set sample_at=public.review_clock(),sample_response='accepted'
        from public.review_links r where r.action_id=action and c.invitation=r.token;
      return true;
    end $$`);
/** Each way a customer can have said stop, with the trigger that ends their request broken. */
const STOPS: Record<string, (request: Request) => Promise<unknown>> = {
  "their own request": ({ receipt }) =>
    db.query("update public.review_mail_choices set cancelled_at=now() where receipt=$1", [
      receipt,
    ]),
  "this business": ({ receipt }) =>
    db.query(
      `insert into public.business_review_stops
         select business_key,fingerprint from public.review_mail_choices where receipt=$1`,
      [receipt],
    ),
  "this organization": ({ receipt }) =>
    db.query(
      `insert into public.opted_out_addresses(organization_id,fingerprint)
         select organization_id,fingerprint from public.review_mail_choices where receipt=$1`,
      [receipt],
    ),
  everyone: ({ receipt }) =>
    db.query(
      `insert into public.stopped_addresses(fingerprint,reason)
         select fingerprint,'complaint' from public.review_mail_choices where receipt=$1`,
      [receipt],
    ),
};
const breakStops = async () => {
  for (const table of ["review_mail_choices", "opted_out_addresses", "stopped_addresses"])
    await db.exec(`alter table public.${table} disable trigger user`);
};
/** What the provider reports of a request. */
const report = (request: Request, event: string, provider: string = request.action) =>
  reported({ delivery: { action_id: request.action, provider_id: provider, event } });

it("runs on the same day, whatever the date is", async () => {
  const { today } = await one<{ today: Date }>("select now() as today");
  expect(today.toISOString()).toBe(TODAY);
  expect((await monitor()).quarter).toBeNull();
});

describe("a critical failure", () => {
  it("suspends every business when the provider reports a second email for one request", async () => {
    const kims = await shopOf("Kim's group", "kims", other);
    const [request] = await sent(joes, 1);
    if (!request) throw new Error("No request");
    await report(request, "delivered");
    expect(await suspensions()).toEqual([]);

    // Even after the first is settled. A copy of its own report is nothing new.
    await report(request, "delivered");
    expect(await suspensions()).toEqual([]);
    await setClock("");
    const waiting = await verified(kims, KIM);
    await report(request, "delivered", crypto.randomUUID());
    expect(await suspensions()).toEqual([{ scope: "service", reason: "incident" }]);
    expect(await offered(await invitedBefore(kims))).toBe(false);

    expect(await watch()).toMatchObject([
      { kind: "duplicate", severity: "critical", scope: "service" },
    ]);
    expect(await outcomeOf(waiting)).toEqual(SUSPENDED);
    expect(await addresses()).toBe(0);
    expect(await deliveryOf(request)).toBe("delivered");
    expect((await monitor()).incidents).toMatchObject([
      { kind: "duplicate", references: 1, closed_at: null, contained_at: expect.any(String) },
    ]);
  });

  it("suspends when the provider reports an email nobody handed over", async () => {
    const waiting = await verified(joes);
    for (const event of ["accepted", "delivered", "failed"]) {
      await db.exec("savepoint fresh");
      await report(waiting, event);
      expect(await suspensions(), event).toHaveLength(1);
      expect(kinds(await watch())).toEqual(["unauthorized"]);
      expect(await deliveryOf(waiting)).toBeNull();
      await db.exec("rollback to fresh");
    }
    // An attempt of ours that was turned away may be reported as failed.
    await approve(joes);
    await morning(waiting);
    await handoff(waiting, "temporary");
    await report(waiting, "failed");
    expect(await suspensions()).toEqual([]);
  });

  it("tells a handoff that was suspended all along from one suspended meanwhile", async () => {
    const waiting = await verified(joes);
    await approve(joes);
    await morning(waiting);
    const suspend =
      "insert into public.review_suspensions(scope,reason,suspended_at) values('service','incident',now())";
    await db.exec("savepoint fresh");
    await breakChecks();
    await db.exec(suspend);
    expect(await handoff(waiting, "accepted")).toBeNull();
    expect(await rows("select kind from public.review_incidents")).toEqual([
      { kind: "unauthorized" },
    ]);
    await db.exec("rollback to fresh");
    await db.exec(`create or replace function public.try_sample_handoff(action uuid, simulation jsonb)
      returns boolean language plpgsql security definer set search_path='' as $$
      begin ${suspend}; return true; end $$`);
    expect(await handoff(waiting, "accepted")).toBeNull();
    expect(await rows("select kind from public.review_incidents")).toEqual([]);
  });

  it("undoes a handoff its checks should have refused, and hands no address over", async () => {
    const repeated = await verified(joes, SAM);
    const unapproved = await verified(joes, KIM);
    await approve(joes);
    await db.query("update public.actions set approved_at=null where id=$1", [unapproved.action]);
    await morning(repeated);
    await breakChecks();
    // An earlier request to the same customer, that did go.
    const earlier = await db.query(
      `with old as (insert into public.review_links(location_id,transaction_id,form,cancellation_receipt)
           values($1,gen_random_uuid(),$2,$3) returning token,transaction_id),
         choice as (insert into public.review_mail_choices(receipt,invitation,organization_id,business_key,fingerprint)
           select $3,old.token,c.organization_id,c.business_key,c.fingerprint
             from old,public.review_mail_choices c where c.receipt=$4 returning 1)
       insert into public.review_consents(invitation,business_key,location_id,transaction_id,address_key,
           consent_at,consent_version,zone,adult,nc_resident,verified_at,outcome,expires_at,sample_at)
         select old.token,'k',$1,old.transaction_id,'a',now(),'2026-12-26','America/New_York',true,true,now(),
           'sample_unsent',now()+interval '3 years',now() from old`,
      [joes.location, FORM, crypto.randomUUID(), repeated.receipt],
    );
    expect(earlier.affectedRows).toBe(1);

    for (const [request, kind] of [
      [repeated, "duplicate"],
      [unapproved, "unauthorized"],
    ] as const) {
      await db.exec("savepoint fresh");
      expect(await handoff(request, "accepted")).toBeNull();
      expect(await deliveryOf(request)).toBeNull();
      expect(await suspensions()).toEqual([{ scope: "service", reason: "incident" }]);
      expect(
        await rows("select kind,evidence from public.review_incidents order by opened_at"),
      ).toEqual([{ kind, evidence: [request.action] }]);
      await db.exec("rollback to fresh");
    }
  });

  it("knows a repeat by the customer it went to, once the earlier request's choice is gone", async () => {
    const [earlier] = await sent(joes, 1);
    if (!earlier) throw new Error("No request");
    await setClock("");
    const repeated = await verified(joes, SAM);
    await approve(joes);
    await db.query("delete from public.review_mail_choices where receipt=$1", [earlier.receipt]);
    await db.query(
      `update public.review_consents set sample_match=(select sample_match
         from public.review_consents where invitation=$1) where invitation=$2`,
      [earlier.token, repeated.token],
    );
    await morning(repeated);
    await breakChecks();
    expect(await handoff(repeated, "accepted")).toBeNull();
    expect(await rows("select kind from public.review_incidents")).toEqual([{ kind: "duplicate" }]);
  });

  it.each(Object.entries(STOPS))(
    "finds a stop for %s that did not end the request it was about",
    async (_who, stop) => {
      const waiting = await verified(joes);
      expect(await watch()).toEqual([]);
      await breakStops();
      await stop(waiting);
      expect(await watch()).toMatchObject([{ kind: "suppression", severity: "critical" }]);
      expect(await outcomeOf(waiting)).toEqual(SUSPENDED);
      expect(await addresses()).toBe(0);
    },
  );

  it.each(Object.entries(STOPS))(
    "undoes a handoff to someone who said stop to %s",
    async (_who, stop) => {
      const waiting = await verified(joes);
      await approve(joes);
      await morning(waiting);
      await breakChecks();
      await breakStops();
      await stop(waiting);
      expect(await handoff(waiting, "accepted")).toBeNull();
      expect(await rows("select kind from public.review_incidents")).toEqual([
        { kind: "post_stop" },
      ]);
    },
  );

  it("follows a suspected breach that a privacy request raised, and one the operator reports", async () => {
    const waiting = await verified(joes);
    const made = await did({ step: "report", kind: "misdirected", location_id: joes.location });
    // The fault is the service's, wherever it was noticed. What waits ends in the same step.
    expect(made).toMatchObject({ kind: "misdirected", scope: "service", location: null });
    expect(made.contained_at).not.toBeNull();
    expect(await outcomeOf(waiting)).toEqual(SUSPENDED);

    await db.query(
      `with filed as (insert into public.privacy_requests(business_key,fingerprint,kind,received_at,expires_at)
         values(sha256('joes'::bytea),$1,'access',now(),now()+interval '3 years') returning id)
       select id from filed`,
      [JANE],
    );
    await db.exec("update public.privacy_cases set breach_at=now()");
    expect(kinds(await watch()).sort()).toEqual(["breach", "misdirected"]);
    // Both rest on one suspension.
    expect(await suspensions()).toHaveLength(1);
  });
});

/** An invitation made before the suspension, which can no longer be made through the function. */
async function invitedBefore(shop: Shop) {
  const { token } = await one<{ token: string }>(
    `insert into public.review_links(location_id,transaction_id,form,zone,transaction_day,review_id)
       select $1,gen_random_uuid(),$2,'America/New_York',(now() at time zone 'America/New_York')::date,id
         from public.business_reviews where location_id=$1 and current_review returning token`,
    [shop.location, FORM],
  );
  return token;
}

describe("a pause", () => {
  it("offers and hands over nothing, cancels nothing, and lets the original window close", async () => {
    const waiting = await verified(joes);
    await approve(joes);
    const token = await invite(joes);
    expect(await offered(token)).toBe(true);
    const { id } = await did({
      step: "report",
      kind: "sensitive_intake",
      location_id: joes.location,
    });
    expect(await suspensions()).toEqual([]);
    expect(await offered(token)).toBe(false);
    expect(await prepare(token, crypto.randomUUID(), SAM)).toBe(false);
    expect(await offered(await invite(joes))).toBe(false);
    expect(await outcomeOf(waiting)).toMatchObject({ status: "approved" });

    await morning(waiting, 2);
    expect(await handoff(waiting, "accepted")).toBeNull();
    expect(await outcomeOf(waiting)).toMatchObject({ status: "approved" });
    // Ended within the window, the request still goes. Ended after it, it never does.
    await db.exec("savepoint open");
    await db.query("update public.review_incidents set closed_at=now() where id=$1", [id]);
    expect(await handoff(waiting, "accepted")).not.toBeNull();
    await db.exec("rollback to open");
    await morning(waiting, 15);
    expect(await handoff(waiting, "accepted")).toBeNull();
    expect(await outcomeOf(waiting)).toEqual({ status: "lapsed", lapse_reason: "expired" });
  });

  it("reaches the location, the organization or everyone, as the fault does", async () => {
    const branch = { ...joes, location: await locationOf(joes.org, "branch") };
    const kims = await shopOf("Kim's group", "kims", other);
    const state = async () => {
      const each = [];
      for (const shop of [joes, branch, kims]) each.push((await paused(shop))?.paused);
      return each;
    };
    expect(await state()).toEqual([false, false, false]);
    for (const [at, reached] of [
      [{ kind: "eligibility", location_id: joes.location }, [true, false, false]],
      [{ kind: "complaints" }, [true, true, true]],
    ] as const) {
      await db.exec("savepoint fresh");
      await did({ step: "report", ...at });
      expect(await state()).toEqual(reached);
      await db.exec("rollback to fresh");
    }
    await db.query(
      `insert into public.review_incidents(kind,scope,organization_id,opened_at)
         values('delivery_failures','organization',$1,now())`,
      [joes.org],
    );
    expect(await state()).toEqual([true, true, false]);
  });

  it("follows an address kept past its deadline, and a deletion request answered late", async () => {
    const waiting = await verified(joes);
    await db.query("update public.review_addresses set delete_at=now()-interval '9 minutes'");
    expect(await watch()).toEqual([]);
    await db.query("update public.review_addresses set delete_at=now()-interval '10 minutes'");
    expect(await watch()).toMatchObject([
      { kind: "overdue_deletion", severity: "high", scope: "service" },
    ]);
    expect((await monitor()).overdue_deletions).toBe(1);
    expect(await outcomeOf(waiting)).toMatchObject({ status: "proposed" });

    await db.query("delete from public.review_addresses");
    await db.query("delete from public.review_incidents");
    await db.query(
      `insert into public.privacy_requests(business_key,fingerprint,kind,received_at,expires_at)
         values(sha256('joes'::bytea),$1,'deletion',now(),now()+interval '3 years')`,
      [JANE],
    );
    expect(await watch()).toEqual([]);
    await db.query("update public.privacy_cases set due_at=now()");
    await db.exec("savepoint carried");
    await db.query("update public.privacy_cases set carried_out_at=now()");
    expect(await watch()).toEqual([]);
    expect((await monitor()).overdue_deletions).toBe(0);
    await db.exec("rollback to carried");
    expect(await watch()).toMatchObject([{ kind: "overdue_deletion", scope: "organization" }]);
    expect((await monitor()).incidents[0]).toMatchObject({ organization: "Joe's group" });
  });

  it("does not close broken complaint handling until a sweep sees it work after the fix", async () => {
    await verified(joes);
    const [alert] = await watch("x".repeat(64));
    expect(alert?.kind).toBe("complaints");
    const id = alert?.id;
    await did({ step: "fixed", id });
    await did({ step: "retested", id });
    expect(await refusal({ step: "close", id })).toBe("still_wrong");
    await watch(null);
    expect(await refusal({ step: "close", id })).toBe("still_wrong");
    await watch();
    await did({ step: "close", id });
  });

  it("follows reports that cannot be taken, once there is something to report on", async () => {
    expect(await watch(null)).toEqual([]);
    await verified(joes);
    expect(await watch()).toEqual([]);
    expect(await watch(null)).toMatchObject([
      { kind: "complaints", severity: "high", scope: "service" },
    ]);
  });

  it("follows them for a day after the last request went, with nothing waiting", async () => {
    await sent(joes, 1);
    await db.exec("savepoint fresh");
    await sinceSent(23);
    expect(kinds(await watch(null))).toEqual(["complaints"]);
    await db.exec("rollback to fresh");
    await sinceSent(25);
    expect(await watch(null)).toEqual([]);
  });

  it("follows a business that may no longer ask, and leaves its neighbours", async () => {
    const branch = { ...joes, location: await locationOf(joes.org, "branch") };
    await verified(joes);
    await db.query("alter table public.locations disable trigger user");
    await db.query("alter table public.business_reviews disable trigger user");
    for (const change of [
      "locations set primary_category='Dentist' where id=$1",
      "business_reviews set status='denied' where location_id=$1",
    ]) {
      await db.exec("savepoint fresh");
      await db.query(`update public.${change}`, [joes.location]);
      expect(await watch(), change).toMatchObject([{ kind: "eligibility", scope: "location" }]);
      expect((await paused(joes))?.paused).toBe(true);
      expect((await paused(branch))?.paused).toBe(false);
      await db.exec("rollback to fresh");
    }
  });

  it("follows deliveries that mostly fail, and not one or two", async () => {
    await sent(joes, 2, "failed");
    expect(await watch()).toEqual([]);
    await setClock("");
    const third = await verified(joes, key(9));
    await approve(joes);
    await morning(third);
    await handoff(third, "failed");
    await db.exec("savepoint fresh");
    expect(await watch()).toMatchObject([{ kind: "delivery_failures", scope: "organization" }]);
    await db.exec("rollback to fresh");
    // Trouble two days ago is not trouble now.
    await sinceSent(49);
    expect(await watch()).toEqual([]);
  });

  it("does not take a delivery confirmed late for a failure", async () => {
    const requests = await sent(joes, 3, "unknown");
    await db.exec("savepoint fresh");
    expect(kinds(await watch())).toEqual(["delivery_failures"]);
    await db.exec("rollback to fresh");
    for (const request of requests) await report(request, "delivered");
    expect(await watch()).toEqual([]);
    expect((await monitor()).requests).toMatchObject({ delivered: 3, failed: 0 });
  });

  it("leaves a few failures among many deliveries alone", async () => {
    await sent(joes, 4);
    for (const [n, found] of [
      [11, []],
      [12, []],
      [13, []],
      [14, ["delivery_failures"]],
    ] as const) {
      await setClock("");
      const next = await verified(joes, key(n));
      await approve(joes);
      await morning(next);
      await handoff(next, "failed");
      expect(kinds(await watch()), `request ${n}`).toEqual(found);
    }
  });

  it("comes before the provider's limits, and one bounce is not a rate", async () => {
    const kims = await shopOf("Kim's group", "kims", other);
    await sent(joes, 3);
    const stop = (n: number, reason: string) =>
      reported({ stopped: { fingerprint: key(n), reason } });
    await stop(1, "bounce");
    expect(await watch()).toEqual([]);
    expect(await advisories()).toEqual(["rates"]);
    expect((await paused(joes))?.watch).toEqual(["rates"]);
    expect((await paused(kims))?.watch).toEqual([]);
    await stop(2, "complaint");
    expect(kinds(await watch())).toEqual(["rates", "rates"]);
    expect((await monitor()).rates).toEqual({ sent: 3, bounces: 1, complaints: 1 });
  });

  it("counts one customer's report once, however many businesses wrote to them", async () => {
    const kims = await shopOf("Kim's group", "kims", other);
    await sent(joes, 1);
    await setClock("");
    await sent(kims, 1);
    for (const [reason, counted] of [
      ["complaint", { bounces: 0, complaints: 1 }],
      ["bounce", { bounces: 1, complaints: 0 }],
    ] as const) {
      await db.exec("savepoint fresh");
      await reported({ stopped: { fingerprint: key(1), reason } });
      expect(await watch(), reason).toEqual([]);
      expect(await monitor()).toMatchObject({
        rates: { sent: 2, ...counted },
        // Both went out, so neither was cancelled.
        requests: { cancelled: 0 },
      });
      await db.exec("rollback to fresh");
    }
  });

  it("keeps counting everyone's after an account that had its own incident closed", async () => {
    await sent(joes, 3);
    await db.exec(`insert into public.review_incidents(kind,scope,opened_at,fixed_at,closed_at)
      values('rates','organization',now(),now()+interval '30 days',now())`);
    for (const n of [1, 2]) await reported({ stopped: { fingerprint: key(n), reason: "bounce" } });
    expect((await watch()).map((alert) => alert.scope).sort()).toEqual(["organization", "service"]);
  });

  it("forgets a bounce after thirty days", async () => {
    await sent(joes, 3);
    for (const n of [1, 2]) await reported({ stopped: { fingerprint: key(n), reason: "bounce" } });
    await db.exec("savepoint fresh");
    await sinceSent(29 * 24);
    expect(kinds(await watch())).toEqual(["rates", "rates"]);
    await db.exec("rollback to fresh");
    await sinceSent(31 * 24);
    expect(await watch()).toEqual([]);
  });

  it("is advice at half the provider's limit and a pause at three quarters", async () => {
    await sent(joes, 2);
    for (const n of [1, 2]) await reported({ stopped: { fingerprint: key(n), reason: "bounce" } });
    // Two bounces of 80 are 2.5%, and two of 66 are just over 3%, where the limit is 4%.
    const others = (count: number) =>
      db.query(
        `with made as (insert into public.review_links(location_id,transaction_id,form)
             select $1,gen_random_uuid(),$2 from generate_series(1,$3) returning token,transaction_id)
         insert into public.review_consents(invitation,business_key,location_id,transaction_id,address_key,
             consent_at,consent_version,zone,adult,nc_resident,verified_at,outcome,expires_at,sample_at)
           select token,'k',$1,transaction_id,token::text,now(),'2026-12-26','America/New_York',true,true,
             now(),'sample_unsent',now()+interval '3 years',now() from made`,
        [joes.location, FORM, count],
      );
    await others(64);
    await db.exec("savepoint fewer");
    expect(kinds(await watch())).toEqual(["rates", "rates"]);
    await db.exec("rollback to fewer");
    await others(14);
    expect(await watch()).toEqual([]);
    expect((await monitor()).rates).toEqual({ sent: 80, bounces: 2, complaints: 0 });
    expect(await advisories()).toContain("rates");
  });

  it("counts only what followed the fix", async () => {
    await sent(joes, 3, "failed");
    const [alert] = await watch();
    if (!alert) throw new Error("No alert");
    const { id } = alert;
    await did({ step: "fixed", id });
    await did({ step: "retested", id });
    await did({ step: "close", id });
    expect(await watch()).toEqual([]);
    expect((await paused(joes))?.paused).toBe(false);
  });
});

describe("telling the operator", () => {
  it("tells of each once, and again when there is more of it", async () => {
    const one1 = await verified(joes);
    const two = await verified(joes, SAM);
    const stop = (request: Request) =>
      db.query(
        `insert into public.business_review_stops
           select business_key,fingerprint from public.review_mail_choices where receipt=$1`,
        [request.receipt],
      );
    await stop(one1);
    const [first] = await worker<Alert[]>("public.watch_reviews($1)", [STOP_KEY]);
    // Not told yet, so it is said again.
    expect(await worker<Alert[]>("public.watch_reviews($1)", [STOP_KEY])).toEqual([first]);
    await worker("public.review_incidents_alerted($1)", [[first?.id]]);
    expect(await worker<Alert[]>("public.watch_reviews($1)", [STOP_KEY])).toEqual([]);
    await did({ step: "fixed", id: first?.id });
    await stop(two);
    expect(await worker<Alert[]>("public.watch_reviews($1)", [STOP_KEY])).toEqual([first]);
    // More of it undoes the fix.
    expect((await monitor()).incidents).toMatchObject([{ references: 2, fixed_at: null }]);
  });
});

describe("rehearsing an incident", () => {
  it("takes a wrong recipient from containment to a tested recovery, in order and dated", async () => {
    const waiting = await verified(joes);
    await db.query("update public.review_links set issued_at=now()-interval '2 minutes'");
    const { id, suspension_id } = await did({ step: "report", kind: "misdirected" });
    expect(await outcomeOf(waiting)).toEqual(SUSPENDED);
    const reinstate = { step: "reinstate", id: suspension_id, reason: "resolved" };

    // Nothing lifts the suspension, and nothing closes the incident, before its steps are taken.
    expect((await work(reinstate))?.refused).toBe("incident");
    expect(await refusal({ step: "close", id })).toBe("not_escalated");
    expect(await refusal({ step: "assess", id, notify: "required" })).toBe("no_counsel");
    await did({ step: "owner", id });
    expect(await refusal({ step: "close", id })).toBe("not_escalated");
    await did({ step: "counsel", id });
    expect(await refusal({ step: "close", id })).toBe("not_assessed");
    expect(await refusal({ step: "notified", id })).toBe("nobody_to_notify");
    await did({ step: "assess", id, notify: "required" });
    expect(await refusal({ step: "close", id })).toBe("not_notified");
    await did({ step: "notified", id });
    expect(await refusal({ step: "close", id })).toBe("not_fixed");
    expect(await refusal({ step: "retested", id })).toBe("not_fixed");
    await did({ step: "fixed", id });
    expect(await refusal({ step: "close", id })).toBe("not_retested");
    await did({ step: "retested", id });
    const closed = await did({ step: "close", id });
    expect(Object.entries(closed).filter(([name, at]) => name.endsWith("_at") && !at)).toEqual([
      ["alerted_at", null],
    ]);
    expect(await refusal({ step: "fixed", id })).toBe("closed");

    // Closing starts nothing. Lifting the suspension is a decision of its own.
    expect(await suspensions()).toHaveLength(1);
    await later(-1);
    expect((await work(reinstate))?.refused).toBeNull();
    expect(await offered(waiting.token)).toBe(false);
    expect(await offered(await invite(joes))).toBe(true);

    const record = await rows<{ actor_id: string; detail: { step: string } }>(
      "select actor_id,detail from public.operator_actions where action='review_incident' order by created_at,id",
    );
    expect(record.map((row) => row.detail.step).sort()).toEqual(
      ["report", "owner", "counsel", "assess", "notified", "fixed", "retested", "close"].sort(),
    );
    expect(record.every((row) => row.actor_id === operator)).toBe(true);
  });

  it("will not close before what waits has ended", async () => {
    const waiting = await verified(joes);
    await breakStops();
    await STOPS.everyone?.(waiting);
    // The sweep suspends first, and ends what waits in a transaction of its own.
    const [alert] = await worker<Alert[]>("public.watch_reviews($1)", [STOP_KEY]);
    const id = alert?.id;
    for (const step of ["owner", "counsel"]) await did({ step, id });
    await did({ step: "assess", id, notify: "not_required" });
    for (const step of ["fixed", "retested"]) await did({ step, id });
    expect(await refusal({ step: "close", id })).toBe("not_contained");
    await worker("public.contain_reviews()");
    expect(await outcomeOf(waiting)).toEqual(SUSPENDED);
    await did({ step: "close", id });
  });

  it("undoes the fix and the decision about notice when there is more of it", async () => {
    const [one1, two] = [await verified(joes), await verified(joes, SAM)];
    expect(
      await incident({ step: "report", kind: "misdirected", reference: crypto.randomUUID() }),
    ).toEqual({ incident: null, references: null, refused: "no_reference" });
    expect(await suspensions()).toEqual([]);
    const first = { step: "report", kind: "misdirected", reference: one1.action };
    const { id } = await did(first);
    const settle = async () => {
      for (const step of ["owner", "counsel"]) await did({ step, id });
      await did({ step: "assess", id, notify: "not_required" });
      for (const step of ["fixed", "retested"]) await did({ step, id });
    };
    // Said again, with a reference or without one, it is one more wrong recipient.
    for (const again of [
      { ...first, reference: two.action },
      { step: "report", kind: "misdirected" },
    ]) {
      await settle();
      expect(await did(again)).toMatchObject({
        id,
        references: 2,
        assessed_at: null,
        notify: null,
        fixed_at: null,
        retested_at: null,
      });
      expect(await refusal({ step: "close", id })).toBe("not_assessed");
    }
    expect((await incident({ step: "look", id }))?.references).toEqual([one1.action, two.action]);
    await settle();
    await did({ step: "close", id });
  });

  it("takes a sensitive attachment through the same steps while the location is paused", async () => {
    const { id } = await did({
      step: "report",
      kind: "sensitive_intake",
      location_id: joes.location,
    });
    expect(await refusal({ step: "close", id })).toBe("not_escalated");
    for (const step of ["owner", "counsel"]) await did({ step, id });
    expect(await refusal({ step: "close", id })).toBe("not_assessed");
    await did({ step: "assess", id, notify: "not_required" });
    await did({ step: "fixed", id });
    await did({ step: "retested", id });
    expect((await paused(joes))?.paused).toBe(true);
    await did({ step: "close", id });
    expect((await paused(joes))?.paused).toBe(false);
  });

  it("will not close while the database still finds the fault", async () => {
    await verified(joes);
    await db.query("update public.review_addresses set delete_at=now()-interval '1 hour'");
    const [alert] = await watch();
    if (!alert) throw new Error("No alert");
    const { id } = alert;
    await did({ step: "fixed", id });
    await did({ step: "retested", id });
    expect(await refusal({ step: "close", id })).toBe("still_wrong");
    await db.query("delete from public.review_addresses");
    await did({ step: "close", id });
  });

  it("shows the references only to a recorded look, and never a customer", async () => {
    const waiting = await verified(joes);
    await report(waiting, "delivered");
    const [alert] = await watch();
    const shown = JSON.stringify([alert, await monitor()]);
    expect(shown).not.toContain(waiting.action);
    const looked = await incident({ step: "look", id: alert?.id });
    expect(looked?.references).toEqual([waiting.action]);
    expect(JSON.stringify([shown, looked])).not.toMatch(/@|a{64}/);
    expect(
      await rows(
        "select detail->>'step' as step from public.operator_actions where action='review_incident'",
      ),
    ).toEqual([{ step: "look" }]);
  });
});

describe("the counts", () => {
  it("adds up what became of each invitation", async () => {
    const [delivered, uncertain, retried] = [
      await verified(joes),
      await verified(joes, SAM),
      await verified(joes, KIM),
    ];
    const cancelled = await verified(joes, key(1));
    const excluded = await verified(joes, key(2));
    await reported({ choice: cancelled.receipt, scope: "cancel" });
    await db.query(
      "update public.actions set status='declined',declined_at=now(),decline_reason='Refund' where id=$1",
      [excluded.action],
    );
    const typed = await invite(joes);
    expect(await prepare(typed, crypto.randomUUID(), key(3))).toBe(true);
    await db.query(
      "update public.review_mail_choices set expires_at=expires_at-interval '10 minutes' where invitation=$1",
      [typed],
    );
    await invite(joes);
    await approve(joes);
    // Asked by this organization already, so the handoff is withheld.
    const repeated = await verified(joes, key(4));
    await approve(joes);
    await db.query(
      "insert into public.asked_addresses(organization_id,fingerprint) values($1,$2)",
      [joes.org, key(4)],
    );
    await morning(delivered);
    await handoff(delivered, "accepted");
    await report(delivered, "delivered");
    await handoff(uncertain, "unknown");
    await handoff(retried, "temporary");
    await handoff(retried, "accepted", 2);
    expect(await handoff(repeated, "accepted")).toBeNull();
    expect(await handoff(repeated, "accepted")).toBeNull();

    const { requests, businesses, rates } = await monitor();
    expect(requests).toEqual({
      invitations: 8,
      code_requests: 7,
      verified: 6,
      abandoned: 1,
      retries: 1,
      handed_over: 3,
      delivered: 1,
      unresolved: 2,
      failed: 0,
      expired: 0,
      cancelled: 1,
      excluded: 1,
      duplicates_prevented: 1,
    });
    expect(businesses).toEqual({ active: 1, paused: 0, suspended: 0 });
    expect(rates).toEqual({ sent: 3, bounces: 0, complaints: 0 });
  });

  it("counts a business once, as suspended before paused", async () => {
    const kims = await shopOf("Kim's group", "kims", other);
    await did({ step: "report", kind: "eligibility", location_id: kims.location });
    expect((await monitor()).businesses).toEqual({ active: 1, paused: 1, suspended: 0 });
    // A real business counts too, though nothing is sent for one yet.
    await db.query("update public.organizations set is_test=false where id=$1", [kims.org]);
    expect((await monitor()).businesses).toEqual({ active: 1, paused: 1, suspended: 0 });
    await take(atLocation(kims));
    expect((await monitor()).businesses).toEqual({ active: 1, paused: 0, suspended: 1 });
  });
});

describe("what deserves a look", () => {
  it("names unusual exclusions, renewals, uncertainty and used up capacity", async () => {
    expect(await advisories()).toEqual([]);
    const requests: Request[] = [];
    for (let n = 1; n <= 5; n++) requests.push(await verified(joes, key(n)));
    const decline = (request: Request | undefined) =>
      db.query(
        "update public.actions set status='declined',declined_at=now(),decline_reason='Refund' where id=$1",
        [request?.action],
      );
    for (const request of requests.slice(1)) await decline(request);
    expect(await advisories()).toEqual([]);
    await decline(requests[0]);
    expect(await advisories()).toEqual(["exclusions"]);
    // The owner is not told of a pattern the operator has yet to ask about.
    expect((await paused(joes))?.watch).toEqual([]);

    await db.query(
      `insert into public.allowance_use(organization_id,kind,month,used)
         values($1,'review_requests',date_trunc('month',now() at time zone 'UTC')::date,79)`,
      [joes.org],
    );
    expect(await advisories()).toEqual(["exclusions"]);
    await db.query("update public.allowance_use set used=80");
    expect(await advisories()).toEqual(["capacity", "exclusions"]);
  });

  it("leaves alone a business that left out fewer than three in ten", async () => {
    const requests: Request[] = [];
    for (let n = 1; n <= 17; n++) {
      requests.push(await verified(joes, key(n)));
      // Another morning each time, as one has only so many places.
      await db.exec("update public.review_links set reserved_for=reserved_for+interval '1 day'");
    }
    const decline = (some: Request[]) =>
      db.query(
        "update public.actions set status='declined',declined_at=now(),decline_reason='Refund' where id=any($1)",
        [some.map((request) => request.action)],
      );
    await decline(requests.slice(0, 5));
    expect(await advisories()).toEqual([]);
    await decline(requests.slice(5, 6));
    expect(await advisories()).toEqual(["exclusions"]);
  });

  it.each([
    [
      "an agreement due within 30 days",
      "merchant_setups set accepted_at=now()-interval '336 days'",
    ],
    ["an agreement that ran out", "merchant_setups set accepted_at=now()-interval '400 days'"],
    ["a verification that ran out", "business_reviews set reviewed_at=now()-interval '400 days'"],
  ])("names %s", async (_what, change) => {
    expect(await advisories()).toEqual([]);
    await db.exec("alter table public.business_reviews disable trigger user");
    await db.exec(`update public.${change}`);
    expect(await advisories()).toEqual(["renewal"]);
  });

  it("names a marketing stop the business did not carry out, until it has", async () => {
    await db.exec(`insert into public.marketing_routes(business_key,digest,completion_window)
      values(sha256('joes'::bytea),sha256('x'::bytea),interval '1 day')`);
    await db.query(
      `insert into public.marketing_stops(business_key,fingerprint,customer,requested_at,due_at)
         values(sha256('joes'::bytea),$1,gen_random_uuid(),now(),now())`,
      [JANE],
    );
    expect(await monitor()).toMatchObject({ failed_stops: 0, advisories: [] });
    await db.exec("update public.marketing_stops set failed_at=now()");
    expect(await monitor()).toMatchObject({
      failed_stops: 1,
      advisories: [{ kind: "stops", organization: "Joe's group" }],
    });
    await db.exec("update public.marketing_stops set completed_at=now()");
    expect(await monitor()).toMatchObject({ failed_stops: 0, advisories: [] });
  });

  it("names two deliveries nobody can confirm", async () => {
    await sent(joes, 2, "unknown");
    expect(await advisories()).toContain("uncertain");
  });

  it("asks for a dated review of each quarter that ended, once", async () => {
    await setClock("2026-12-31T23:59:00Z");
    expect((await monitor()).quarter).toBeNull();
    await setClock("2027-01-01T00:00:00Z");
    expect(await monitor()).toMatchObject({
      quarter: "2026-10-01",
      advisories: [{ kind: "quarter" }],
    });
    expect(await incident({ step: "quarter" })).toMatchObject({ refused: null });
    expect((await monitor()).quarter).toBeNull();
    expect(await refusal({ step: "quarter" })).toBe("reviewed");
    await setClock("2027-04-01T00:00:00Z");
    expect((await monitor()).quarter).toBe("2027-01-01");
  });
});

describe("enforcement", () => {
  it("limits how fast one location makes invitations, and lets a link be opened again", async () => {
    const branch = { ...joes, location: await locationOf(joes.org, "branch") };
    const fill = (count: number, minutes: number) =>
      db.query(
        `insert into public.review_links(location_id,transaction_id,form,issued_at)
           select $1,gen_random_uuid(),$2,now()-make_interval(mins=>$4) from generate_series(1,$3)`,
        [joes.location, FORM, count, minutes],
      );
    await fill(59, 5);
    const transaction = crypto.randomUUID();
    const token = await invite(joes, transaction);
    expect(await advisories()).toEqual([]);
    await expect(invite(joes)).rejects.toMatchObject({ code: "NC017" });
    expect(await invite(joes, transaction)).toBe(token);
    expect(await invite(branch)).toBeTruthy();
    await fill(40, 120);
    expect(await advisories()).toEqual(["volume"]);
    expect((await paused(joes))?.watch).toEqual(["volume"]);
    expect((await paused(branch))?.watch).toEqual([]);
    await db.query("update public.review_links set issued_at=now()-interval '2 hours'");
    expect(await invite(joes)).toBeTruthy();
    await fill(98, 120);
    expect(await invite(joes)).toBeTruthy();
    await expect(invite(joes)).rejects.toMatchObject({ code: "NC017" });
  });

  it("ends access when a confirmed breach is made again, unless it was an error", async () => {
    const first = await take(atLocation(joes));
    await lift(first.id, "in_error");
    const second = await take(atOrganization(joes));
    expect((await monitor()).ended).toEqual([]);
    expect(await paused(joes)).toMatchObject({ ended: false });
    await lift(second.id, "corrected");
    // Another kind of trouble is not a repeat of it.
    const volume = await take(atLocation(joes, "volume"));
    await lift(volume.id, "resolved");

    const third = await take(atLocation(joes, "abuse"));
    expect((await monitor()).ended).toEqual([third.id]);
    expect(await paused(joes)).toMatchObject({ ended: true });
    for (const reason of ["corrected", "resolved"])
      expect((await work({ step: "reinstate", id: third.id, reason }))?.refused).toBe("final");
    await lift(third.id, "in_error");
    expect(await paused(joes)).toMatchObject({ ended: false });
  });

  it("takes an appeal turned down as confirmation, and an open one as none", async () => {
    const branch = { ...joes, location: await locationOf(joes.org, "branch") };
    const first = await take(atLocation(joes, "consent"));
    await db.exec("savepoint fresh");
    await take(atLocation(branch, "abuse"));
    expect((await monitor()).ended).toEqual([]);
    await db.exec("rollback to fresh");
    await ask("authenticated", owner, "public.appeal_review_suspension($1,$2)", [
      first.id,
      "We asked everybody who came in on Monday.",
    ]);
    await db.exec("savepoint appealed");
    await take(atLocation(branch, "abuse"));
    expect((await monitor()).ended).toEqual([]);
    await db.exec("rollback to appealed");
    await take({ step: "reject", id: first.id, reason: "unsupported" });
    const second = await take(atLocation(branch, "abuse"));
    expect((await monitor()).ended).toEqual([second.id]);
  });

  it("does not count trouble that broke no term as the first breach", async () => {
    await lift((await take(atLocation(joes, "volume"))).id, "resolved");
    await take(atLocation(joes, "consent"));
    expect((await monitor()).ended).toEqual([]);
  });

  it("tells no other account of the business that this one's access ended", async () => {
    await lift((await take(atLocation(joes))).id);
    await take(atLocation(joes));
    const again = await shopOf("Joe again", "joes", other);
    expect(await paused(joes)).toMatchObject({ ended: true });
    expect(await paused(again)).toMatchObject({ ended: false });
  });

  it("knows the same business again under another account", async () => {
    await lift((await take(atLocation(joes))).id);
    await db.query(
      "update public.business_reviews set current_review=false,location_id=null where location_id=$1",
      [joes.location],
    );
    const again = await shopOf("Joe again", "joes", other);
    const made = await take(atLocation(again));
    expect((await monitor()).ended).toEqual([made.id]);
  });
});

describe("who may see and do it", () => {
  it("is the operator's alone, and the owner reads only their own notice", async () => {
    await did({ step: "report", kind: "complaints" });
    for (const user of [owner, other, null]) {
      expect(await ask("authenticated", user, "public.operator_review_monitor()")).toBeNull();
      expect(await incident({ step: "report", kind: "breach" }, user)).toBeNull();
    }
    expect(await suspensions()).toEqual([]);
    for (const user of [other, admin, operator]) expect(await paused(joes, user)).toBeNull();
    await db.query(
      "insert into public.memberships(organization_id,user_id,role) values($1,$2,'admin')",
      [joes.org, admin],
    );
    expect(await paused(joes, admin)).toBeNull();
    for (const [role, sql] of [
      ["authenticated", "public.watch_reviews(null)"],
      ["authenticated", "public.contain_reviews()"],
      ["authenticated", "public.review_incidents_alerted('{}')"],
      ["authenticated", "public.review_monitor()"],
      ["anon", "public.operator_review_monitor()"],
      ["anon", "public.operator_review_incident('{}')"],
      ["anon", `public.review_notices_at('${joes.location}')`],
      ["service_role", "public.open_review_incident('breach',null,null,'{}')"],
      ["service_role", "public.operator_review_monitor()"],
      ["service_role", "public.operator_review_incident('{}')"],
      ["service_role", `public.review_notices_at('${joes.location}')`],
    ] as const)
      await expect(ask(role, owner, sql), sql).rejects.toMatchObject({ code: "42501" });
    for (const role of ["anon", "authenticated", "service_role"])
      for (const sql of [
        "select * from public.review_incidents",
        "delete from public.review_incidents",
        "insert into public.review_incidents(kind,scope,opened_at) values('breach','service',now())",
      ])
        await expect(
          as(role, operator, () => rows(sql)),
          role,
        ).rejects.toMatchObject({
          code: "42501",
        });
  });

  it("answers nothing for a place or an incident that is not there", async () => {
    const nowhere = crypto.randomUUID();
    expect(
      await incident({ step: "report", kind: "eligibility", location_id: nowhere }),
    ).toBeNull();
    expect(await incident({ step: "look", id: nowhere })).toBeNull();
  });

  it("keeps the record when the business's account is gone, and pauses nobody for it", async () => {
    const kims = await shopOf("Kim's group", "kims", other);
    await did({ step: "report", kind: "eligibility", location_id: joes.location });
    await db.query("delete from public.organizations where id=$1", [joes.org]);
    expect((await monitor()).incidents).toMatchObject([
      { kind: "eligibility", scope: "location", organization: null, location: null },
    ]);
    expect(await paused(kims)).toMatchObject({ paused: false });
  });
});
