import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * The customer privacy center (ADR 0037). The worker supplies the fingerprint of a mailbox a
 * customer proved they control and the one business they named. It sees that business and no other.
 */

const migrationsDir = join(import.meta.dirname, "../../../supabase/migrations");
const shim = readFileSync(join(import.meta.dirname, "supabase-shim.sql"), "utf8");
const owner = "a0000000-0000-4000-8000-000000000001";
const operator = "e0000000-0000-4000-8000-000000000005";
const STOP_KEY = "s".repeat(64);
const JANE = "a".repeat(64);
const SAM = "b".repeat(64);

interface PrivacyRecord {
  business: string | null;
  stopped: boolean;
  requests: {
    receipt: string;
    consent_at: string | null;
    status: string;
    cancellable: boolean;
  }[];
  filed: { id: string; kind: string; subject: string | null; received_at: string }[];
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
async function organization(name: string, test = true) {
  const { id } = await one<{ id: string }>(
    "insert into public.organizations (name,created_by,is_test) values ($1,$2,$3) returning id",
    [name, owner, test],
  );
  await db.query("select public.apply_plan($1,'pro',6)", [id]);
  return id;
}

/** An invitation whose code went to a mailbox, verified and holding a place unless told not to. */
async function request(shop: Shop, fingerprint: string, verified = true) {
  const receipt = crypto.randomUUID();
  const { token } = await one<{ token: string }>(
    `insert into public.review_links
       (location_id,transaction_id,form,zone,transaction_day,review_id)
     values ($1,gen_random_uuid(),'https://g.page/r/x/review','America/New_York',
       (now() at time zone 'America/New_York')::date,$2) returning token`,
    [shop.location, shop.review],
  );
  await db.query(
    `insert into public.review_mail_choices(receipt,invitation,organization_id,business_key,fingerprint)
     values ($1,$2,$3,sha256(convert_to($4,'UTF8')),$5)`,
    [receipt, token, shop.org, shop.key, fingerprint],
  );
  if (verified)
    await db.query(
      `update public.review_links set verified_at=now(),reserved_for=now()+interval '1 day',
         verification_key=repeat('c',64),requested_at=now(),consent_version='2026-12-18',
         cancellation_receipt=$2 where token=$1`,
      [token, receipt],
    );
  return { receipt, token };
}

/** The worker's one entry point. */
const center = (fingerprint: string, place: object, change: object | null = null) =>
  as("service_role", null, () =>
    one<{ record: PrivacyRecord | null }>("select public.privacy_center($1,$2,$3) as record", [
      fingerprint,
      JSON.stringify(place),
      change && JSON.stringify(change),
    ]),
  ).then((row) => row.record);

const signedStop = (receipt: string) =>
  as("anon", null, () =>
    db.query("select public.record_review_stop($1,$2)", [
      STOP_KEY,
      JSON.stringify({ choice: receipt, scope: "business" }),
    ]),
  );
const RESUBSCRIBE = { step: "resubscribe", version: "2026-12-22" };
const PIZZA = { website: "joes.example" };
const TACOS = { website: "tacos.example" };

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
});
beforeEach(async () => {
  await db.exec("begin");
  pizza = await location(
    await organization("Joe's group"),
    "Joe's Pizza",
    "https://www.joes.example/menu",
    "pizza",
  );
  tacos = await location(
    await organization("Taco group"),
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
});

describe("the privacy center", () => {
  it("shows a mailbox its own requests at the business it named and no other", async () => {
    const mine = await request(pizza, JANE);
    await request(pizza, SAM);
    await request(tacos, JANE);
    const seen = await center(JANE, PIZZA);
    expect(seen).toEqual({
      business: "Joe's Pizza",
      stopped: false,
      requests: [
        {
          receipt: mine.receipt,
          consent_at: expect.any(String),
          status: "sample_unsent",
          cancellable: true,
        },
      ],
      filed: [],
    });
    expect(await center(JANE, { receipt: mine.receipt })).toEqual(seen);
    // Holding someone else's link names the business. It never lends their mailbox.
    expect(await center("d".repeat(64), { receipt: mine.receipt })).toMatchObject({
      business: "Joe's Pizza",
      requests: [],
    });
    expect(await center(JANE, { website: "unknown.example" })).toBeNull();
    expect(await center(JANE, { receipt: crypto.randomUUID() })).toBeNull();
  });

  it("never shows one mailbox the consent another gave on the same invitation", async () => {
    const sams = await request(pizza, SAM);
    const receipt = crypto.randomUUID();
    await db.query(
      `insert into public.review_mail_choices(receipt,invitation,organization_id,business_key,fingerprint)
       select $1,invitation,organization_id,business_key,$2 from public.review_mail_choices
       where receipt=$3`,
      [receipt, JANE, sams.receipt],
    );
    expect((await center(JANE, PIZZA))?.requests).toEqual([
      { receipt, consent_at: null, status: "unverified", cancellable: false },
    ]);
  });

  it("identifies no business from a live organization or a site two businesses have used", async () => {
    await location(await organization("Real", false), "Real", "https://real.example", "real");
    expect(await center(JANE, { website: "real.example" })).toBeNull();
    await location(pizza.org, "Joe's Successor", "https://joes.example", "successor");
    expect(await center(JANE, PIZZA)).toBeNull();
  });

  it("names the location a customer came from, and only as it was reviewed", async () => {
    const durham = await location(pizza.org, "Joe's Durham", "https://durham.example", "pizza");
    const mine = await request(durham, JANE);
    expect(await center(JANE, { receipt: mine.receipt })).toMatchObject({
      business: "Joe's Durham",
    });
    expect(await center(JANE, { website: "durham.example" })).toMatchObject({
      business: "Joe's Durham",
      requests: [{ receipt: mine.receipt }],
    });
    expect(await center(JANE, PIZZA)).toMatchObject({ business: "Joe's Pizza" });
  });

  it("never gives a renamed location's new name or site to the business reviewed before", async () => {
    const mine = await request(pizza, JANE);
    await db.query(
      "update public.locations set name='Successor',website='https://next.example' where id=$1",
      [pizza.location],
    );
    // The link still reaches the business it was sent for. The new details are nobody's yet.
    const unnamed = { business: null, requests: [{ receipt: mine.receipt }] };
    expect(await center(JANE, { receipt: mine.receipt })).toMatchObject(unnamed);
    expect(await center(JANE, { website: "next.example" })).toBeNull();

    await db.query(
      `insert into public.business_reviews
         (organization_id,location_id,business_key,status,restricted,facts,evidence)
       values ($1,$2,sha256('next'::bytea),'verified',false,'\\x00','{}')`,
      [pizza.org, pizza.location],
    );
    expect(await center(JANE, { receipt: mine.receipt })).toMatchObject(unnamed);
    expect(await center(JANE, { website: "next.example" })).toBeNull();
  });

  it("does not let another business take or block a site by typing it in", async () => {
    await db.query("update public.locations set website='https://joes.example' where id=$1", [
      tacos.location,
    ]);
    expect(await center(JANE, PIZZA)).toMatchObject({ business: "Joe's Pizza" });
    await db.query("update public.locations set website='https://other.example' where id=$1", [
      pizza.location,
    ]);
    expect(await center(JANE, PIZZA)).toBeNull();
  });

  it("cancels only the mailbox's own request at the named business", async () => {
    const mine = await request(pizza, JANE);
    const later = await request(pizza, JANE);
    const theirs = await request(pizza, SAM);
    const elsewhere = await request(tacos, JANE);
    for (const { receipt } of [theirs, elsewhere, mine])
      await center(JANE, PIZZA, { step: "cancel", receipt });
    expect(
      await rows("select receipt from public.review_mail_choices where cancelled_at is not null"),
    ).toEqual([{ receipt: mine.receipt }]);
    const seen = await center(JANE, PIZZA);
    expect(seen?.stopped).toBe(false);
    expect(seen?.requests).toContainEqual(
      expect.objectContaining({ receipt: mine.receipt, status: "cancel", cancellable: false }),
    );
    expect(seen?.requests).toContainEqual(
      expect.objectContaining({ receipt: later.receipt, cancellable: true }),
    );
    // The restricted evidence keeps the withdrawal.
    expect(
      await rows(
        "select outcome,withdrawn_at is not null as withdrawn from public.review_consents where invitation=$1",
        [mine.token],
      ),
    ).toEqual([{ outcome: "cancel", withdrawn: true }]);
  });

  it("neither shows, cancels nor follows a link once it has expired, before the cleanup runs", async () => {
    const mine = await request(pizza, JANE);
    await db.query(
      "update public.review_mail_choices set expires_at=now()-interval '1 second' where receipt=$1",
      [mine.receipt],
    );
    expect(await center(JANE, { receipt: mine.receipt })).toBeNull();
    expect(await center(JANE, PIZZA, { step: "cancel", receipt: mine.receipt })).toMatchObject({
      business: "Joe's Pizza",
      requests: [],
    });
    expect(
      await rows("select 1 as kept from public.review_mail_choices where cancelled_at is null"),
    ).toEqual([{ kept: 1 }]);
  });

  it("offers cancellation only while a request can still be cancelled", async () => {
    const cancellable = async () =>
      (await center(JANE, PIZZA))?.requests.map((item) => item.cancellable);
    const open = await request(pizza, JANE, false);
    expect(await cancellable()).toEqual([true]);
    await db.query(
      "update public.review_links set transaction_day=transaction_day-1 where token=$1",
      [open.token],
    );
    expect(await cancellable()).toEqual([false]);

    await db.query("delete from public.review_mail_choices where receipt=$1", [open.receipt]);
    const held = await request(pizza, JANE);
    const due = (minutes: number) =>
      db.query(
        "update public.review_links set reserved_for=now()-make_interval(mins=>$2) where token=$1",
        [held.token, minutes],
      );
    await due(10);
    expect(await cancellable()).toEqual([true]);
    await due(16);
    expect(await cancellable()).toEqual([false]);
  });

  it("stops the named business alone and cancels what was waiting there", async () => {
    await request(pizza, JANE);
    const elsewhere = await request(tacos, JANE);
    const seen = await center(JANE, PIZZA, { step: "stop" });
    expect(seen).toMatchObject({ stopped: true, requests: [{ status: "cancel" }] });
    expect(await center(JANE, TACOS)).toMatchObject({
      stopped: false,
      requests: [{ receipt: elsewhere.receipt, cancellable: true }],
    });
  });

  it("lifts one business's opt-out and leaves every other restriction and old request alone", async () => {
    const mine = await request(pizza, JANE);
    const other = await request(tacos, JANE);
    await signedStop(mine.receipt);
    await signedStop(other.receipt);
    await db.query("select public.stop_address($1,'complaint')", [JANE]);
    await db.query(
      "update public.review_consents set sample_match=sha256('match'::bytea),sample_at=now() where invitation=$1",
      [mine.token],
    );
    await db.query(
      "insert into public.asked_addresses(organization_id,fingerprint) values ($1,$2)",
      [pizza.org, JANE],
    );

    // An old or missing form version is not this choice.
    expect(await center(JANE, PIZZA, { step: "resubscribe" })).toMatchObject({ stopped: true });
    const seen = await center(JANE, PIZZA, RESUBSCRIBE);
    expect(seen).toMatchObject({
      stopped: false,
      requests: [{ receipt: mine.receipt, cancellable: false }],
      filed: [{ kind: "resubscribe", subject: null }],
    });
    // Repeating it, or asking with nothing to lift, adds no evidence.
    expect((await center(JANE, PIZZA, RESUBSCRIBE))?.filed).toHaveLength(1);
    expect((await center(SAM, PIZZA, RESUBSCRIBE))?.filed).toEqual([]);

    expect(await center(JANE, TACOS)).toMatchObject({ stopped: true, filed: [] });
    expect(
      await rows("select asked_recently,opted_out from public.asking_record($1,$2)", [
        pizza.org,
        JANE,
      ]),
    ).toEqual([{ asked_recently: true, opted_out: true }]);
    expect(
      await rows("select 1 as kept from public.review_consents where sample_match is not null"),
    ).toEqual([{ kept: 1 }]);
    expect(
      await rows(
        "select count(*)::int as waiting from public.review_mail_choices where cancelled_at is null",
      ),
    ).toEqual([{ waiting: 0 }]);

    // The same link still stops the business again.
    await signedStop(mine.receipt);
    expect(await center(JANE, PIZZA)).toMatchObject({ stopped: true });
  });

  it("lifts an earlier organization opt-out only where it covers this business alone", async () => {
    const optOut = (org: string) => db.query("select public.opt_out_address($1,$2)", [org, JANE]);
    await optOut(pizza.org);
    expect(await center(JANE, PIZZA)).toMatchObject({ stopped: true });
    expect(await center(JANE, PIZZA, RESUBSCRIBE)).toMatchObject({ stopped: false });

    await location(pizza.org, "Joe's Bakery", "https://bakery.example", "bakery");
    await optOut(pizza.org);
    expect(await center(JANE, PIZZA, RESUBSCRIBE)).toMatchObject({ stopped: true });
    expect(await center(JANE, { website: "bakery.example" })).toMatchObject({ stopped: true });
    expect((await center(JANE, PIZZA))?.filed).toHaveLength(1);
  });

  it("keeps an earlier organization opt-out that also covers a location nobody verified", async () => {
    await db.query(
      `insert into public.locations (organization_id,name,city,time_zone)
       values ($1,'Unreviewed','Raleigh','America/New_York')`,
      [pizza.org],
    );
    await db.query("select public.opt_out_address($1,$2)", [pizza.org, JANE]);
    expect(await center(JANE, PIZZA, RESUBSCRIBE)).toMatchObject({ stopped: true, filed: [] });
  });

  it("keeps an earlier organization opt-out that also covers a business whose location is gone", async () => {
    const bakery = await location(pizza.org, "Joe's Bakery", "https://bakery.example", "bakery");
    await db.query("select public.opt_out_address($1,$2)", [pizza.org, JANE]);
    await db.query("delete from public.locations where id=$1", [bakery.location]);
    expect(await center(JANE, PIZZA, RESUBSCRIBE)).toMatchObject({ stopped: true, filed: [] });
  });

  it("leaves a waiting request alone when there is no opt-out to lift", async () => {
    const mine = await request(pizza, JANE);
    expect(await center(JANE, PIZZA, RESUBSCRIBE)).toMatchObject({
      stopped: false,
      requests: [{ receipt: mine.receipt, status: "sample_unsent", cancellable: true }],
      filed: [],
    });
  });

  it("cancels rather than revives a request found waiting under the stop", async () => {
    await center(JANE, PIZZA, { step: "stop" });
    const mine = await request(pizza, JANE);
    expect(await center(JANE, PIZZA, RESUBSCRIBE)).toMatchObject({
      stopped: false,
      requests: [{ receipt: mine.receipt, status: "cancel", cancellable: false }],
    });
  });

  it("files access, correction and deletion requests once a day without changing a choice", async () => {
    const mine = await request(pizza, JANE);
    await signedStop(mine.receipt);
    for (const change of [
      { step: "access" },
      { step: "access" },
      { step: "deletion" },
      { step: "correction", subject: "visit" },
      { step: "correction", subject: "declarations" },
    ])
      await center(JANE, PIZZA, change);
    const seen = await center(JANE, PIZZA);
    expect(seen?.stopped).toBe(true);
    expect(seen?.filed.map(({ kind, subject }) => [kind, subject]).sort()).toEqual([
      ["access", null],
      ["correction", "declarations"],
      ["correction", "visit"],
      ["deletion", null],
    ]);
    expect((await center(SAM, PIZZA))?.filed).toEqual([]);
    expect((await center(JANE, TACOS))?.filed).toEqual([]);
    await expect(center(JANE, PIZZA, { step: "correction" })).rejects.toThrow(/check constraint/);
    await db.exec("update public.privacy_requests set received_at=received_at-interval '1 day'");
    expect((await center(JANE, PIZZA, { step: "access" }))?.filed).toHaveLength(5);
  });

  it("stops showing a filed request once it has expired, before the cleanup runs", async () => {
    expect((await center(JANE, PIZZA, { step: "access" }))?.filed).toHaveLength(1);
    await db.query("update public.privacy_requests set expires_at=now()-interval '1 second'");
    expect((await center(JANE, PIZZA))?.filed).toEqual([]);
  });

  it("answers only the worker, and lets no API role read what was filed", async () => {
    await center(JANE, PIZZA, { step: "access" });
    for (const [role, user] of [
      ["anon", null],
      ["authenticated", owner],
      ["authenticated", operator],
    ] as const)
      await expect(
        as(role, user, () =>
          rows("select public.privacy_center($1,$2)", [JANE, JSON.stringify(PIZZA)]),
        ),
        `${role} ${user}`,
      ).rejects.toThrow(/permission denied/);
    for (const [role, user] of [
      ["anon", null],
      ["authenticated", owner],
      ["authenticated", operator],
      ["service_role", null],
    ] as const)
      for (const sql of [
        "select * from public.privacy_requests",
        "delete from public.privacy_requests",
      ])
        await expect(
          as(role, user, () => rows(sql)),
          `${role} ${sql}`,
        ).rejects.toThrow(/permission denied/);
  });

  it("keeps a filed request without the account and drops it after three years", async () => {
    const mine = await request(pizza, JANE);
    await center(JANE, PIZZA, { step: "access" });
    await db.query("delete from public.locations where id=$1", [pizza.location]);
    expect(await center(JANE, { receipt: mine.receipt })).toMatchObject({
      business: null,
      requests: [{ status: "ended", cancellable: false }],
      filed: [{ kind: "access" }],
    });
    const drop = () =>
      as("service_role", null, () => db.query("select public.drop_spent_contacts()"));
    expect(
      await rows(
        "select expires_at=received_at+interval '3 years' as term from public.privacy_requests",
      ),
    ).toEqual([{ term: true }]);
    await drop();
    expect(await rows("select kind from public.privacy_requests")).toHaveLength(1);
    await db.exec("update public.privacy_requests set expires_at=now()");
    await drop();
    expect(await rows("select kind from public.privacy_requests")).toEqual([]);
  });

  it("keeps the proof that a customer lifted their stop while a documented hold needs it, and nothing else", async () => {
    const mine = await request(pizza, JANE);
    await signedStop(mine.receipt);
    await center(JANE, PIZZA, RESUBSCRIBE);
    await center(JANE, PIZZA, { step: "access" });
    const filed = (kind: string) =>
      one<{ id: string }>("select id from public.privacy_requests where kind=$1", [kind]).then(
        (row) => row.id,
      );
    const proof = await filed("resubscribe");
    const access = await filed("access");
    const file = crypto.randomUUID();
    const hold = (id: string, reference: string | null, until: string | null) =>
      as("service_role", null, () =>
        one<{ ok: boolean }>("select public.privacy_request_hold($1,$2,$3) as ok", [
          id,
          reference,
          until,
        ]),
      ).then((row) => row.ok);
    for (const [role, user] of [
      ["anon", null],
      ["authenticated", owner],
      ["authenticated", operator],
    ] as const)
      await expect(
        as(role, user, () =>
          rows("select public.privacy_request_hold($1,$2,'2099-01-01')", [proof, file]),
        ),
      ).rejects.toThrow(/permission denied/);
    expect(await hold(proof, null, "2099-01-01")).toBe(false);
    expect(await hold(proof, file, "2000-01-01")).toBe(false);
    expect(await hold(proof, file, "infinity")).toBe(false);
    // What a customer asked for is not consent evidence, so no hold keeps it.
    expect(await hold(access, file, "2099-01-01")).toBe(false);
    expect(await hold(proof, file, "2099-01-01")).toBe(true);
    // Another case neither takes the hold over nor lifts it.
    expect(await hold(proof, crypto.randomUUID(), "2099-01-01")).toBe(false);
    expect(await hold(proof, crypto.randomUUID(), null)).toBe(false);

    // An owner's sign-in fingerprint has a term of its own, which a hold here does not extend.
    await db.query(
      "insert into public.closings(organization_id,fingerprint,finished_at) values (gen_random_uuid(),'f-owner',now()-interval '31 days')",
    );
    await db.exec("update public.privacy_requests set expires_at=now()");
    const drop = () =>
      as("service_role", null, () => db.query("select public.drop_spent_contacts()"));
    await drop();
    expect(await rows("select kind from public.privacy_requests")).toEqual([
      { kind: "resubscribe" },
    ]);
    expect(await rows("select fingerprint from public.closings")).toEqual([
      { fingerprint: "f-owner" },
    ]);
    await as("service_role", null, () =>
      db.query("delete from public.closings where finished_at<now()-interval '30 days'"),
    );
    expect(await rows("select kind from public.privacy_requests")).toHaveLength(1);
    // Past its term the customer is not shown it. It is kept for the case alone.
    expect((await center(JANE, PIZZA))?.filed).toEqual([]);
    expect(await hold(proof, file, null)).toBe(true);
    await drop();
    expect(await rows("select kind from public.privacy_requests")).toEqual([]);
  });

  it("lets a hold be renewed by its own case, taken up once it lapsed, and never revive what expired", async () => {
    const mine = await request(pizza, JANE);
    await signedStop(mine.receipt);
    await center(JANE, PIZZA, RESUBSCRIBE);
    const { id: proof } = await one<{ id: string }>("select id from public.privacy_requests");
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    const hold = (reference: string, until: string) =>
      as("service_role", null, () =>
        one<{ ok: boolean }>("select public.privacy_request_hold($1,$2,$3) as ok", [
          proof,
          reference,
          until,
        ]),
      ).then((row) => row.ok);
    const lapse = () => db.exec("update public.privacy_requests set hold_until=now()");
    expect(await hold(first, "2098-01-01")).toBe(true);
    expect(await hold(first, "2099-01-01")).toBe(true);
    await lapse();
    expect(await hold(second, "2098-01-01")).toBe(true);
    // Past its own term, the hold is all that keeps it, and can still be renewed.
    await db.exec("update public.privacy_requests set expires_at=now()");
    expect(await hold(second, "2099-01-01")).toBe(true);
    await lapse();
    expect(await hold(second, "2099-01-01")).toBe(false);
    await as("service_role", null, () => db.query("select public.drop_spent_contacts()"));
    expect(await rows("select 1 from public.privacy_requests")).toEqual([]);
  });

  it("offers the ordinary stop again after resubscribing, whatever the wider marketing stop says", async () => {
    const mine = await request(pizza, JANE);
    await db.query(
      `insert into public.marketing_routes(business_key,digest,verified_at,completion_window)
       values (sha256('pizza'::bytea),sha256('route'::bytea),now(),interval '1 hour')`,
    );
    await db.query(
      `insert into public.marketing_stops(business_key,fingerprint,customer)
       values (sha256('pizza'::bytea),$1,gen_random_uuid())`,
      [JANE],
    );
    const marketing = (submit: boolean) =>
      as("anon", null, () =>
        one<{ state: string }>("select public.marketing_choice($1,$2,$3) as state", [
          STOP_KEY,
          mine.receipt,
          submit,
        ]),
      ).then((row) => row.state);
    await signedStop(mine.receipt);
    expect(await marketing(true)).toBe("pending");
    await db.exec("update public.marketing_stops set completed_at=now()");
    expect(await marketing(false)).toBe("completed");
    await center(JANE, PIZZA, RESUBSCRIBE);
    expect(await marketing(false)).toBe("unavailable");
    await expect(marketing(true)).rejects.toThrow(/local stop/);
    await signedStop(mine.receipt);
    expect(await marketing(false)).toBe("completed");
  });
});
