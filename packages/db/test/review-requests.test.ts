import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { CONFIDENTIAL_KINDS, isConfidentialCategory } from "@nearcited/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Turning review requests on for a location (issue #290): the allowance no plan includes yet, who
 * turns them on and reads them, what is refused, and that a replaced receipt address is nobody's.
 * Every migration runs first.
 */

const migrationsDir = join(import.meta.dirname, "../../../supabase/migrations");
const shim = readFileSync(join(import.meta.dirname, "supabase-shim.sql"), "utf8");

const owner = "a0000000-0000-4000-8000-000000000001";
const stranger = "b0000000-0000-4000-8000-000000000002";
const member = "c0000000-0000-4000-8000-000000000003";
const admin = "d0000000-0000-4000-8000-000000000004";
const operator = "e0000000-0000-4000-8000-000000000005";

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

/** An organization of `by`'s on a plan, with review requests given to it by hand when `given`. */
async function organizationOf(name: string, by: string, given = true) {
  const [made] = await rows<{ id: string }>(
    "insert into public.organizations (name, created_by) values ($1, $2) returning id",
    [name, by],
  );
  const org = made?.id ?? "";
  await db.query(
    "insert into public.memberships (organization_id, user_id, role) values ($1, $2, 'owner')",
    [org, by],
  );
  await db.query("select public.apply_plan($1, 'pro', 6)", [org]);
  if (given) {
    await db.query(
      `update public.organizations set allowances = allowances || '{"review_requests": 100}'
       where id = $1`,
      [org],
    );
  }
  return org;
}

/** A location of `org`'s with a time zone and a review link on Google, unless told otherwise. */
async function locationOf(
  org: string,
  { zone = "America/New_York", category = "Pizza restaurant", google = true } = {},
) {
  const [made] = await rows<{ id: string }>(
    `insert into public.locations (organization_id, name, city, time_zone, primary_category)
     values ($1, 'Joe''s Pizza', 'Raleigh', $2, $3) returning id`,
    [org, zone, category],
  );
  const id = made?.id ?? "";
  if (google) {
    await db.query(
      "insert into public.listings (location_id, site, url) values ($1, 'google.com', 'https://g.page/r/joes/review')",
      [id],
    );
  }
  return id;
}

const turnOn =
  "select id, kind, label, status, connected_by_email from public.turn_on_review_requests($1, $2, $3, $4, $5)";
const on = (location: string, site = "google.com", confirmed: boolean | null = true) => [
  location,
  crypto.randomUUID(),
  site,
  " Owner@Example.com ",
  confirmed,
];

describe("review requests", () => {
  let org: string;
  let joes: string;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(shim);
    for (const file of readdirSync(migrationsDir).sort()) {
      await db.exec(readFileSync(join(migrationsDir, file), "utf8"));
    }
    await db.query(
      `insert into auth.users (id, email) values
        ($1, 'owner@example.com'), ($2, 'stranger@example.com'), ($3, 'member@example.com'),
        ($4, 'admin@example.com'), ($5, 'operator@example.com')`,
      [owner, stranger, member, admin, operator],
    );
    await db.query("insert into public.platform_roles (user_id, role) values ($1, 'operator')", [
      operator,
    ]);
    org = await organizationOf("Raleigh Pizza Group", owner);
    await db.query(
      "insert into public.memberships (organization_id, user_id, role) values ($1, $2, 'member'), ($1, $3, 'admin')",
      [org, member, admin],
    );
    joes = await locationOf(org);
  });
  afterAll(async () => {
    await db.close();
  });

  it("issues one opaque review link per completed transaction and keeps its local day", async () => {
    const key = crypto.randomUUID();
    const issue = (user: string, transaction: string, loc = joes) =>
      as(
        "authenticated",
        user,
        async () =>
          (
            await rows<{ token: string | null }>("select public.issue_review_link($1,$2) token", [
              loc,
              transaction,
            ])
          )[0]?.token,
      );
    for (const user of [stranger, operator]) expect(await issue(user, key)).toBeNull();
    const missing = await locationOf(org, { google: false });
    expect(await issue(owner, key, missing)).toBeNull();
    await db.query("delete from public.locations where id=$1", [missing]);
    const noZone = await locationOf(org, { zone: null as unknown as string });
    const direct = "https://search.google.com/local/writereview?placeid=ChIJ123";
    await db.query("update public.listings set url=$1 where location_id=$2", [direct, noZone]);
    const noClock = await issue(member, key, noZone);
    expect(
      await as("anon", null, () => rows("select public.open_review_link($1) as link", [noClock])),
    ).toEqual([{ link: { form: direct, expired: false } }]);
    await db.query("delete from public.locations where id=$1", [noZone]);
    const token = await issue(member, key);
    expect(token).toBeTruthy();
    expect(token).not.toBe(key);
    expect(await issue(owner, key)).toBe(token);
    expect(await issue(member, crypto.randomUUID())).not.toBe(token);
    for (const role of ["anon", "authenticated"] as const) {
      await expect(
        as(role, stranger, () => rows("select * from public.review_links")),
      ).rejects.toThrow(/permission denied/);
    }
    const open = () =>
      as("anon", null, () => rows("select public.open_review_link($1) as link", [token]));
    expect(await open()).toEqual([
      { link: { form: "https://g.page/r/joes/review", expired: false } },
    ]);
    await db.query(
      "update public.review_links set transaction_day=transaction_day-1 where token=$1",
      [token],
    );
    expect(await issue(member, key)).toBe(token);
    expect(await open()).toEqual([
      { link: { form: "https://g.page/r/joes/review", expired: true } },
    ]);
    expect(
      await as("anon", null, () => rows("select public.open_review_link($1) as link", [key])),
    ).toEqual([{ link: null }]);
    await db.query(
      "update public.listings set url='https://www.google.com/url?q=other' where location_id=$1 and site='google.com'",
      [joes],
    );
    expect(await open()).toEqual([{ link: null }]);
    expect(await issue(member, crypto.randomUUID())).toBeNull();
    await db.query(
      "update public.listings set url='https://g.page/r/joes/review' where location_id=$1 and site='google.com'",
      [joes],
    );
  });

  const review = (loc: string, user: string, decision?: object) =>
    as(
      "authenticated",
      user,
      async () =>
        (
          await rows<{ review: { status: string; revision?: string } | null }>(
            "select public.business_review($1,$2) review",
            [loc, decision ? JSON.stringify(decision) : null],
          )
        )[0]?.review,
    );
  it("binds ordered merchant setup to a current review, version and authorized owner", async () => {
    const merchant = await organizationOf("Merchant setup", owner);
    await db.query(
      "insert into public.memberships (organization_id,user_id,role) values ($1,$2,'member'), ($1,$3,'admin')",
      [merchant, member, admin],
    );
    const loc = await locationOf(merchant);
    await db.query("update public.locations set region='NC',country_code='US' where id=$1", [loc]);
    const setup = (user: string, change?: object, legacy = false) =>
      as(
        "authenticated",
        user,
        async () =>
          (
            await rows<{ value: Record<string, unknown> | null }>(
              legacy
                ? "select public.merchant_setup($1,$2) value"
                : "select public.merchant_email_setup($1,$2) value",
              [loc, change ? JSON.stringify(change) : null],
            )
          )[0]?.value,
      );
    expect(await setup(owner)).toBeNull();
    const verify = async (allOwners = false) =>
      review(loc, operator, {
        revision: (await review(loc, operator))?.revision,
        outcome: "verify",
        business_ref: "NC-99812",
        all_owners_confirmed: allOwners,
        legal_name: "Sample Pizza LLC",
        control: "listing",
        business_email: "office@example.com",
        reply_email: "reply@example.com",
        postal_address: "1 Example Road, Raleigh NC 27601",
        authority_confirmed: true,
        address_authorized: true,
        mailboxes_confirmed: true,
        identity_confirmed: true,
      });
    await verify();
    const start = await setup(owner);
    expect(start).toMatchObject({
      step: "contacts",
      version: "2026-12-17",
      reply_email: null,
      postal_address: null,
    });
    const base = { review_id: start?.review_id, version: start?.version };
    const contacts = {
      ...base,
      step: "contacts",
      reply_email: "reply@example.com",
      postal_address: "1 Example Road, Raleigh NC 27601",
    };
    const agreement = { ...base, step: "agreement", accepted: true };
    expect(await setup(owner, { ...contacts, step: "agreement" })).toBeNull();
    expect(await setup(owner, agreement)).toBeNull();
    expect(await setup(owner, { ...contacts, reply_email: "other@example.com" })).toBeNull();
    expect(await setup(owner, { ...contacts, postal_address: "wrong address" })).toBeNull();
    expect(await setup(owner, contacts)).toMatchObject({ step: "destination" });
    expect(await setup(owner)).toMatchObject({
      step: "destination",
      reply_email: "reply@example.com",
    });
    const destination = { ...base, step: "destination", url: "https://g.page/r/joes/review" };
    expect(await setup(owner, { ...destination, url: "https://example.org" })).toBeNull();
    expect(await setup(owner, destination)).toMatchObject({ step: "agreement" });
    for (const user of [stranger, member, admin, operator]) {
      expect(await setup(user)).toBeNull();
      expect(await setup(user, agreement)).toBeNull();
      await expect(
        as("authenticated", user, () => rows("select * from public.merchant_setups")),
      ).rejects.toThrow(/permission denied/);
    }
    expect(await setup(owner, { ...agreement, accepted: false })).toBeNull();
    expect(await setup(owner, { ...agreement, version: "old" })).toBeNull();
    expect(await setup(owner, agreement)).toMatchObject({
      step: "preview",
      accepted_at: expect.any(String),
    });
    expect(await setup(owner, { ...base, step: "test", code: "482615" })).toBeNull();
    const preview = { ...base, step: "preview", approved: true };
    expect(await setup(owner, preview, true)).toMatchObject({ step: "test" });
    expect(await setup(owner, { ...base, step: "test", code: "482615" }, true)).toMatchObject({
      step: "pending",
    });
    expect(await setup(owner)).toMatchObject({ step: "preview", tested_at: null });
    expect(await setup(owner, preview)).toBeNull();
    expect(await setup(owner, { ...preview, wording: "previous" })).toBeNull();
    expect(await setup(owner, { ...preview, wording: "2026-12-21" })).toMatchObject({
      step: "test",
    });
    expect(await setup(owner, { ...base, step: "test", code: "000000" })).toBeNull();
    expect(await setup(owner, { ...base, step: "test", code: "482615" })).toMatchObject({
      step: "pending",
      tested_at: expect.any(String),
    });
    const renewal = (user: string | null) =>
      as(
        user ? "authenticated" : "service_role",
        user,
        async () =>
          (
            await rows<{ value: { state: string; due_at: string } | null }>(
              "select public.merchant_renewal($1) value",
              [loc],
            )
          )[0]?.value,
      );
    for (const user of [stranger, member, admin, operator]) expect(await renewal(user)).toBeNull();
    expect(await renewal(owner)).toMatchObject({ state: "current", notice: false });
    expect(await renewal(null)).toMatchObject({ state: "current" });
    const binding = async () => {
      const [result] = await as("authenticated", member, () =>
        rows<{ issued: string }>("select public.issue_review_link($1,$2) issued", [
          loc,
          crypto.randomUUID(),
        ]),
      );
      return rows("select review_id from public.review_links where token=$1", [result?.issued]);
    };
    expect(await binding()).toEqual([{ review_id: base.review_id }]);
    const [link] = await as("authenticated", member, () =>
      rows<{ token: string }>("select public.issue_review_link($1,$2) token", [
        loc,
        crypto.randomUUID(),
      ]),
    );
    const offer = async () =>
      as("anon", null, () =>
        rows("select public.open_review_link($1)->'sample_offer' as offer", [link?.token]),
      );
    expect(await offer()).toEqual([{ offer: null }]);
    await db.query("update public.organizations set is_test=true where id=$1", [merchant]);
    expect(await offer()).toEqual([
      {
        offer: expect.objectContaining({
          business: "Joe's Pizza",
          zone: "America/New_York",
          location_id: loc,
        }),
      },
    ]);
    const capacity = async (user: string) =>
      as("authenticated", user, () =>
        rows("select public.review_capacity($1)->>'remaining' as remaining", [loc]),
      );
    expect(await capacity(stranger)).toEqual([{ remaining: null }]);
    // A membership predating an operator grant must not override the operator exclusion.
    await db.query(
      "insert into public.memberships(organization_id,user_id,role) values ($1,$2,'member')",
      [merchant, operator],
    );
    expect(await capacity(operator)).toEqual([{ remaining: null }]);
    await db.query("delete from public.memberships where organization_id=$1 and user_id=$2", [
      merchant,
      operator,
    ]);
    expect(await capacity(member)).toEqual([{ remaining: "10" }]);
    // Monthly pilot ceiling applies independently even when the plan grants more.
    await db.query(
      "insert into public.allowance_use(organization_id,kind,month,used) values ($1,'review_requests','2040-01-01',99)",
      [merchant],
    );
    expect(
      await rows(
        `select public.sample_review_pool($1,'2039-12-31T23:59:59Z') as december,
      public.sample_review_pool($1,'2040-01-01T00:00:00Z') as january`,
        [merchant],
      ),
    ).toEqual([{ december: 10, january: 1 }]);
    const place = (step: string, extra = {}) =>
      rows("select public.sample_review_place($1,$2) ok", [
        link?.token,
        JSON.stringify({ step, ...extra }),
      ]);
    for (const user of [owner, member, stranger, operator]) {
      await expect(as("authenticated", user, () => place("available"))).rejects.toThrow(
        /permission denied/,
      );
    }
    await expect(as("anon", null, () => place("available"))).rejects.toThrow(/permission denied/);
    const proof = {
      receipt: crypto.randomUUID(),
      address_key: "a".repeat(64),
      requested_at: new Date().toISOString(),
      consent_version: "2026-12-18",
    };
    await as("service_role", null, async () => {
      expect(
        await place("prepare", {
          receipt: proof.receipt,
          fingerprint: "b".repeat(64),
          address: "jane@example.test",
        }),
      ).toEqual([{ ok: true }]);
      expect(await place("reserve", proof)).toEqual([{ ok: true }]);
      expect(await place("reserve", proof)).toEqual([{ ok: false }]);
      expect(await place("expire")).toEqual([{ ok: false }]);
    });
    expect(await capacity(owner)).toEqual([{ remaining: "9" }]);
    const approveAll = () => rows("select public.approve_review_requests($1) approved", [loc]);
    const pending = () =>
      rows<{ id: string }>(
        "select id from public.actions where location_id=$1 and kind='review_request' and status='proposed'",
        [loc],
      );
    const [initialAction] = await as("authenticated", member, pending);
    expect(initialAction?.id).toBeTruthy();
    for (const user of [stranger, operator]) {
      expect(await as("authenticated", user, approveAll)).toEqual([{ approved: null }]);
    }
    const exclude = (reason: string) =>
      rows("select 1 from public.decline_action($1,$2)", [initialAction?.id, reason]);
    await expect(
      as("authenticated", member, () =>
        rows("select 1 from public.approve_action($1)", [initialAction?.id]),
      ),
    ).rejects.toThrow(/together/);
    await expect(as("authenticated", member, () => exclude("Unhappy"))).rejects.toThrow(
      /objective/,
    );
    const reserveAnother = async () => {
      const [extra] = await as("authenticated", member, () =>
        rows<{ token: string }>("select public.issue_review_link($1,$2) token", [
          loc,
          crypto.randomUUID(),
        ]),
      );
      await as("service_role", null, async () => {
        expect(
          await rows("select public.sample_review_place($1,$2) ok", [
            extra?.token,
            JSON.stringify({ ...proof, step: "reserve", receipt: crypto.randomUUID() }),
          ]),
        ).toEqual([{ ok: true }]);
      });
      return extra?.token;
    };
    const duplicate = await reserveAnother();
    const other = await reserveAnother();
    expect(await pending()).toHaveLength(3);
    const [duplicateAction] = await rows<{ action_id: string }>(
      "select action_id from public.review_links where token=$1",
      [duplicate],
    );
    await as("authenticated", member, () =>
      rows("select 1 from public.decline_action($1,$2)", [duplicateAction?.action_id, "Duplicate"]),
    );
    expect(await capacity(owner)).toEqual([{ remaining: "8" }]);
    expect(
      await as("authenticated", member, () =>
        rows("select public.review_capacity($1)->'waiting'->0->>'remaining' as places", [loc]),
      ),
    ).toEqual([{ places: "8" }]);
    expect(
      await rows("select decline_reason,declined_by from public.actions where id=$1", [
        duplicateAction?.action_id,
      ]),
    ).toEqual([{ decline_reason: "Duplicate", declined_by: member }]);
    expect(await as("authenticated", member, approveAll)).toEqual([{ approved: 2 }]);
    expect(await as("authenticated", member, approveAll)).toEqual([{ approved: 0 }]);
    expect(
      await rows(
        "select status,due_at=reserved_for as on_time from public.actions join public.review_links on action_id=id where token=$1",
        [other],
      ),
    ).toEqual([{ status: "approved", on_time: true }]);
    await as("service_role", null, () =>
      rows("select public.sample_review_place($1,$2)", [other, JSON.stringify({ step: "fail" })]),
    );
    expect(
      await rows(
        "select status from public.actions join public.review_links on action_id=id where token=$1",
        [other],
      ),
    ).toEqual([{ status: "lapsed" }]);
    const handoff = (attempt = 1, response = "accepted", overrides = {}, id = initialAction?.id) =>
      rows(
        "select public.sample_review_message($1,$2::jsonb || jsonb_build_object('checked_at',public.review_clock()) || $3::jsonb) is not null as sent",
        [
          id,
          JSON.stringify({
            attempt,
            response,
            activated: true,
            sender: true,
            unsubscribe: true,
            complaints: true,
            bounces: true,
          }),
          JSON.stringify(overrides),
        ],
      );
    await expect(as("authenticated", owner, () => handoff())).rejects.toThrow(/permission denied/);
    expect(await as("service_role", null, () => handoff())).toEqual([{ sent: false }]);
    await db.exec("begin");
    try {
      // Advance only the provider clock inside this rolled-back fixture.
      await db.exec(`create or replace function public.review_clock() returns timestamptz
        language sql as $$ select current_setting('test.handoff')::timestamptz $$`);
      const advance = (seconds: number) =>
        rows(
          "select set_config('test.handoff',(reserved_for+make_interval(secs=>$2))::text,true) from public.review_links where token=$1",
          [link?.token, seconds],
        );
      await advance(-1);
      expect(await handoff()).toEqual([{ sent: false }]);
      await advance(0);
      for (const field of ["activated", "sender", "unsubscribe", "complaints", "bounces"]) {
        expect(await handoff(1, "accepted", { [field]: false })).toEqual([{ sent: false }]);
      }
      expect(await handoff(1, "accepted", { checked_at: proof.requested_at })).toEqual([
        { sent: false },
      ]);
      expect(await as("service_role", null, () => handoff(1, "temporary"))).toEqual([
        { sent: true },
      ]);
      expect(await handoff()).toEqual([{ sent: false }]);
      await db.exec("savepoint retry");
      // A different customer at this business has an outstanding marketing stop.
      await db.query(
        `insert into public.marketing_routes(business_key,digest,verified_at,completion_window)
        select business_key,sha256(uuid_send(receipt)),now(),interval '1 minute'
        from public.review_mail_choices where invitation=$1`,
        [link?.token],
      );
      await db.query(
        `insert into public.marketing_stops(business_key,fingerprint,customer,requested_at,due_at)
        select business_key,repeat('a',64),gen_random_uuid(),public.review_clock(),public.review_clock()+interval '1 minute'
        from public.review_mail_choices where invitation=$1`,
        [link?.token],
      );
      await db.exec("savepoint pending_stop");
      await advance(59);
      expect(await handoff(2)).toEqual([{ sent: true }]);
      await db.exec("rollback to pending_stop");
      await advance(60);
      await db.query("select public.settle_sample_reviews()");
      const stopped = async () => {
        expect(
          await rows("select release_reason from public.review_links where token=$1", [
            link?.token,
          ]),
        ).toEqual([{ release_reason: "fail" }]);
        expect(
          await rows(
            "select current_review from public.business_reviews where id=(select review_id from public.review_links where token=$1)",
            [link?.token],
          ),
        ).toEqual([{ current_review: false }]);
      };
      await stopped();
      expect(await handoff(2)).toEqual([{ sent: false }]);
      await db.exec("rollback to pending_stop");
      await db.exec("update public.marketing_stops set failed_at=public.review_clock()");
      expect(await handoff(2)).toEqual([{ sent: false }]);
      await db.exec("update public.marketing_stops set completed_at=public.review_clock()");
      await stopped();
      expect(await handoff(2)).toEqual([{ sent: false }]);
      await db.exec("rollback to retry");
      const [snapshot] = await rows<{ checked_at: string }>(
        "select public.review_clock()::text checked_at",
      );
      await advance(61);
      expect(await handoff(2, "accepted", snapshot)).toEqual([{ sent: false }]);
      await advance(60);
      const provider = crypto.randomUUID();
      const delivery = async (event: string, provider_id = provider) =>
        rows("select public.reconcile_sample_delivery($1,$2,$3)", [
          initialAction?.id,
          provider_id,
          event,
        ]);
      const usage = () =>
        rows(
          "select a.review_delivery, coalesce(u.used,0) as units from public.actions a join public.review_links r on r.action_id=a.id left join public.allowance_use u on u.organization_id=$2 and u.kind='review_requests' and u.month=date_trunc('month',r.reserved_for at time zone 'UTC')::date where a.id=$1",
          [initialAction?.id, merchant],
        );
      expect(await handoff(2, "accepted", { ...snapshot, provider_id: provider })).toEqual([
        { sent: true },
      ]);
      await delivery("delivered", crypto.randomUUID());
      expect(await usage()).toEqual([{ review_delivery: "accepted", units: 0 }]);
      await delivery("delivered");
      await delivery("delivered");
      await delivery("failed");
      expect(await usage()).toEqual([{ review_delivery: "delivered", units: 1 }]);
      expect(await capacity(owner)).toEqual([{ remaining: "9" }]);
      await db.exec("rollback to retry");
      await db.query(
        "insert into public.allowance_use(organization_id,kind,month,used) select $1,'review_requests',date_trunc('month',reserved_for at time zone 'UTC')::date,100 from public.review_links where token=$2",
        [merchant, link?.token],
      );
      expect(await handoff(2)).toEqual([{ sent: false }]);
      await db.exec("rollback to retry");
      await db.query("update public.actions set approved_at=not_before where id=$1", [
        initialAction?.id,
      ]);
      expect(await handoff(2)).toEqual([{ sent: false }]);
      await db.exec("rollback to retry");
      await db.query("update public.review_consents set withdrawn_at=now() where invitation=$1", [
        link?.token,
      ]);
      expect(await handoff(2)).toEqual([{ sent: false }]);
      await db.exec("rollback to retry");
      await db.query(
        "update public.organizations set allowances=allowances-'review_requests' where id=$1",
        [merchant],
      );
      expect(await handoff(2)).toEqual([{ sent: false }]);
      await db.exec("rollback to retry");
      expect(await handoff(2, "temporary")).toEqual([{ sent: true }]);
      expect(await handoff(3, "temporary")).toEqual([{ sent: true }]);
      expect(await handoff(4)).toEqual([{ sent: false }]);
      expect(
        await rows("select release_reason from public.review_links where token=$1", [link?.token]),
      ).toEqual([{ release_reason: "fail" }]);
      await db.exec("rollback to retry");
      expect(await handoff(2, "unknown")).toEqual([{ sent: true }]);
      const outcome = () =>
        rows("select public.review_consent($1,$2)->>'outcome' as outcome from (select 1) x", [
          link?.token,
          proof.address_key,
        ]);
      expect(await outcome()).toEqual([{ outcome: "sample_unknown" }]);
      const sweep = () => rows("select public.settle_sample_reviews() as alerts");
      await db.exec("savepoint lost");
      await delivery("failed");
      expect(await usage()).toEqual([{ review_delivery: "failed", units: 0 }]);
      expect(await capacity(owner)).toEqual([{ remaining: "10" }]);
      await db.exec("rollback to lost");
      await advance(86399);
      await delivery("delivered");
      expect(await usage()).toEqual([{ review_delivery: "delivered", units: 1 }]);
      await db.exec("rollback to lost");
      await advance(86400);
      expect(await as("service_role", null, sweep)).toEqual([{ alerts: 0 }]);
      expect(await usage()).toEqual([{ review_delivery: "expired", units: 0 }]);
      await db.exec("savepoint after_deadline");
      await delivery("failed");
      expect(await usage()).toEqual([{ review_delivery: "failed", units: 0 }]);
      await db.exec("rollback to after_deadline");
      await delivery("delivered");
      await delivery("accepted");
      expect(await usage()).toEqual([{ review_delivery: "late", units: 0 }]);
      expect(await outcome()).toEqual([{ outcome: "sample_late" }]);
      await db.exec("rollback to lost");
      expect(await capacity(owner)).toEqual([{ remaining: "9" }]);
      expect(await handoff(3)).toEqual([{ sent: false }]);
      expect(
        await rows("select status from public.actions where id=$1", [initialAction?.id]),
      ).toEqual([{ status: "failed" }]);
      await db.exec("rollback to retry");
      await advance(900);
      expect(await handoff(2, "accepted", { activated: false })).toEqual([{ sent: false }]);
      expect(
        await rows("select release_reason from public.review_links where token=$1", [link?.token]),
      ).toEqual([{ release_reason: "expire" }]);
      expect(await handoff(2)).toEqual([{ sent: false }]);
      expect(
        await rows("select release_reason from public.review_links where token=$1", [link?.token]),
      ).toEqual([{ release_reason: "expire" }]);
      await db.exec("rollback to retry");
      await as("service_role", null, () => place("cancel", { receipt: proof.receipt }));
      expect(await handoff(2)).toEqual([{ sent: false }]);
      await db.exec("rollback to retry");
      await db.query("update public.locations set paused_by_plan=true where id=$1", [loc]);
      expect(await handoff(2)).toEqual([{ sent: false }]);
      await db.exec("rollback to retry");
      await advance(899);
      const [repeat] = await as("authenticated", member, () =>
        rows<{ token: string }>("select public.issue_review_link($1,$2) token", [
          loc,
          crypto.randomUUID(),
        ]),
      );
      const receipt = crypto.randomUUID();
      for (const change of [
        { step: "prepare", receipt, fingerprint: "b".repeat(64), address: "jane@example.test" },
        { ...proof, step: "reserve", receipt },
      ]) {
        expect(
          await rows("select public.sample_review_place($1,$2) ok", [
            repeat?.token,
            JSON.stringify(change),
          ]),
        ).toEqual([{ ok: true }]);
      }
      expect(await as("authenticated", member, approveAll)).toEqual([{ approved: 1 }]);
      const [second] = await rows<{ action_id: string }>(
        "select action_id from public.review_links where token=$1",
        [repeat?.token],
      );
      expect(second?.action_id).toBeTruthy();
      await db.exec("savepoint recurring");
      expect(await handoff(2, "unknown")).toEqual([{ sent: true }]);
      // The earlier consent evidence belongs to the business even when the
      // address was first used at another location.
      await db.query("update public.review_consents set location_id=$1 where invitation=$2", [
        crypto.randomUUID(),
        link?.token,
      ]);
      expect(await handoff(1, "unknown", {}, second?.action_id)).toEqual([{ sent: false }]);
      expect(await sweep()).toEqual([{ alerts: 0 }]);
      // A different mailbox can be handed off independently.
      await db.query("update public.review_mail_choices set fingerprint=$1 where receipt=$2", [
        "c".repeat(64),
        receipt,
      ]);
      expect(await handoff(1, "unknown", {}, second?.action_id)).toEqual([{ sent: true }]);
      expect(await sweep()).toEqual([{ alerts: 1 }]);
      await delivery("delivered");
      expect(await sweep()).toEqual([{ alerts: 0 }]);
      const secondProvider = crypto.randomUUID();
      for (const event of ["accepted", "delivered", "delivered"]) {
        await rows("select public.reconcile_sample_delivery($1,$2,$3)", [
          second?.action_id,
          secondProvider,
          event,
        ]);
      }
      expect(await usage()).toEqual([{ review_delivery: "delivered", units: 2 }]);
      expect(await capacity(owner)).toEqual([{ remaining: "8" }]);
      await db.exec("rollback to recurring");
      expect(await handoff(2)).toEqual([{ sent: true }]);
      expect(await outcome()).toEqual([{ outcome: "sample_accepted" }]);
      await advance(901);
      expect(await capacity(owner)).toEqual([{ remaining: "9" }]);
      await advance(899);
      expect(await handoff(1, "accepted", {}, second?.action_id)).toEqual([{ sent: false }]);
      expect(await handoff(3)).toEqual([{ sent: false }]);
      await db.query(
        "update public.review_consents set sample_at=now()-interval '12 months' where invitation=$1",
        [link?.token],
      );
      await rows("select public.drop_spent_contacts()");
      expect(
        await rows(
          "select sample_match is null as forgotten from public.review_consents where invitation=$1",
          [link?.token],
        ),
      ).toEqual([{ forgotten: true }]);
      expect(await outcome()).toEqual([{ outcome: "sample_accepted" }]);
    } finally {
      await db.exec("rollback");
    }
    // A claim must never charge a reserved place or enter the receipt sender.
    await db.exec("begin");
    try {
      await db.query("update public.actions set not_before=now() where id=$1", [initialAction?.id]);
      const claim = () =>
        as("service_role", null, () =>
          rows("select public.claim_action($1) attempts", [initialAction?.id]),
        );
      expect(await claim()).toEqual([{ attempts: 0 }]);
      await db.query(
        "update public.actions set not_before=now()-interval '15 minutes' where id=$1",
        [initialAction?.id],
      );
      await as("service_role", null, () => rows("select public.lapse_actions()"));
      expect(
        await rows("select release_reason from public.review_links where action_id=$1", [
          initialAction?.id,
        ]),
      ).toEqual([{ release_reason: "expire" }]);
    } finally {
      await db.exec("rollback");
    }
    await db.exec("begin");
    try {
      await db.query("update public.actions set not_before=now() where id=$1", [initialAction?.id]);
      await db.query("update public.locations set paused_by_plan=true where id=$1", [loc]);
      expect(
        await as("service_role", null, () =>
          rows("select public.claim_action($1) attempts", [initialAction?.id]),
        ),
      ).toEqual([{ attempts: 0 }]);
      expect(
        await rows("select status from public.actions where id=$1", [initialAction?.id]),
      ).toEqual([{ status: "lapsed" }]);
    } finally {
      await db.exec("rollback");
    }
    await db.query(
      "update public.organizations set allowances=allowances || '{\"standing_permission\":true}' where id=$1",
      [merchant],
    );
    const give = (user: string) =>
      as("authenticated", user, () =>
        rows("select id from public.give_standing_permission($1,'review_request')", [merchant]),
      );
    await expect(give(owner)).rejects.toThrow(/three/);
    await db.exec("begin");
    try {
      await db.query(
        `insert into public.actions(location_id,kind,subject,basis,summary,written_by,status,approved_by,approved_at,done_at)
        select $1,'review_request',i::text,'fixture','Sample request','rule','done',$2,now(),now()
        from generate_series(1,3) i`,
        [loc, member],
      );
      expect(await give(member)).toEqual([]);
      expect(await give(operator)).toEqual([]);
      expect(await give(owner)).toHaveLength(1);
      const automatic = await reserveAnother();
      const automaticState = () =>
        rows(
          "select status,approved_under is not null as standing,lapses_at=reserved_for as cutoff from public.actions join public.review_links on action_id=id where token=$1",
          [automatic],
        );
      expect(await automaticState()).toEqual([
        { status: "approved", standing: true, cutoff: true },
      ]);
      await as("authenticated", owner, () =>
        rows("select 1 from public.end_standing_permission($1,'review_request')", [merchant]),
      );
      expect(await automaticState()).toEqual([
        { status: "proposed", standing: false, cutoff: true },
      ]);
      await db.query("update public.review_links set reserved_for=now() where token=$1", [
        automatic,
      ]);
      expect(await as("authenticated", member, approveAll)).toEqual([{ approved: 0 }]);
      expect(await capacity(owner)).toEqual([{ remaining: "9" }]);
      const stale = await reserveAnother();
      await db.query("update public.locations set paused_by_plan=true where id=$1", [loc]);
      expect(await as("authenticated", member, approveAll)).toEqual([{ approved: 0 }]);
      expect(
        await rows("select release_reason from public.review_links where token=$1", [stale]),
      ).toEqual([{ release_reason: "fail" }]);
    } finally {
      await db.exec("rollback");
    }
    const lookup = (key = proof.address_key) =>
      rows("select public.review_consent($1,$2) evidence", [link?.token, key]);
    const direct = () => rows("select * from public.review_consents");
    for (const user of [owner, member, stranger, operator, null]) {
      const role = user ? "authenticated" : "anon";
      await expect(as(role, user, direct)).rejects.toThrow(/permission denied/);
      await expect(as(role, user, () => lookup())).rejects.toThrow(/permission denied/);
    }
    await expect(as("service_role", null, direct)).rejects.toThrow(/permission denied/);
    const download = await as("authenticated", owner, () =>
      rows("select public.export_organization($1)", [merchant]),
    );
    expect(JSON.stringify(download)).not.toContain(proof.address_key);
    expect(JSON.stringify(download)).not.toContain(link?.token);
    await as("service_role", null, async () => {
      expect(await lookup("b".repeat(64))).toEqual([{ evidence: null }]);
      expect(await lookup()).toMatchObject([
        {
          evidence: {
            location_id: loc,
            invitation: link?.token,
            transaction_id: expect.any(String),
            business_key: expect.stringMatching(/^[a-f0-9]{64}$/),
            consent_version: proof.consent_version,
            adult: true,
            nc_resident: true,
            verified_at: expect.any(String),
            withdrawn_at: null,
            outcome: "sample_unsent",
          },
        },
      ]);
    });
    await db.query(
      "update public.review_links set reserved_for=now()-interval '16 minutes' where token=$1",
      [link?.token],
    );
    await as("service_role", null, async () => {
      expect(await place("expire")).toEqual([{ ok: true }]);
      expect(await place("available")).toEqual([{ ok: false }]);
      expect(await place("fail")).toEqual([{ ok: false }]);
      expect(await place("reserve", proof)).toEqual([{ ok: false }]);
    });
    expect(await capacity(member)).toEqual([{ remaining: "10" }]);
    const file = crypto.randomUUID();
    expect(
      await rows(
        "select expires_at=verified_at+interval '3 years' as proposed from public.review_consents where invitation=$1",
        [link?.token],
      ),
    ).toEqual([{ proposed: true }]);
    const hold = (reference: string, until: string | null) =>
      rows("select public.review_consent_hold($1,$2,$3) ok", [link?.token, reference, until]);
    const future = "2099-01-01";
    for (const user of [owner, member, stranger, operator]) {
      await expect(as("authenticated", user, () => hold(file, future))).rejects.toThrow(
        /permission denied/,
      );
    }
    const sweep = () => as("service_role", null, () => rows("select public.drop_spent_contacts()"));
    // PostgreSQL keeps now() fixed within a transaction. Check the boundary before cleanup.
    await db.exec("begin");
    try {
      await db.query("update public.review_consents set expires_at=now() where invitation=$1", [
        link?.token,
      ]);
      expect(await as("service_role", null, () => lookup())).toEqual([{ evidence: null }]);
    } finally {
      await db.exec("rollback");
    }
    await as("service_role", null, async () => {
      expect(await hold(file, "2000-01-01")).toEqual([{ ok: false }]);
      expect(await hold(file, "infinity")).toEqual([{ ok: false }]);
      expect(await hold(file, future)).toEqual([{ ok: true }]);
      expect(await hold(crypto.randomUUID(), future)).toEqual([{ ok: false }]);
    });
    await db.query("update public.review_consents set expires_at=now() where invitation=$1", [
      link?.token,
    ]);
    await sweep();
    await as("service_role", null, async () => {
      expect(await hold(crypto.randomUUID(), null)).toEqual([{ ok: false }]);
      expect(await lookup()).toMatchObject([
        { evidence: { outcome: "expire", withdrawn_at: null } },
      ]);
      expect(await hold(file, null)).toEqual([{ ok: true }]);
      expect(await lookup()).toEqual([{ evidence: null }]);
    });
    await sweep();
    expect(
      await rows("select * from public.review_consents where invitation=$1", [link?.token]),
    ).toEqual([]);
    const at = async (clock: string) =>
      (
        await rows<{ state: string }>(
          "select public.merchant_renewal_at($1,$2,$3)->>'state' as state",
          [loc, owner, clock],
        )
      )[0]?.state;
    const due = (await renewal(owner))?.due_at ?? "";
    expect(await at(new Date(Date.parse(due) - 1).toISOString())).toBe("current");
    expect(await at(due)).toBe("expired");
    await expect(as("authenticated", owner, () => at(due))).rejects.toThrow(/permission denied/);
    await db.query(
      "update public.merchant_setups set accepted_at=now()-interval '1 year' where review_id=$1",
      [base.review_id],
    );
    expect(await renewal(null)).toMatchObject({ state: "expired", notice: true });
    expect(await binding()).toEqual([{ review_id: null }]);
    expect(await offer()).toEqual([{ offer: null }]);
    expect(await setup(owner)).toMatchObject({ step: "renew" });
    await db.query(
      "update public.merchant_setups set accepted_at=now(), version='previous' where review_id=$1",
      [base.review_id],
    );
    expect(await renewal(owner)).toMatchObject({ state: "agreement", notice: true });
    await db.query("update public.merchant_setups set version=$2 where review_id=$1", [
      base.review_id,
      base.version,
    ]);
    await db.query(
      "insert into public.business_holds select business_key,'separate hold',now()+interval '1 day' from public.business_reviews where id=$1",
      [base.review_id],
    );
    expect(await renewal(owner)).toMatchObject({ state: "restricted" });
    expect(await renewal(null)).toMatchObject({ state: "restricted" });
    await db.query("delete from public.business_holds where authority='separate hold'");

    await db.query("update public.locations set time_zone='America/Chicago' where id=$1", [loc]);
    await db.query("update public.locations set time_zone='America/New_York' where id=$1", [loc]);
    expect(await renewal(owner)).toMatchObject({ state: "review", notice: true });
    expect(await setup(owner)).toBeNull();
    await db.query(
      "update public.memberships set role='owner' where organization_id=$1 and user_id=$2",
      [merchant, admin],
    );
    await verify();
    expect(await setup(admin)).toBeNull();
    expect(await setup(owner)).toBeNull();
    await verify(true);
    expect(await setup(admin)).toMatchObject({ step: "contacts" });
    expect(await renewal(owner)).toMatchObject({ state: "setup", notice: true });
    for (const user of [owner, admin]) {
      const review_id = (await setup(user))?.review_id;
      await setup(user, { ...contacts, review_id });
      expect(await renewal(user)).toMatchObject({ state: "setup", notice: true });
      await setup(user, { ...destination, review_id });
      await setup(user, { ...agreement, review_id });
      await setup(user, {
        ...base,
        review_id,
        step: "preview",
        approved: true,
        wording: "2026-12-21",
      });
      await setup(user, { ...base, review_id, step: "test", code: "482615" });
      expect(await renewal(user)).toMatchObject({ state: "current", notice: false });
    }
    const first = await renewal(owner);
    expect(await renewal(null)).toEqual(first);
    await db.query(
      "update public.memberships set role='admin' where organization_id=$1 and user_id=$2",
      [merchant, admin],
    );
    await verify();
    expect(await setup(owner)).toMatchObject({
      step: "contacts",
      accepted_at: null,
      tested_at: null,
    });
    expect(await setup(owner, contacts)).toBeNull();
    expect(await renewal(owner)).toMatchObject({ state: "setup" });
    expect(
      await rows("select accepted_at from public.merchant_setups where review_id=$1", [
        base.review_id,
      ]),
    ).toHaveLength(1);
    await db.query(
      "update public.business_reviews set reviewed_at=now()-interval '1 year' where location_id=$1",
      [loc],
    );
    expect(await setup(owner)).toMatchObject({ step: "renew" });
    expect(
      await setup(owner, { ...contacts, review_id: (await setup(owner))?.review_id }),
    ).toBeNull();
    await db.query("delete from public.organizations where id=$1", [merchant]);
    expect(
      await rows("select * from public.merchant_setups where review_id=$1", [base.review_id]),
    ).toEqual([]);
  });

  it("keeps business review evidence restricted and invalidates stale or changed approvals", async () => {
    const read = (user: string, decision?: object) => review(joes, user, decision);
    expect(await read(stranger)).toBeNull();
    expect(await read(member)).toEqual({ status: "needs_review" });
    const decision = {
      revision: (await read(operator))?.revision,
      outcome: "verify",
      business_ref: "NC-12345",
      legal_name: "Example Pizza LLC",
      postal_address: "1 Example St, Raleigh NC 27601",
      business_email: "office@example.com",
      reply_email: "reply@example.com",
      control: "listing",
      authority_confirmed: true,
      address_authorized: true,
      mailboxes_confirmed: true,
      identity_confirmed: true,
    };
    expect(await read(owner, decision)).toBeNull();
    expect(await read(operator, { ...decision, authority_confirmed: false })).toBeNull();
    expect(await read(operator, decision)).toMatchObject({ status: "verified" });
    expect(await read(operator, decision)).toBeNull();
    expect(await read(member)).toEqual({ status: "verified" });
    for (const user of [stranger, owner, member]) {
      expect(
        await as("authenticated", user, () => rows("select * from public.business_reviews")),
      ).toEqual([]);
    }
    expect(
      await as("authenticated", operator, () =>
        rows(
          "select evidence->>'legal_name' legal_name from public.business_reviews where location_id=$1",
          [joes],
        ),
      ),
    ).toEqual([{ legal_name: decision.legal_name }]);
    expect(
      await rows(
        "select actor_id, detail->>'status' as status from public.operator_actions where action='business_review' and organization_id=$1",
        [org],
      ),
    ).toEqual([{ actor_id: operator, status: "verified" }]);
    await db.query("update public.locations set primary_category='Dental clinic' where id=$1", [
      joes,
    ]);
    expect(await read(member)).toEqual({ status: "denied" });
    await db.query("update public.locations set primary_category='Pizza restaurant' where id=$1", [
      joes,
    ]);
    expect(await read(owner)).toEqual({ status: "needs_review" });
    expect(
      await read(operator, { ...decision, revision: (await read(operator))?.revision }),
    ).toMatchObject({ status: "verified" });
    await db.query(
      "update public.memberships set role='owner' where organization_id=$1 and user_id=$2",
      [org, admin],
    );
    expect(await read(owner)).toEqual({ status: "needs_review" });
    await db.query(
      "update public.memberships set role='admin' where organization_id=$1 and user_id=$2",
      [org, admin],
    );
    expect(await read(owner)).toEqual({ status: "needs_review" });
  });

  it("carries a business review restriction across accounts and only authorized holds across closure", async () => {
    const decide = async (loc: string, outcome: string, business_ref = "NC-65432") =>
      review(loc, operator, {
        revision: (await review(loc, operator))?.revision,
        business_ref,
        outcome,
        legal_name: "New Shop",
        postal_address: "1 Example Road",
        business_email: "a@example.com",
        reply_email: "b@example.com",
        control: "listing",
        identity_confirmed: true,
        mailboxes_confirmed: true,
        address_authorized: true,
        authority_confirmed: true,
      });
    const first = await organizationOf("First shop", stranger);
    const old = await locationOf(first);
    const replacement = await locationOf(org);
    expect(await decide(old, "verify")).toMatchObject({ status: "verified" });
    expect(await decide(replacement, "verify")).toMatchObject({ status: "needs_review" });
    expect(await review(old, stranger)).toEqual({ status: "needs_review" });
    await db.query("update public.locations set phone='5550100' where id=$1", [replacement]);
    expect(await review(old, stranger)).toEqual({ status: "needs_review" });
    expect(await decide(replacement, "verify")).toMatchObject({ status: "verified" });
    expect(await review(old, stranger)).toEqual({ status: "needs_review" });
    expect(await decide(old, "deny")).toMatchObject({ status: "denied" });
    expect(await review(replacement, owner)).toEqual({ status: "needs_review" });
    expect(await decide(replacement, "verify", "nc-65432")).toMatchObject({ status: "denied" });
    expect(await review(replacement, member)).toEqual({ status: "denied" });
    await db.query("delete from public.organizations where id=$1", [first]);
    expect(
      await rows("select id from public.business_reviews where organization_id=$1", [first]),
    ).toEqual([]);
    expect(await rows("select * from public.business_holds")).toEqual([]);
    const other = await organizationOf("Other shop", stranger);
    const next = await locationOf(other);
    await decide(next, "deny", "NC-98765");
    await as("service_role", null, () =>
      db.query(
        `insert into public.business_holds(business_key,authority,expires_at)
      select business_key,'approved synthetic decision',now()+interval '1 day' from public.business_reviews where location_id=$1`,
        [next],
      ),
    );
    await db.query("delete from public.organizations where id=$1", [other]);
    for (const user of [stranger, owner, operator])
      await expect(
        as("authenticated", user, () => rows("select * from public.business_holds")),
      ).rejects.toThrow(/permission denied/);
    expect(await decide(replacement, "verify", "NC-98765")).toMatchObject({ status: "denied" });
    await db.exec("update public.business_holds set expires_at=now()-interval '1 second'");
    await as("service_role", null, () => db.query("select public.drop_spent_contacts()"));
    expect(await rows("select * from public.business_holds")).toEqual([]);
    expect(await decide(replacement, "verify", "NC-98765")).toMatchObject({ status: "verified" });
    for (const category of [
      null,
      "Unfamiliar",
      "Cafe or retail",
      "Veterinary clinic",
      "Childcare",
      "Insurance",
      "Tax",
      "Funeral",
      "Shelter",
      "Substance-use treatment",
      "Financial advice",
    ]) {
      await db.query("update public.locations set primary_category=$1 where id=$2", [
        category,
        replacement,
      ]);
      expect(await decide(replacement, "verify")).toBeNull();
      expect((await review(replacement, owner))?.status).toBe(
        [null, "Unfamiliar", "Cafe or retail"].includes(category) ? "needs_review" : "denied",
      );
    }
    await db.query("delete from public.locations where id=$1", [replacement]);
  });

  it("are a counted allowance that no plan includes, and a kind of connection that needs it", async () => {
    expect(
      await rows("select counted from public.allowance_kinds where key = 'review_requests'"),
    ).toEqual([{ counted: true }]);
    expect(await rows("select key from public.plans where allowances ? 'review_requests'")).toEqual(
      [],
    );
    expect(
      await rows(
        "select allowance from public.connection_kind_allowances where kind = 'review_requests'",
      ),
    ).toEqual([{ allowance: "review_requests" }]);
  });

  it("are turned on only by an owner or admin, with no sign-in and a new receipt address", async () => {
    for (const user of [stranger, member, operator]) {
      expect(await as("authenticated", user, () => rows(turnOn, on(joes))), user).toEqual([]);
    }
    await expect(as("anon", null, () => db.query(turnOn, on(joes)))).rejects.toThrow(
      /permission denied/,
    );

    const args = on(joes);
    expect(await as("authenticated", admin, () => rows(turnOn, args))).toEqual([
      {
        id: args[1],
        kind: "review_requests",
        label: "Joe's Pizza",
        status: "working",
        connected_by_email: "admin@example.com",
      },
    ]);
    const [kept] = await rows<{ receipt_address: string; site: string; reply_to: string }>(
      "select receipt_address, site, reply_to from public.review_request_settings where connection_id = $1",
      [args[1]],
    );
    expect(kept?.receipt_address).toMatch(/^[0-9a-f]{32}$/);
    expect(kept).toMatchObject({ site: "google.com", reply_to: "owner@example.com" });
    expect(
      await rows("select location_id from public.connection_locations where connection_id = $1", [
        args[1],
      ]),
    ).toEqual([{ location_id: joes }]);
    expect(
      await rows("select 1 from public.connection_secrets where connection_id = $1", [args[1]]),
    ).toEqual([]);
    // Once for a location.
    await expect(as("authenticated", owner, () => db.query(turnOn, on(joes)))).rejects.toThrow(
      /on for this location already/,
    );
  });

  it("are refused without a time zone, for a confidential category, without the word, and for a site with no listing", async () => {
    const noZone = await locationOf(org, { zone: null as unknown as string });
    const clinic = await locationOf(org, { category: "Family dental clinic" });
    const plain = await locationOf(org);
    // Listings on BBB and Trustpilot whose addresses give no review form.
    const formless = await locationOf(org, { google: false });
    await db.query(
      `insert into public.listings (location_id, site, url) values
        ($1, 'bbb.org', 'https://www.bbb.org/ca/on/toronto/profile/joes'),
        ($1, 'trustpilot.com', 'https://www.trustpilot.com/categories/pizza')`,
      [formless],
    );
    for (const [args, why] of [
      [on(noZone), /time zone/],
      [on(clinic), /confidential/],
      [on(plain, "google.com", false), /Confirm that your customer list/],
      [on(plain, "google.com", null), /Confirm that your customer list/],
      [on(plain, "bbb.org"), /listing to be reviewed on/],
      [on(formless, "bbb.org"), /listing to be reviewed on/],
      [on(formless, "trustpilot.com"), /listing to be reviewed on/],
      [on(plain, "yelp.com"), /listing to be reviewed on/],
      [[plain, crypto.randomUUID(), "google.com", "not an address", true], /reply goes to/],
    ] as const) {
      await expect(as("authenticated", owner, () => db.query(turnOn, [...args]))).rejects.toThrow(
        why,
      );
    }
  });

  it("are refused where the organization's plan does not include them", async () => {
    const theirs = await organizationOf("Slice House", stranger, false);
    const slice = await locationOf(theirs);
    await expect(as("authenticated", stranger, () => db.query(turnOn, on(slice)))).rejects.toThrow(
      /does not include review requests/,
    );
    // Nor is one made as any other connection is.
    await db.query(
      `update public.organizations set allowances = allowances || '{"review_requests": 100}'
       where id = $1`,
      [theirs],
    );
    await expect(
      as("authenticated", stranger, () =>
        db.query("select public.create_connection($1, $2, 'review_requests', 'x', 'sealed')", [
          theirs,
          crypto.randomUUID(),
        ]),
      ),
    ).rejects.toThrow(/turn_on_review_requests/);
    await db.query("delete from public.organizations where id = $1", [theirs]);
  });

  it("are read by members and the operator, and by no stranger, and written by no one directly", async () => {
    const read = "select location_id, site from public.review_request_settings";
    for (const user of [owner, member, admin, operator]) {
      expect(await as("authenticated", user, () => rows(read)), user).toEqual([
        { location_id: joes, site: "google.com" },
      ]);
    }
    expect(await as("authenticated", stranger, () => rows(read))).toEqual([]);
    await expect(as("anon", null, () => db.query(read))).rejects.toThrow(/permission denied/);
    for (const user of [owner, operator]) {
      await expect(
        as("authenticated", user, () =>
          db.query("update public.review_request_settings set site = 'bbb.org'"),
        ),
      ).rejects.toThrow(/permission denied/);
      await expect(
        as("authenticated", user, () => db.query("delete from public.review_request_settings")),
      ).rejects.toThrow(/permission denied/);
    }
  });

  it("give a new receipt address when an owner or admin replaces it, and the old one is nobody's", async () => {
    const address = async () =>
      (
        await rows<{ receipt_address: string }>(
          "select receipt_address from public.review_request_settings where location_id = $1 and released_at is null",
          [joes],
        )
      )[0]?.receipt_address;
    const before = await address();
    const replace = "select receipt_address from public.replace_receipt_address($1)";
    for (const user of [stranger, member, operator]) {
      expect(await as("authenticated", user, () => rows(replace, [joes])), user).toEqual([]);
    }
    expect(await address()).toBe(before);

    const [made] = await as("authenticated", owner, () =>
      rows<{ receipt_address: string }>(replace, [joes]),
    );
    expect(made?.receipt_address).toMatch(/^[0-9a-f]{32}$/);
    expect(made?.receipt_address).not.toBe(before);
    expect(await address()).toBe(made?.receipt_address);
    expect(
      await rows("select 1 from public.review_request_settings where receipt_address = $1", [
        before,
      ]),
    ).toEqual([]);
  });

  it("are turned off as a connection is removed, which lets the receipt address go", async () => {
    const [held] = await rows<{ connection_id: string }>(
      "select connection_id from public.review_request_settings where location_id = $1 and released_at is null",
      [joes],
    );
    const id = held?.connection_id ?? "";
    await as("authenticated", admin, () =>
      db.query("select public.request_connection_removal($1)", [id]),
    );
    // While it is being turned off, its address is not replaced.
    expect(
      await as("authenticated", owner, () =>
        rows("select 1 from public.replace_receipt_address($1)", [joes]),
      ),
    ).toEqual([]);
    await db.query("select public.finish_connection_removal($1)", [id]);
    expect(
      await rows<{ released: boolean }>(
        "select released_at is not null as released from public.review_request_settings where connection_id = $1",
        [id],
      ),
    ).toEqual([{ released: true }]);
    // And they can be turned on again, with another address.
    expect(await as("authenticated", owner, () => rows(turnOn, on(joes)))).toHaveLength(1);
  });

  it("are turned off with their location", async () => {
    const gone = await locationOf(org);
    const [made] = await as("authenticated", owner, () => rows<{ id: string }>(turnOn, on(gone)));
    await db.query("delete from public.locations where id = $1", [gone]);
    expect(
      await rows("select status, removal_reason from public.connections where id = $1", [made?.id]),
    ).toEqual([{ status: "removing", removal_reason: "location" }]);
  });

  it("tell a confidential category as the shared package does", async () => {
    const said = async (category: string) =>
      (
        await rows<{ confidential: boolean }>(
          "select public.is_confidential_category($1) as confidential",
          [category],
        )
      )[0]?.confidential;
    for (const category of [
      ...CONFIDENTIAL_KINDS,
      ...CONFIDENTIAL_KINDS.map((kind) => `${kind.toUpperCase()}S near me`),
      "Pizza restaurant",
      "Lawn care service",
      "Health food store",
      "Paralegal services",
    ]) {
      expect(await said(category), category).toBe(isConfidentialCategory(category));
    }
  });
});
