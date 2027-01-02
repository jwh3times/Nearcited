import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Privacy requests from filing to verified completion (ADR 0041), on a controlled clock. The
 * customer comes in as the worker's fingerprint of a mailbox they proved they control. The operator
 * works each request without being told whose it is.
 */

const migrationsDir = join(import.meta.dirname, "../../../supabase/migrations");
const shim = readFileSync(join(import.meta.dirname, "supabase-shim.sql"), "utf8");
const owner = "a0000000-0000-4000-8000-000000000001";
const tacoOwner = "b0000000-0000-4000-8000-000000000002";
const admin = "c0000000-0000-4000-8000-000000000003";
const operator = "e0000000-0000-4000-8000-000000000005";
const JANE = "a".repeat(64);
const SAM = "b".repeat(64);
/** A Friday, at three in the afternoon in Raleigh. */
const FRIDAY = "2026-12-18T20:00:00.000Z";

interface Case {
  id: string;
  business: string | null;
  kind: string;
  subject: string | null;
  received_at: string;
  ack_due_at: string;
  acknowledged_at: string | null;
  jurisdiction: string | null;
  complex: boolean;
  legal_due_on: string | null;
  due_at: string;
  overdue: boolean;
  carried_out_at: string | null;
  help: { party: string; asked_at: string; confirmed_at: string | null }[];
  breach_at: string | null;
  breach_assessed_at: string | null;
  closed_at: string | null;
  outcome: string | null;
  reason: string | null;
  kept: string[];
  appealed_at: string | null;
}
interface Held {
  unsent: number;
  addresses: number;
  links: number;
  consents: number;
  repeat: boolean;
  opted_out: boolean;
  marketing: boolean;
}
interface Answer {
  state: string;
  ack_due_at: string;
  due_at: string;
  closed_at: string | null;
  outcome: string | null;
  reason: string | null;
  kept: string[];
  appeal_until: string | null;
  appealed_at: string | null;
  consents: { consent_at: string; corrections: string[]; expires_at: string }[] | null;
  consents_until: string | null;
}
interface Filed {
  id: string;
  kind: string;
  answer: Answer | null;
}
interface Shop {
  org: string;
  location: string;
  review: string;
  key: string;
}

let db: PGlite;
let pizza: Shop;
let tacos: Shop;

async function as<T>(role: string, userId: string | null, run: () => Promise<T>): Promise<T> {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? ""]);
  await db.exec(`savepoint caller; set role ${role}`);
  try {
    return await run();
  } catch (error) {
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
const iso = (at: string | null | undefined) => (at ? new Date(at).toISOString() : at);

/** Sets the one clock every deadline is measured by. */
const at = (instant: string) =>
  db.query("select set_config('test.review_clock',$1,false)", [instant]);

async function location(org: string, name: string, website: string, key: string): Promise<Shop> {
  const { id } = await one<{ id: string }>(
    `insert into public.locations (organization_id,name,website,city,time_zone,primary_category)
     values ($1,$2,$3,'Raleigh','America/New_York','Pizza restaurant') returning id`,
    [org, name, website],
  );
  const { id: review } = await one<{ id: string }>(
    `insert into public.business_reviews
       (organization_id,location_id,business_key,status,restricted,facts,evidence)
     values ($1,$2,sha256(convert_to($3,'UTF8')),'verified',false,'\\x00','{}') returning id`,
    [org, id, key],
  );
  return { org, location: id, review, key };
}
async function organization(name: string, ownedBy: string) {
  const { id } = await one<{ id: string }>(
    "insert into public.organizations (name,created_by,is_test) values ($1,$2,true) returning id",
    [name, ownedBy],
  );
  await db.query(
    "insert into public.memberships(organization_id,user_id,role) values ($1,$2,'owner')",
    [id, ownedBy],
  );
  await db.query("select public.apply_plan($1,'pro',6)", [id]);
  return id;
}

/** An invitation whose code went to a mailbox, with its address held, verified unless told not to. */
async function request(shop: Shop, fingerprint: string, verified = true) {
  const receipt = crypto.randomUUID();
  const { token } = await one<{ token: string }>(
    `insert into public.review_links
       (location_id,transaction_id,form,zone,transaction_day,review_id)
     values ($1,gen_random_uuid(),'https://g.page/r/x/review','America/New_York',
       (public.review_clock() at time zone 'America/New_York')::date,$2) returning token`,
    [shop.location, shop.review],
  );
  await db.query(
    `insert into public.review_mail_choices(receipt,invitation,organization_id,business_key,fingerprint)
     values ($1,$2,$3,sha256(convert_to($4,'UTF8')),$5)`,
    [receipt, token, shop.org, shop.key, fingerprint],
  );
  await db.query(
    `insert into public.review_addresses(receipt,location_id,address,delete_at)
     values ($1,$2,'jane@example.test',public.review_clock()+interval '1 day')`,
    [receipt, shop.location],
  );
  if (verified) await verify({ receipt, token });
  return { receipt, token };
}
/** The code was entered, which is what records the consent. */
const verify = ({ receipt, token }: { receipt: string; token: string }) =>
  db.query(
    `update public.review_links set verified_at=public.review_clock(),
       reserved_for=public.review_clock()+interval '1 day',
       verification_key=repeat('c',64),requested_at=public.review_clock(),
       consent_version='2026-12-22',cancellation_receipt=$2 where token=$1`,
    [token, receipt],
  );
/** A month on: the signed links and the receipts behind them are gone. */
const linksExpire = () => db.exec("delete from public.review_mail_choices");
/** The request went out: the address is gone and the repeat check has begun. */
async function sent({ receipt, token }: { receipt: string; token: string }) {
  await db.query("delete from public.review_addresses where receipt=$1", [receipt]);
  await db.query(
    `update public.review_consents set sample_at=public.review_clock(),sample_response='accepted',
       -- As the handoff works it out.
       sample_match=(select sha256(m.business_key || convert_to(m.fingerprint,'UTF8'))
         from public.review_mail_choices m where m.receipt=$2) where invitation=$1`,
    [token, receipt],
  );
}

const PIZZA = { website: "joes.example" };
const TACOS = { website: "tacos.example" };
/** The customer's side, through the worker's one entry point. */
const customer = (fingerprint: string, place: object, change: object | null = null) =>
  as("service_role", null, () =>
    one<{ record: { business: string | null; filed: Filed[] } | null }>(
      "select public.privacy_record($1,$2,$3) as record",
      [fingerprint, JSON.stringify(place), change && JSON.stringify(change)],
    ),
  ).then((row) => row.record);
/** Files a request and returns its reference. */
async function file(
  kind: string,
  fingerprint = JANE,
  place: object = PIZZA,
  subject?: string,
  receipt?: string,
) {
  const record = await customer(fingerprint, place, {
    step: kind,
    ...(subject && { subject }),
    ...(receipt && { receipt }),
  });
  const filed = record?.filed.find((item) => item.kind === kind);
  if (!filed) throw new Error("Nothing was filed");
  return filed.id;
}
const answer = async (id: string, fingerprint = JANE, place: object = PIZZA) =>
  (await customer(fingerprint, place))?.filed.find((item) => item.id === id)?.answer;

const cases = (userId: string | null = operator, role = "authenticated") =>
  as(role, userId, () =>
    one<{ cases: Case[] | null }>("select public.operator_privacy_cases() as cases"),
  ).then((row) => row.cases);
const find = async (id: string) => {
  const found = (await cases())?.find((item) => item.id === id);
  if (!found) throw new Error("No such case");
  return found;
};

beforeAll(async () => {
  // Postgres takes the time from here too. `at` moves only the clock deadlines are measured by:
  // on the real date, everything filed below is gone once its three years are up.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(FRIDAY) });
  db = new PGlite();
  await db.exec(shim);
  for (const name of readdirSync(migrationsDir).sort())
    await db.exec(readFileSync(join(migrationsDir, name), "utf8"));
  await db.exec(`create or replace function public.review_clock() returns timestamptz
    language sql volatile set search_path='' as $$
      select coalesce(nullif(current_setting('test.review_clock',true),'')::timestamptz,clock_timestamp())
    $$`);
  await db.query(
    `insert into auth.users (id,email) values ($1,'owner@example.com'),($2,'tacos@example.com'),
       ($3,'admin@example.com'),($4,'operator@example.com')`,
    [owner, tacoOwner, admin, operator],
  );
  await db.query("insert into public.platform_roles (user_id,role) values ($1,'operator')", [
    operator,
  ]);
});
beforeEach(async () => {
  await db.exec("begin");
  await at(FRIDAY);
  pizza = await location(
    await organization("Joe's group", owner),
    "Joe's Pizza",
    "https://joes.example",
    "pizza",
  );
  tacos = await location(
    await organization("Taco group", tacoOwner),
    "Durham Tacos",
    "https://tacos.example",
    "tacos",
  );
  return async () => {
    await db.exec("rollback");
  };
});
afterAll(async () => {
  await db.close();
  vi.useRealTimers();
});

it("runs on the same day, whatever the date is", async () => {
  const { now } = await one<{ now: Date }>("select now() as now");
  expect(now.toISOString()).toBe(FRIDAY);
});

describe("filing a privacy request", () => {
  it("opens a case for the operator with its deadlines, skipping the weekend to acknowledge", async () => {
    const deletion = await find(await file("deletion"));
    expect(deletion).toMatchObject({
      business: "Joe's Pizza",
      kind: "deletion",
      subject: null,
      acknowledged_at: null,
      closed_at: null,
      overdue: false,
      help: [],
    });
    expect(iso(deletion.received_at)).toBe(FRIDAY);
    // Two business days after Friday is Tuesday. Seven calendar days is the next Friday.
    expect(iso(deletion.ack_due_at)).toBe("2026-12-22T20:00:00.000Z");
    expect(iso(deletion.due_at)).toBe("2026-12-25T20:00:00.000Z");
    for (const [kind, subject] of [
      ["access", undefined],
      ["correction", "declarations"],
    ] as const) {
      const other = await find(await file(kind, JANE, PIZZA, subject));
      expect(iso(other.due_at), kind).toBe("2027-01-01T20:00:00.000Z");
      expect(other.subject).toBe(subject ?? null);
    }
  });

  it("counts from Monday for a request filed on a weekend, and keeps the hour when the clocks change", async () => {
    await at("2026-12-19T15:00:00.000Z");
    expect(iso((await find(await file("access"))).ack_due_at)).toBe("2026-12-22T15:00:00.000Z");
    // The clocks go forward in Raleigh on Sunday 14 March 2027.
    await at("2027-03-12T20:00:00.000Z");
    const spring = await find(await file("deletion"));
    expect(iso(spring.ack_due_at)).toBe("2027-03-16T19:00:00.000Z");
    expect(iso(spring.due_at)).toBe("2027-03-19T19:00:00.000Z");
  });

  it("opens none for an opt-out the customer lifted", async () => {
    await customer(JANE, PIZZA, { step: "stop" });
    const record = await customer(JANE, PIZZA, { step: "resubscribe", version: "2026-12-22" });
    expect(record?.filed).toMatchObject([{ kind: "resubscribe", answer: null }]);
    expect(await cases()).toEqual([]);
  });

  it("keeps closed cases in view below the open ones, newest first and never late", async () => {
    const close = async (fingerprint: string) => {
      const id = await file("access", fingerprint);
      for (const change of [ACKNOWLEDGE, LOOK, DONE]) await take(id, change);
      return id;
    };
    const older = await close(JANE);
    await at("2026-12-19T20:00:00.000Z");
    const newer = await close(SAM);
    const open = await file("deletion", SAM);
    await at("2027-02-01T20:00:00.000Z");
    const listed = await cases();
    expect(listed?.map((item) => [item.id, item.overdue])).toEqual([
      [open, true],
      [newer, false],
      [older, false],
    ]);
  });

  it("lists cases to the operator alone, and never says whose they are", async () => {
    await request(pizza, JANE);
    await file("access");
    expect(JSON.stringify(await cases())).not.toMatch(/[a-f0-9]{64}|\\\\x|@/);
    for (const user of [owner, tacoOwner, admin]) expect(await cases(user)).toBeNull();
    for (const role of ["anon", "service_role"])
      await expect(cases(null, role), role).rejects.toThrow(/permission denied/);
  });
});

interface Stepped {
  case: Case;
  held: Held | null;
  refused: string | null;
}
const step = (
  id: string,
  change: object,
  userId: string | null = operator,
  role = "authenticated",
) =>
  as(role, userId, () =>
    one<{ result: Stepped | null }>("select public.operator_privacy_step($1,$2) as result", [
      id,
      JSON.stringify(change),
    ]),
  ).then((row) => row.result);
/** Takes a step that must go through. */
async function take(id: string, change: object) {
  const result = await step(id, change);
  expect(result, JSON.stringify(change)).toMatchObject({ refused: null });
  if (!result) throw new Error("Refused");
  return result;
}
const refusal = async (id: string, change: object) => (await step(id, change))?.refused;
const ACKNOWLEDGE = { step: "acknowledge", jurisdiction: "US-NC", legal_due_on: null };

describe("acknowledging a request and keeping its deadlines", () => {
  it("records where the customer lives and tells them it was acknowledged", async () => {
    const id = await file("access");
    expect(await answer(id)).toMatchObject({ state: "received" });
    expect(await refusal(id, { step: "look" })).toBe("not_acknowledged");
    await at("2026-12-21T15:00:00.000Z");
    const { case: item } = await take(id, ACKNOWLEDGE);
    expect(item).toMatchObject({ jurisdiction: "US-NC", complex: false });
    expect(iso(item.acknowledged_at)).toBe("2026-12-21T15:00:00.000Z");
    expect(await answer(id)).toMatchObject({ state: "acknowledged" });
    expect(await refusal(id, ACKNOWLEDGE)).toBe("acknowledged");
    await expect(
      step(await file("deletion"), { ...ACKNOWLEDGE, jurisdiction: "12 Main Street" }),
    ).rejects.toThrow(/check constraint/);
  });

  it("applies the law's deadline only where it is the earlier one", async () => {
    const sooner = await file("access");
    const { case: item } = await take(sooner, { ...ACKNOWLEDGE, legal_due_on: "2026-12-28" });
    // To the end of that day in Raleigh.
    expect(iso(item.due_at)).toBe("2026-12-29T05:00:00.000Z");
    const later = await file("deletion");
    const { case: other } = await take(later, { ...ACKNOWLEDGE, legal_due_on: "2027-02-01" });
    expect(iso(other.due_at)).toBe("2026-12-25T20:00:00.000Z");
    // A complex request gets thirty days, and the law's date still wins.
    const { case: longer } = await take(later, {
      step: "deadline",
      complex: true,
      legal_due_on: null,
    });
    expect(iso(longer.due_at)).toBe("2027-01-17T20:00:00.000Z");
    const { case: capped } = await take(later, {
      step: "deadline",
      complex: true,
      legal_due_on: "2027-01-04",
    });
    expect(iso(capped.due_at)).toBe("2027-01-05T05:00:00.000Z");
  });

  it("shows a missed deadline, and never moves one that has passed", async () => {
    const id = await file("deletion");
    const overdue = async () => (await find(id)).overdue;
    await at("2026-12-22T19:59:59.000Z");
    expect(await overdue()).toBe(false);
    await at("2026-12-22T20:00:00.000Z");
    expect(await overdue()).toBe(true);
    await take(id, ACKNOWLEDGE);
    expect(await overdue()).toBe(false);
    await at("2026-12-25T20:00:00.000Z");
    expect(await overdue()).toBe(true);
    const extend = { step: "deadline", complex: true, legal_due_on: null };
    expect(await refusal(id, extend)).toBe("too_late");
    // An earlier legal day can still be recorded, late as it is.
    const earlier = { step: "deadline", complex: false, legal_due_on: "2026-12-23" };
    expect(iso((await take(id, earlier)).case.due_at)).toBe("2026-12-24T05:00:00.000Z");
    expect(await overdue()).toBe(true);
  });

  it("lists the most pressing case first", async () => {
    const access = await file("access");
    const deletion = await file("deletion", SAM);
    const tied = await file("correction", JANE, TACOS, "visit");
    for (const id of [access, deletion]) await take(id, ACKNOWLEDGE);
    expect((await cases())?.map(({ id }) => id)).toEqual([tied, deletion, access]);
  });

  it("answers the operator alone and records each step without the customer in it", async () => {
    const id = await file("access");
    for (const user of [owner, tacoOwner, admin])
      expect(await step(id, ACKNOWLEDGE, user)).toBeNull();
    for (const role of ["anon", "service_role"])
      await expect(step(id, ACKNOWLEDGE, null, role), role).rejects.toThrow(/permission denied/);
    expect((await find(id)).acknowledged_at).toBeNull();
    expect(await step(crypto.randomUUID(), ACKNOWLEDGE)).toBeNull();
    // What a caller adds of their own never reaches the record.
    await take(id, { ...ACKNOWLEDGE, note: "jane@example.test asked" });
    await refusal(id, ACKNOWLEDGE);
    expect(
      await rows("select actor_id,organization_id,action,detail from public.operator_actions"),
    ).toEqual([
      {
        actor_id: operator,
        organization_id: null,
        action: "privacy_request",
        detail: { request: id, step: "acknowledge", jurisdiction: "US-NC" },
      },
    ]);
    await expect(step(id, { step: "erase" })).rejects.toThrow(/invalid step/);
  });
});

describe("asking for help with a request", () => {
  const help = (userId: string, org: string, role = "authenticated") =>
    as(role, userId, () =>
      one<{ help: Record<string, unknown>[] | null }>("select public.privacy_help($1) as help", [
        org,
      ]),
    ).then((row) => row.help);

  it("tells the owner only once their help is needed, and only what they need to act", async () => {
    await request(pizza, JANE);
    const id = await file("correction", JANE, PIZZA, "visit");
    await take(id, ACKNOWLEDGE);
    await take(id, { step: "ask", party: "resend" });
    expect(await help(owner, pizza.org)).toEqual([]);
    await take(id, { step: "ask", party: "merchant" });
    expect(await help(owner, pizza.org)).toEqual([
      {
        id,
        business: "Joe's Pizza",
        kind: "correction",
        subject: "visit",
        // The visit in question, so they can check it. Nothing about who the customer is.
        days: ["2026-12-18"],
        asked_at: expect.any(String),
        due_at: expect.any(String),
      },
    ]);
    // Nobody else: another business, a plain admin, the operator, someone signed out.
    expect(await help(tacoOwner, tacos.org)).toEqual([]);
    expect(await help(tacoOwner, pizza.org)).toBeNull();
    await db.query(
      "insert into public.memberships(organization_id,user_id,role) values ($1,$2,'admin')",
      [pizza.org, admin],
    );
    expect(await help(admin, pizza.org)).toBeNull();
    expect(await help(operator, pizza.org)).toBeNull();
    for (const role of ["anon", "service_role"])
      await expect(help(owner, pizza.org, role), role).rejects.toThrow(/permission denied/);

    await take(id, { step: "confirm", party: "merchant" });
    expect(await help(owner, pizza.org)).toEqual([]);
    expect((await find(id)).help).toMatchObject([
      { party: "merchant", confirmed_at: expect.any(String) },
      { party: "resend", confirmed_at: null },
    ]);
  });

  it("shows an owner only the days at their own locations, and only while they run the business", async () => {
    const other = await location(
      await organization("Second group", tacoOwner),
      "Joe's Two",
      "https://two.example",
      "pizza",
    );
    await request(pizza, JANE);
    await at("2026-12-21T20:00:00.000Z");
    await request(other, JANE);
    const id = await file("correction", JANE, PIZZA, "visit");
    await take(id, ACKNOWLEDGE);
    await take(id, { step: "ask", party: "merchant" });
    expect(await help(owner, pizza.org)).toMatchObject([{ days: ["2026-12-18"] }]);
    expect(await help(tacoOwner, other.org)).toMatchObject([{ days: ["2026-12-21"] }]);
    await db.query("update public.business_reviews set current_review=false where id=$1", [
      pizza.review,
    ]);
    expect(await help(owner, pizza.org)).toEqual([]);
  });

  it("waits again when the same party is asked again", async () => {
    const id = await file("access");
    await take(id, ACKNOWLEDGE);
    const party = "resend";
    await take(id, { step: "ask", party });
    await take(id, { step: "confirm", party });
    expect(await refusal(id, { step: "confirm", party })).toBe("not_asked");
    await take(id, { step: "ask", party });
    await take(id, { step: "look" });
    expect(await refusal(id, { step: "close", outcome: "done", reason: null })).toBe(
      "waiting_on_help",
    );
  });

  it("names no visit for a request that is not about one", async () => {
    await request(pizza, JANE);
    const id = await file("deletion");
    await take(id, ACKNOWLEDGE);
    await take(id, { step: "ask", party: "merchant" });
    expect(await help(owner, pizza.org)).toMatchObject([{ kind: "deletion", days: [] }]);
  });

  it("asks no business whose review was denied", async () => {
    const id = await file("deletion");
    await take(id, ACKNOWLEDGE);
    await db.query("update public.business_reviews set status='denied' where id=$1", [
      pizza.review,
    ]);
    expect(await refusal(id, { step: "ask", party: "merchant" })).toBe("no_owner");
  });

  it("confirms only what was asked, and asks no business that nobody verified now runs", async () => {
    const id = await file("deletion");
    await take(id, ACKNOWLEDGE);
    expect(await refusal(id, { step: "confirm", party: "merchant" })).toBe("not_asked");
    await db.query("update public.business_reviews set current_review=false where id=$1", [
      pizza.review,
    ]);
    expect(await refusal(id, { step: "ask", party: "merchant" })).toBe("no_owner");
    await expect(step(id, { step: "ask", party: "a friend" })).rejects.toThrow(/check constraint/);
  });
});

const LOOK = { step: "look" };
const CARRY_OUT = { step: "carry_out" };
const DONE = { step: "close", outcome: "done", reason: null };
const declined = (reason: string) => ({ step: "close", outcome: "declined", reason });
/** Files, acknowledges and looks up a request. */
async function looked(kind: string, fingerprint = JANE, place: object = PIZZA, subject?: string) {
  const id = await file(kind, fingerprint, place, subject);
  await take(id, ACKNOWLEDGE);
  const { held } = await take(id, LOOK);
  return { id, held };
}
const addresses = () =>
  rows<{ receipt: string }>("select receipt from public.review_addresses").then((found) =>
    found.map(({ receipt }) => receipt),
  );
const cancelled = () =>
  rows<{ receipt: string }>(
    "select receipt from public.review_mail_choices where cancelled_at is not null",
  ).then((found) => found.map(({ receipt }) => receipt));

describe("carrying a request out and verifying it with a second lookup", () => {
  it("deletes one mailbox's address at one business, ends what was waiting, and explains what stays", async () => {
    const mine = await request(pizza, JANE);
    const theirs = await request(pizza, SAM);
    const elsewhere = await request(tacos, JANE);
    const id = await file("deletion");
    await take(id, ACKNOWLEDGE);
    expect(await refusal(id, CARRY_OUT)).toBe("not_looked");
    expect(await refusal(id, DONE)).toBe("not_looked");
    const { held } = await take(id, LOOK);
    expect(held).toEqual({
      unsent: 1,
      addresses: 1,
      links: 1,
      consents: 1,
      repeat: false,
      opted_out: false,
      marketing: false,
    });
    expect(await refusal(id, DONE)).toBe("not_carried_out");
    await take(id, CARRY_OUT);
    expect((await addresses()).sort()).toEqual([theirs.receipt, elsewhere.receipt].sort());
    expect(await cancelled()).toEqual([mine.receipt]);

    const { case: item, held: after } = await take(id, DONE);
    expect(after).toMatchObject({ unsent: 0, addresses: 0, consents: 1 });
    expect(item).toMatchObject({ outcome: "done", reason: null, kept: ["evidence", "links"] });
    expect(await answer(id)).toMatchObject({
      state: "closed",
      outcome: "done",
      kept: ["evidence", "links"],
    });
    expect(await refusal(id, CARRY_OUT)).toBe("closed");
  });

  it("will not call a deletion done while the second lookup still finds the address", async () => {
    const mine = await request(pizza, JANE);
    const { id } = await looked("deletion");
    await take(id, CARRY_OUT);
    await db.query(
      `insert into public.review_addresses(receipt,location_id,address,delete_at)
       values ($1,$2,'jane@example.test',public.review_clock()+interval '1 day')`,
      [mine.receipt, pizza.location],
    );
    const blocked = await step(id, DONE);
    expect(blocked).toMatchObject({ refused: "still_held", held: { addresses: 1 } });
    expect((await find(id)).closed_at).toBeNull();
    await take(id, CARRY_OUT);
    await take(id, DONE);
    expect(await addresses()).toEqual([]);
  });

  it("explains the repeat check and the opt-out it keeps", async () => {
    await sent(await request(pizza, JANE));
    await customer(JANE, PIZZA, { step: "stop" });
    const { id, held } = await looked("deletion");
    expect(held).toMatchObject({ unsent: 0, repeat: true, opted_out: true });
    await take(id, CARRY_OUT);
    const { case: item } = await take(id, DONE);
    expect(item.kept).toEqual(["evidence", "repeat", "stop", "links"]);
    expect(
      await rows("select 1 as kept from public.business_review_stops where fingerprint=$1", [JANE]),
    ).toEqual([{ kept: 1 }]);
  });

  it("leaves alone a request the customer made after asking", async () => {
    const before = await request(pizza, JANE);
    const { id } = await looked("deletion");
    const since = await request(pizza, JANE);
    await take(id, CARRY_OUT);
    await take(id, DONE);
    expect(await addresses()).toEqual([since.receipt]);
    expect(await cancelled()).toEqual([before.receipt]);
  });

  it("ends what rested on a wrong declaration and marks the evidence, keeping what it says", async () => {
    const delivered = await request(pizza, JANE);
    await sent(delivered);
    const waiting = await request(pizza, JANE);
    const theirs = await request(pizza, SAM);
    const { id } = await looked("correction", JANE, PIZZA, "declarations");
    await take(id, CARRY_OUT);
    expect(await cancelled()).toEqual([waiting.receipt]);
    const evidence = (token: string) =>
      as("service_role", null, () =>
        one<{ record: Record<string, unknown> }>(
          "select public.review_consent($1,repeat('c',64)) as record",
          [token],
        ),
      ).then((row) => row.record);
    expect(await evidence(delivered.token)).toMatchObject({
      corrections: ["declarations"],
      adult: true,
      outcome: "sample_accepted",
      withdrawn_at: null,
    });
    expect(await evidence(waiting.token)).toMatchObject({ corrections: ["declarations"] });
    // An uncorrected record keeps the shape the Worker before this migration reads.
    expect(await evidence(theirs.token)).not.toHaveProperty("corrections");

    await db.query("update public.review_consents set corrections='{}' where invitation=$1", [
      delivered.token,
    ]);
    expect(await refusal(id, DONE)).toBe("still_held");
    await take(id, CARRY_OUT);
    await take(id, DONE);
  });

  it("releases an access answer only when it closes, with that mailbox's records alone", async () => {
    const mine = await request(pizza, JANE);
    await sent(mine);
    await request(pizza, SAM);
    await request(tacos, JANE);
    const { id } = await looked("access");
    expect(await refusal(id, CARRY_OUT)).toBe("nothing_to_do");
    expect(await answer(id)).toMatchObject({ state: "acknowledged", consents: null });
    // The links expire a month after the invitation. The answer must not go with them.
    await db.exec("update public.review_mail_choices set expires_at=now()-interval '1 second'");
    await take(id, DONE);
    const given = await answer(id);
    expect(given?.consents).toEqual([
      {
        consent_at: expect.any(String),
        verified_at: expect.any(String),
        consent_version: "2026-12-22",
        adult: true,
        nc_resident: true,
        withdrawn_at: null,
        outcome: "sample_accepted",
        corrections: [],
        expires_at: expect.any(String),
        location: "Joe's Pizza",
        transaction_id: expect.any(String),
        sent_at: expect.any(String),
      },
    ]);
    expect(iso(given?.consents_until)).toBe("2027-02-16T20:00:00.000Z");
    // An answer about what is held names all of it.
    expect((await answer(id))?.kept).toContain("evidence");
    expect(await answer(id, SAM)).toBeUndefined();
    expect(await answer(id, JANE, TACOS)).toBeUndefined();
  });

  it("declines only for a reason the records bear out", async () => {
    await request(pizza, JANE);
    const { id: held } = await looked("access");
    expect(await refusal(held, declined("nothing_held"))).toBe("still_held");
    const { id: empty, held: none } = await looked("access", SAM);
    expect(none).toMatchObject({ unsent: 0, addresses: 0, links: 0, consents: 0 });
    expect((await take(empty, declined("nothing_held"))).case).toMatchObject({
      outcome: "declined",
      reason: "nothing_held",
      kept: [],
    });
    expect(await answer(empty, SAM)).toMatchObject({ outcome: "declined", consents: null });

    const { id: disputed } = await looked("correction", JANE, PIZZA, "choice");
    await take(disputed, declined("accurate"));
    await expect(step(held, declined("accurate"))).rejects.toThrow(/invalid outcome/);
    await expect(step(held, declined("too busy"))).rejects.toThrow(/invalid outcome/);
    const { id: vacuous } = await looked("correction", SAM, PIZZA, "choice");
    await take(vacuous, CARRY_OUT);
    expect(await refusal(vacuous, DONE)).toBe("nothing_held");
  });

  it("does not close while the business or a processor has yet to confirm", async () => {
    const { id } = await looked("deletion");
    await take(id, { step: "ask", party: "merchant" });
    await take(id, { step: "ask", party: "resend" });
    await take(id, CARRY_OUT);
    await take(id, { step: "confirm", party: "merchant" });
    expect(await refusal(id, DONE)).toBe("waiting_on_help");
    await take(id, { step: "confirm", party: "resend" });
    await take(id, DONE);
  });

  it("leaves out an invitation someone else verified, though this mailbox tried its link too", async () => {
    const sams = await request(pizza, SAM);
    await db.query(
      `insert into public.review_mail_choices(receipt,invitation,organization_id,business_key,fingerprint)
       values (gen_random_uuid(),$1,$2,sha256(convert_to($3,'UTF8')),$4)`,
      [sams.token, pizza.org, pizza.key, JANE],
    );
    const { id, held } = await looked("access");
    expect(held).toMatchObject({ consents: 0, links: 1 });
    await take(id, DONE);
    expect((await answer(id))?.consents).toEqual([]);
  });

  it("will not call a deletion done while a request could still be sent", async () => {
    const mine = await request(pizza, JANE, false);
    const { id } = await looked("deletion");
    await take(id, CARRY_OUT);
    await db.query("update public.review_mail_choices set cancelled_at=null where receipt=$1", [
      mine.receipt,
    ]);
    expect(await step(id, DONE)).toMatchObject({
      refused: "still_held",
      held: { unsent: 1, addresses: 0 },
    });
  });

  it("says a stop to the business's other marketing is kept, once the customer asked for one", async () => {
    await db.query(
      `insert into public.marketing_routes(business_key,digest,verified_at,completion_window)
       values (sha256('pizza'::bytea),sha256('secret'::bytea),public.review_clock(),interval '7 days')`,
    );
    await db.query(
      `insert into public.marketing_stops(business_key,fingerprint,customer)
       values (sha256('pizza'::bytea),$1,gen_random_uuid())`,
      [JANE],
    );
    const { id, held } = await looked("deletion");
    expect(held).toMatchObject({ marketing: false });
    await db.exec(
      "update public.marketing_stops set requested_at=now(),due_at=now()+interval '7 days'",
    );
    expect((await take(id, LOOK)).held).toMatchObject({ marketing: true });
    await take(id, CARRY_OUT);
    expect((await take(id, DONE)).case.kept).toEqual(["marketing"]);
  });

  it("gives consent records in answer to an access request alone", async () => {
    await sent(await request(pizza, JANE));
    const { id } = await looked("deletion");
    await take(id, CARRY_OUT);
    await take(id, DONE);
    expect(await answer(id)).toMatchObject({
      kept: ["evidence", "repeat", "links"],
      consents: null,
    });
  });

  it("counts an opt-out made under an earlier link, which the customer is also shown", async () => {
    await db.query("select public.opt_out_address($1,$2)", [pizza.org, JANE]);
    const { id, held } = await looked("access");
    expect(held).toMatchObject({ opted_out: true, consents: 0 });
    expect(await refusal(id, declined("nothing_held"))).toBe("still_held");
  });
});

describe("finding everything the answer is about", () => {
  it("still finds a sent request's evidence once its link has expired", async () => {
    await sent(await request(pizza, JANE));
    await sent(await request(pizza, SAM));
    await sent(await request(tacos, JANE));
    await linksExpire();
    const { id, held } = await looked("access");
    expect(held).toMatchObject({ consents: 1, repeat: true, links: 0 });
    expect(await refusal(id, declined("nothing_held"))).toBe("still_held");
    await take(id, DONE);
    expect((await answer(id))?.consents).toHaveLength(1);
  });

  it("corrects the record though the link expired between the filing and the lookup", async () => {
    const mine = await request(pizza, JANE);
    const id = await file("correction", JANE, PIZZA, "visit");
    await linksExpire();
    await take(id, ACKNOWLEDGE);
    expect((await take(id, LOOK)).held).toMatchObject({ consents: 1 });
    await take(id, CARRY_OUT);
    await take(id, DONE);
    expect(await corrections(mine.token)).toEqual(["visit"]);
  });

  it("answers with a consent given between the lookup and the close", async () => {
    const mine = await request(pizza, JANE, false);
    const { id, held } = await looked("access");
    expect(held).toMatchObject({ consents: 0 });
    await verify(mine);
    await take(id, DONE);
    expect(await answer(id)).toMatchObject({ consents: [{ corrections: [] }] });
  });

  it("says so when it holds the address itself", async () => {
    await request(pizza, JANE);
    const { id } = await looked("access");
    await take(id, DONE);
    expect((await answer(id))?.kept).toEqual(["address", "evidence", "links"]);
  });

  it("gives the day a held record really ends", async () => {
    const mine = await request(pizza, JANE);
    await db.query(
      "update public.review_consents set hold_case=gen_random_uuid(),hold_until='2031-01-01' where invitation=$1",
      [mine.token],
    );
    const { id } = await looked("access");
    await take(id, DONE);
    expect(iso((await answer(id))?.consents?.[0]?.expires_at)).toMatch(/^20(30-12-31|31-01-01)/);
  });

  it("shows the operator where the customer said they live", async () => {
    expect(await find(await file("access", SAM))).toMatchObject({ declared: null });
    await request(pizza, JANE);
    expect(await find(await file("access"))).toMatchObject({ declared: "US-NC" });
  });
});

describe("counting only what is still held for the one mailbox", () => {
  it("counts no request already cancelled or released, so a deletion can close", async () => {
    await request(pizza, JANE, false);
    const { id, held } = await looked("deletion");
    expect(held).toMatchObject({ unsent: 1, consents: 0 });
    expect((await take(id, CARRY_OUT)).held).toMatchObject({ unsent: 0, addresses: 0 });
    await take(id, DONE);

    const expired = await request(pizza, SAM);
    await db.query(
      "update public.review_links set released_at=now(),release_reason='expire' where token=$1",
      [expired.token],
    );
    expect((await looked("access", SAM)).held).toMatchObject({ unsent: 0, consents: 1 });
  });

  it("counts no other mailbox's choices, or this one's at another business", async () => {
    await customer(SAM, PIZZA, { step: "stop" });
    await customer(JANE, TACOS, { step: "stop" });
    await db.query(
      "insert into public.opted_out_addresses(organization_id,fingerprint) values ($1,$2),($3,$4)",
      [pizza.org, SAM, tacos.org, JANE],
    );
    await db.exec(`insert into public.marketing_routes(business_key,digest,verified_at,completion_window)
      select sha256(convert_to(k,'UTF8')),sha256(convert_to(k,'UTF8')),now(),interval '7 days'
      from unnest(array['pizza','tacos']) k`);
    await db.query(
      `insert into public.marketing_stops(business_key,fingerprint,customer,requested_at,due_at)
       values (sha256('pizza'),$1,gen_random_uuid(),now(),now()+interval '7 days'),
         (sha256('tacos'),$2,gen_random_uuid(),now(),now()+interval '7 days')`,
      [SAM, JANE],
    );
    const { id, held } = await looked("access");
    expect(held).toMatchObject({ opted_out: false, marketing: false });
    await take(id, declined("nothing_held"));
    expect((await looked("access", SAM)).held).toMatchObject({ opted_out: true, marketing: true });
  });

  it("counts a consent given between the filing and the lookup", async () => {
    const mine = await request(pizza, JANE, false);
    const id = await file("access");
    await verify(mine);
    await take(id, ACKNOWLEDGE);
    expect((await take(id, LOOK)).held).toMatchObject({ consents: 1 });
  });

  it("names no location in an answer once nobody verified runs it", async () => {
    const mine = await request(pizza, JANE);
    const { id } = await looked("access");
    await take(id, DONE);
    await db.query("update public.business_reviews set current_review=false where id=$1", [
      pizza.review,
    ]);
    expect((await answer(id, JANE, { receipt: mine.receipt }))?.consents).toMatchObject([
      { location: null },
    ]);
  });
});

const corrections = (token: string) =>
  rows<{ corrections: string[] }>(
    "select corrections from public.review_consents where invitation=$1",
    [token],
  ).then(([row]) => row?.corrections);

describe("correcting the record the customer means", () => {
  it("touches only the request they chose, and names only its day to the owner", async () => {
    const wrong = await request(pizza, JANE);
    await at("2026-12-21T20:00:00.000Z");
    const right = await request(pizza, JANE);
    const id = await file("correction", JANE, PIZZA, "visit", wrong.receipt);
    await take(id, ACKNOWLEDGE);
    await take(id, { step: "ask", party: "merchant" });
    const asked = await as("authenticated", owner, () =>
      one<{ help: { days: string[] }[] }>("select public.privacy_help($1) as help", [pizza.org]),
    );
    expect(asked.help).toMatchObject([{ days: ["2026-12-18"] }]);
    await take(id, { step: "confirm", party: "merchant" });
    expect((await take(id, LOOK)).held).toMatchObject({ consents: 1, unsent: 1 });
    await take(id, CARRY_OUT);
    await take(id, DONE);
    expect(await corrections(wrong.token)).toEqual(["visit"]);
    expect(await corrections(right.token)).toEqual([]);
    expect(await cancelled()).toEqual([wrong.receipt]);
  });

  it("leaves alone a sent request they didn't choose, or made since", async () => {
    const chosen = await request(pizza, JANE);
    const other = await request(pizza, JANE);
    await sent(other);
    const one = await file("correction", JANE, PIZZA, "visit", chosen.receipt);
    for (const change of [ACKNOWLEDGE, LOOK, CARRY_OUT, DONE]) await take(one, change);
    expect(await corrections(chosen.token)).toEqual(["visit"]);
    expect(await corrections(other.token)).toEqual([]);

    await at("2026-12-18T21:00:00.000Z");
    const all = await file("correction", JANE, PIZZA, "declarations");
    await at("2026-12-19T20:00:00.000Z");
    const since = await request(pizza, JANE);
    await sent(since);
    for (const change of [ACKNOWLEDGE, LOOK, CARRY_OUT, DONE]) await take(all, change);
    expect(await corrections(other.token)).toEqual(["declarations"]);
    expect(await corrections(since.token)).toEqual([]);
  });

  it("marks a consent given between the lookup and carrying it out", async () => {
    const mine = await request(pizza, JANE, false);
    const { id } = await looked("correction", JANE, PIZZA, "visit");
    await verify(mine);
    await take(id, CARRY_OUT);
    await take(id, DONE);
    expect(await corrections(mine.token)).toEqual(["visit"]);
  });

  it("files nothing about a request that isn't the mailbox's own", async () => {
    const sams = await request(pizza, SAM);
    const elsewhere = await request(tacos, JANE);
    for (const { receipt } of [sams, elsewhere])
      await expect(file("correction", JANE, PIZZA, "visit", receipt)).rejects.toThrow(
        "Nothing was filed",
      );
  });

  it("keeps an earlier correction beside a later one", async () => {
    const mine = await request(pizza, JANE);
    for (const [index, subject] of ["visit", "declarations", "visit"].entries()) {
      await at(`2026-12-18T2${index}:30:00.000Z`);
      const { id } = await looked("correction", JANE, PIZZA, subject);
      await take(id, CARRY_OUT);
      await take(id, DONE);
    }
    expect(await corrections(mine.token)).toEqual(["visit", "declarations"]);
  });

  it("answers from the consent record, not from whatever else is held", async () => {
    // An opt-out and an address nobody verified, and no record of a consent.
    await customer(JANE, PIZZA, { step: "stop" });
    await request(pizza, JANE, false);
    const { id, held } = await looked("correction", JANE, PIZZA, "choice");
    expect(held).toMatchObject({ consents: 0, opted_out: true });
    await take(id, CARRY_OUT);
    expect(await refusal(id, DONE)).toBe("nothing_held");
    expect(await refusal(id, declined("accurate"))).toBe("nothing_held");
    await take(id, declined("nothing_held"));

    await request(pizza, SAM);
    const { id: sams } = await looked("correction", SAM, PIZZA, "choice");
    expect(await refusal(sams, declined("nothing_held"))).toBe("still_held");
  });
});

describe("asking again", () => {
  const filed = async () => (await customer(JANE, PIZZA))?.filed.length;
  it("files once while the first is open, and again for new data or after an answer", async () => {
    await request(pizza, JANE);
    const first = await file("deletion");
    await file("deletion");
    expect(await filed()).toBe(1);

    const since = await request(pizza, JANE);
    await file("deletion");
    expect(await filed()).toBe(2);
    const second = (await cases())?.find((item) => item.id !== first)?.id ?? "";
    for (const change of [ACKNOWLEDGE, LOOK, CARRY_OUT, DONE]) await take(second, change);
    expect(await addresses()).not.toContain(since.receipt);

    for (const change of [ACKNOWLEDGE, LOOK, CARRY_OUT, DONE]) await take(first, change);
    await file("deletion");
    expect(await filed()).toBe(3);
  });
});

describe("telling one filing from another on the same day", () => {
  it("files for each business, and for each request a correction is about, once", async () => {
    await file("deletion");
    await file("deletion", JANE, TACOS);
    expect(await cases()).toHaveLength(2);
    const [first, second] = [await request(pizza, JANE), await request(pizza, JANE)];
    for (const { receipt } of [first, second, second])
      await file("correction", JANE, PIZZA, "visit", receipt);
    expect(await cases()).toHaveLength(4);
  });

  it("takes nobody else's review request, or one at another business, for new data", async () => {
    await file("deletion");
    await request(pizza, SAM);
    await request(tacos, JANE);
    await file("deletion");
    expect(await cases()).toHaveLength(1);
  });
});

describe("appealing", () => {
  const appeal = (id: string, fingerprint = JANE, place: object = PIZZA) =>
    customer(fingerprint, place, { step: "appeal", request: id });

  it("reopens the customer's own closed request once, with thirty days to answer", async () => {
    await request(pizza, JANE);
    const { id } = await looked("correction", JANE, PIZZA, "choice");
    await appeal(id);
    expect(await answer(id)).toMatchObject({ state: "acknowledged", appeal_until: null });
    await take(id, declined("accurate"));
    expect(iso((await answer(id))?.appeal_until)).toBe("2027-02-16T20:00:00.000Z");

    // Another mailbox, or the same one at another business, cannot reach it.
    await appeal(id, SAM);
    await appeal(id, JANE, TACOS);
    expect(await answer(id)).toMatchObject({ state: "closed" });

    await at("2027-01-04T15:00:00.000Z");
    await appeal(id);
    expect(await answer(id)).toMatchObject({
      state: "received",
      outcome: null,
      reason: null,
      appeal_until: null,
      appealed_at: expect.any(String),
    });
    const item = await find(id);
    expect(iso(item.ack_due_at)).toBe("2027-01-06T15:00:00.000Z");
    expect(iso(item.due_at)).toBe("2027-02-03T15:00:00.000Z");
    // The first answer's lookup proves nothing about the second.
    await take(id, ACKNOWLEDGE);
    expect(await refusal(id, declined("accurate"))).toBe("not_looked");
    await take(id, LOOK);
    await take(id, declined("accurate"));
    expect(await answer(id)).toMatchObject({ state: "closed", appeal_until: null });
    await appeal(id);
    expect(await answer(id)).toMatchObject({ state: "closed" });
  });

  it("keeps its thirty days, and drops the first round's legal deadline", async () => {
    const id = await file("access");
    await take(id, { ...ACKNOWLEDGE, legal_due_on: "2026-12-28" });
    await take(id, LOOK);
    await take(id, DONE);
    await at("2027-01-04T15:00:00.000Z");
    await appeal(id);
    expect((await find(id)).legal_due_on).toBeNull();
    const { case: item } = await take(id, ACKNOWLEDGE);
    expect(item.complex).toBe(true);
    expect(iso(item.due_at)).toBe("2027-02-03T15:00:00.000Z");
    // Counted from the appeal, not from the first filing.
    const { case: routine } = await take(id, {
      step: "deadline",
      complex: false,
      legal_due_on: null,
    });
    expect(iso(routine.due_at)).toBe("2027-01-18T15:00:00.000Z");
  });

  it("has a deletion carried out again before it closes", async () => {
    await request(pizza, JANE);
    const { id } = await looked("deletion");
    await take(id, CARRY_OUT);
    await take(id, DONE);
    await appeal(id);
    expect(await answer(id)).toMatchObject({ kept: [] });
    await take(id, ACKNOWLEDGE);
    await take(id, LOOK);
    expect(await refusal(id, DONE)).toBe("not_carried_out");
  });

  it("takes none once sixty days have passed", async () => {
    const { id } = await looked("access");
    await take(id, DONE);
    expect((await answer(id))?.consents).toEqual([]);
    await at("2027-02-16T20:00:00.000Z");
    await appeal(id);
    expect(await answer(id)).toMatchObject({ state: "closed", appeal_until: null, consents: null });
    expect(await cases()).toEqual([]);
  });
});

describe("a suspected breach", () => {
  const ASSESS = { step: "assess", breach_case: "f0000000-0000-4000-8000-00000000000f" };

  it("goes to the top at once and holds the request open until it is assessed", async () => {
    const urgent = await file("deletion", SAM);
    const { id } = await looked("access");
    expect(await refusal(id, ASSESS)).toBe("no_breach");
    await take(id, { step: "breach" });
    expect((await cases())?.map((item) => item.id)).toEqual([id, urgent]);
    expect(await refusal(id, { step: "breach" })).toBe("breach_open");
    expect(await refusal(id, DONE)).toBe("breach_open");
    // Telling the customer is a decision for the owner and counsel, never a side effect.
    expect(await answer(id)).toMatchObject({ state: "acknowledged" });
    expect(JSON.stringify(await answer(id))).not.toContain("breach");
    await take(id, ASSESS);
    expect((await cases())?.map((item) => item.id)).toEqual([urgent, id]);
    await take(id, DONE);
  });

  it("can be suspected again after an assessment, which stands as it was recorded", async () => {
    const id = await file("access");
    await take(id, { step: "breach" });
    await take(id, ASSESS);
    expect(await refusal(id, ASSESS)).toBe("no_breach");
    await take(id, { step: "breach" });
    expect((await find(id)).breach_assessed_at).toBeNull();
    expect(await refusal(id, { step: "breach" })).toBe("breach_open");
  });

  it("can be raised before a request is acknowledged and after it is closed", async () => {
    const waiting = await file("deletion");
    await take(waiting, { step: "breach" });
    const { id } = await looked("access");
    await take(id, DONE);
    await take(id, { step: "breach" });
    // Above every open request without one.
    const other = await file("deletion", SAM);
    expect(
      (await cases())
        ?.map((item) => item.id)
        .slice(0, 2)
        .sort(),
    ).toEqual([id, waiting].sort());
    expect((await cases())?.at(-1)?.id).toBe(other);
    // Kept in view past the usual time.
    await at("2027-06-01T15:00:00.000Z");
    expect((await cases())?.map((item) => item.id).sort()).toEqual([id, waiting, other].sort());
  });
});

describe("watching, keeping and restoring", () => {
  const attention = (role = "service_role", user: string | null = null) =>
    as(role, user, () =>
      one<{ counts: Record<string, number> }>("select public.privacy_attention() as counts"),
    ).then((row) => row.counts);
  const sweep = () =>
    as("service_role", null, () => db.query("select public.drop_spent_contacts()"));

  it("gives the worker counts of what is late or urgent, and nothing else", async () => {
    const late = await file("deletion");
    await file("access", SAM);
    expect(await attention()).toEqual({ breaches: 0, unacknowledged: 0, overdue: 0 });
    await at("2026-12-22T20:00:00.000Z");
    expect(await attention()).toEqual({ breaches: 0, unacknowledged: 2, overdue: 0 });
    await take(late, ACKNOWLEDGE);
    await take(late, { step: "breach" });
    await at("2026-12-25T20:00:00.000Z");
    expect(await attention()).toEqual({ breaches: 1, unacknowledged: 1, overdue: 1 });
    // A closed request is late for nothing, however long ago it was due.
    await take(late, { step: "assess", breach_case: crypto.randomUUID() });
    await take(late, LOOK);
    await take(late, CARRY_OUT);
    await take(late, DONE);
    expect(await attention()).toEqual({ breaches: 0, unacknowledged: 1, overdue: 0 });
    for (const [role, user] of [
      ["anon", null],
      ["authenticated", owner],
      ["authenticated", operator],
    ] as const)
      await expect(attention(role, user), `${role} ${user}`).rejects.toThrow(/permission denied/);
  });

  it("lets go of which records a case was about once no appeal can be made", async () => {
    await request(pizza, JANE);
    const { id } = await looked("access");
    await take(id, DONE);
    const points = () =>
      one(
        "select cardinality(receipts) + cardinality(invitations) as points from public.privacy_cases",
      );
    await at("2027-02-16T19:59:59.000Z");
    await sweep();
    expect(await points()).toEqual({ points: 2 });
    await take(id, { step: "breach" });
    await at("2027-02-16T20:00:00.000Z");
    await sweep();
    expect(await points()).toEqual({ points: 2 });
    await take(id, { step: "assess", breach_case: crypto.randomUUID() });
    await sweep();
    expect(await points()).toEqual({ points: 0 });
  });

  it("lets go of consents found after their links expired", async () => {
    await sent(await request(pizza, JANE));
    await linksExpire();
    const { id } = await looked("access");
    await take(id, DONE);
    await at("2027-02-16T20:00:00.000Z");
    await sweep();
    expect(await one("select receipts,invitations from public.privacy_cases")).toEqual({
      receipts: [],
      invitations: [],
    });
  });

  it("records what each step decided, and nothing a caller adds", async () => {
    const id = await file("correction", SAM, PIZZA, "choice");
    const breach_case = crypto.randomUUID();
    const legal_due_on = "2026-12-30";
    for (const change of [
      ACKNOWLEDGE,
      { step: "deadline", complex: true, legal_due_on },
      { step: "ask", party: "resend" },
      { step: "confirm", party: "resend" },
      { step: "breach" },
      { step: "assess", breach_case },
      { ...LOOK, note: "sam@example.test" },
      declined("nothing_held"),
    ])
      await take(id, change);
    const recorded = await rows<{ detail: { step: string } }>(
      "select detail from public.operator_actions where actor_id=$1 and action='privacy_request'",
      [operator],
    );
    const of = (name: string) => recorded.find(({ detail }) => detail.step === name)?.detail;
    expect(recorded).toHaveLength(8);
    expect(of("deadline")).toEqual({ request: id, step: "deadline", complex: true, legal_due_on });
    expect(of("ask")).toEqual({ request: id, step: "ask", party: "resend" });
    expect(of("confirm")).toEqual({ request: id, step: "confirm", party: "resend" });
    expect(of("assess")).toEqual({ request: id, step: "assess", breach_case });
    expect(of("look")).toEqual({ request: id, step: "look" });
    expect(of("close")).toEqual({
      request: id,
      step: "close",
      outcome: "declined",
      reason: "nothing_held",
    });
  });

  it("opens to each API role only the functions it needs", async () => {
    const open = await rows<{ role: string; name: string }>(
      `select r as role,p.proname as name from pg_proc p, unnest(array['anon','authenticated','service_role']) r
       where p.pronamespace='public'::regnamespace and p.proname like '%privacy%'
         and has_function_privilege(r,p.oid,'execute') order by 1,2`,
    );
    expect(open.map(({ role, name }) => `${role} ${name}`)).toEqual([
      "authenticated operator_privacy_cases",
      "authenticated operator_privacy_step",
      "authenticated privacy_help",
      "service_role privacy_attention",
      "service_role privacy_center",
      "service_role privacy_record",
      "service_role privacy_request_hold",
    ]);
  });

  it("keeps a case without the account and drops it with its request", async () => {
    const { id } = await looked("deletion");
    await take(id, { step: "ask", party: "merchant" });
    await db.query("delete from public.organizations where id=$1", [pizza.org]);
    expect(await find(id)).toMatchObject({ business: null, help: [{ party: "merchant" }] });
    await db.exec("update public.privacy_requests set expires_at=now()");
    expect(await cases()).toEqual([]);
    expect(await step(id, LOOK)).toBeNull();
    await sweep();
    expect(await rows("select 1 from public.privacy_cases")).toEqual([]);
    expect(await rows("select 1 from public.privacy_case_help")).toEqual([]);
  });

  it("comes back from a backup with its deadline unchanged and the address deleted again", async () => {
    const mine = await request(pizza, JANE);
    const id = await file("deletion");
    await take(id, ACKNOWLEDGE);
    // The backup is taken here. What follows is lost with the restore.
    await db.exec("savepoint backup");
    await take(id, LOOK);
    await take(id, CARRY_OUT);
    await take(id, DONE);
    await db.exec("rollback to backup");
    await at("2026-12-26T15:00:00.000Z");
    expect(await addresses()).toEqual([mine.receipt]);
    await db.query("select public.end_reviews_after_restore()");
    expect(await addresses()).toEqual([]);
    expect(await find(id)).toMatchObject({ closed_at: null, overdue: true });
    await take(id, LOOK);
    await take(id, CARRY_OUT);
    await take(id, DONE);
  });

  it("gives no API role the tables", async () => {
    await file("access");
    for (const [role, user] of [
      ["anon", null],
      ["authenticated", owner],
      ["authenticated", operator],
      ["service_role", null],
    ] as const)
      for (const table of ["privacy_cases", "privacy_case_help"])
        for (const sql of [`select * from public.${table}`, `delete from public.${table}`])
          await expect(
            as(role, user, () => rows(sql)),
            `${role} ${sql}`,
          ).rejects.toThrow(/permission denied/);
  });

  it("answers the customer's side to the worker alone", async () => {
    for (const [role, user] of [
      ["anon", null],
      ["authenticated", owner],
      ["authenticated", operator],
    ] as const)
      await expect(
        as(role, user, () =>
          rows("select public.privacy_record($1,$2)", [JANE, JSON.stringify(PIZZA)]),
        ),
        `${role} ${user}`,
      ).rejects.toThrow(/permission denied/);
  });
});
