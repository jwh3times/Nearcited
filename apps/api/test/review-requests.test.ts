import {
  ConnectionSchema,
  LocationReviewRequestsSchema,
  LocationSchema,
  OrganizationSchema,
  ReviewRequestSettingsSchema,
  type TrackedQuery,
  TrackedQuerySchema,
} from "@nearcited/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { consumeAction } from "../src/actions";
import { askingKeys } from "../src/actions/review-requests";
import { createApp } from "../src/app";
import { removeConnection } from "../src/connections";
import type { Env } from "../src/env";
import { readFoundMessage, recordFound } from "../src/found";
import { PrivacyCenter } from "../src/privacy-center";
import { ReviewPrivacy, SampleVerification, sampleStopReply } from "../src/review-verification";
import { createMemoryDb, type MemoryDb, memoryStore } from "./memory-store";
import { signed, WEBHOOK_SECRET } from "./signed-review";

const alice = "a0000000-0000-4000-8000-000000000001";
const bob = "b0000000-0000-4000-8000-000000000002";
const carol = "c0000000-0000-4000-8000-000000000003";
const dave = "d0000000-0000-4000-8000-000000000004";
const erin = "e0000000-0000-4000-8000-000000000005";

const GOOGLE = "https://g.page/r/joes-pizza/review";
const BBB = "https://www.bbb.org/us/nc/raleigh/profile/pizza/joes-pizza-0593-1234";

let db: MemoryDb;
let env: Env;

/** In these tests the bearer token is simply the user's ID. */
const app = createApp({
  authenticate: async (request) => {
    const userId = request.headers.get("Authorization")?.replace("Bearer ", "");
    return userId
      ? { user: { id: userId, email: `${userId}@example.com` }, store: memoryStore(db, userId) }
      : null;
  },
  publicStore: () => memoryStore(db, "nobody"),
});

function call(user: string | null, method: string, path: string, body?: unknown) {
  return app.request(
    `/api${path}`,
    {
      method,
      headers: {
        ...(user ? { Authorization: `Bearer ${user}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env,
  );
}

const errorOf = async (response: Response) =>
  ((await response.json()) as { error: { code: string; message: string } }).error;

it("keeps copied review links direct-only across local midnight without consent or work", async () => {
  const { location } = await withLocation({ allowed: false });
  const path = `/locations/${location.id}/review-links`;
  const declaration = { transaction_id: crypto.randomUUID(), completed: true };
  expect((await call(carol, "POST", path, declaration)).status).toBe(404);
  expect((await call(erin, "POST", path, declaration)).status).toBe(404);
  expect((await call(bob, "POST", path, { ...declaration, completed: false })).status).toBe(422);
  expect((await call(bob, "POST", path, { ...declaration, email: "a@example.org" })).status).toBe(
    422,
  );
  db.now = "2026-03-09T03:59:59.999Z";
  const issue = async () =>
    (await call(bob, "POST", path, declaration)).json() as Promise<{ token: string }>;
  const { token } = await issue();
  expect(token).toBeTruthy();
  const link = `/review-links/${token}`;
  const open = async () => {
    const response = await call(null, "GET", link);
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    const page = await response.text();
    expect(page).toContain(`href="${GOOGLE}"`);
    expect(page).toContain("Leave a review now");
    expect(page).toMatch(/disabled[^>]*>Email me a review link tomorrow/);
    expect(page).not.toMatch(/<input|<form|<script/);
    return page;
  };
  const first = await open();
  expect(first).toContain("Email is unavailable");
  expect(await open()).toBe(first);
  db.now = "2026-03-09T04:00:00.000Z";
  expect(await issue()).toEqual({ token });
  expect(await open()).toContain("Email expired at local midnight");
  expect((await call(null, "GET", `/review-links/${declaration.transaction_id}`)).status).toBe(404);
  expect(db.actions).toHaveLength(0);
  expect(db.customerContacts).toHaveLength(0);
  expect(db.reviewRequests).toHaveLength(0);
});

it("withdraws direct invitations on deletion or closure and handles unknown local time", async () => {
  const { location, organization } = await withLocation({ details: { time_zone: null } });
  const staff = memoryStore(db, bob);
  const token = await staff.issueReviewLink(location.id, crypto.randomUUID());
  const path = `/review-links/${token}`;
  expect(await (await call(null, "GET", path)).text()).toContain("Email is unavailable");
  const owner = memoryStore(db, alice);
  const another = await owner.createLocation(organization.id, { ...location, name: "Another" });
  await owner.setListing(another.id, "google.com", GOOGLE);
  const second = await staff.issueReviewLink(another.id, crypto.randomUUID());
  expect(second).toBeTruthy();
  await owner.deleteLocation(another.id);
  expect((await call(null, "GET", `/review-links/${second}`)).status).toBe(404);
  await owner.requestClosing(organization.id, organization.name);
  expect((await call(null, "GET", path)).status).toBe(404);
});

async function sampleMerchant(website?: string) {
  db.testAccounts.add(alice);
  const { location } = await withLocation({
    details: { country_code: "US", ...(website ? { website } : {}) },
  });
  return { location, ...(await finishSetup(location)) };
}

/** The operator verifies the business. */
async function verifyBusiness(location: { id: string }) {
  const operator = memoryStore(db, erin);
  const revision = (await operator.businessReview(location.id))?.revision ?? "";
  const contacts = {
    reply_email: "reply@example.com",
    postal_address: "1 Example Road, Raleigh NC 27601",
  };
  await operator.businessReview(location.id, {
    ...contacts,
    revision,
    outcome: "verify",
    business_ref: "NC-54321",
    legal_name: "Example LLC",
    business_email: "office@example.com",
    control: "listing",
    identity_confirmed: true,
    authority_confirmed: true,
    address_authorized: true,
    mailboxes_confirmed: true,
  });
  return { operator, contacts };
}

/** The operator verifies the business and its owner finishes the setup, as after any change to it. */
async function finishSetup(location: { id: string }) {
  const { operator, contacts } = await verifyBusiness(location);
  const owner = memoryStore(db, alice);
  const setup = await owner.merchantSetup(location.id);
  if (!setup) throw new Error("Missing setup");
  const base = { review_id: setup.review_id, version: setup.version };
  await owner.merchantSetup(location.id, { ...base, step: "contacts", ...contacts });
  await owner.merchantSetup(location.id, { ...base, step: "destination", url: GOOGLE });
  await owner.merchantSetup(location.id, { ...base, step: "agreement", accepted: true });
  await owner.merchantSetup(location.id, {
    ...base,
    step: "preview",
    approved: true,
    wording: "2026-12-26",
  });
  await owner.merchantSetup(location.id, { ...base, step: "test", code: "482615" });
  return { owner, operator };
}

it.each([
  ["2027-03-13", "2027-03-14T14:"],
  ["2027-04-10", "2027-04-11T14:"],
  ["2027-11-06", "2027-11-07T15:"],
] as const)(
  "limits simulated handoffs to the original local morning, for a job on %s",
  async (day, morning) => {
    db = createMemoryDb();
    db.now = day + "T18:00:00.000Z";
    const { location, owner } = await sampleMerchant();
    const token = await owner.issueReviewLink(location.id, crypto.randomUUID());
    if (!token) throw new Error("Missing invitation");
    env.CONNECTIONS_KEY = btoa("s".repeat(32));
    const keys = await askingKeys(env.CONNECTIONS_KEY);
    if (!keys) throw new Error("Missing sample signing key");
    const address = "pizza-lover@example.test";
    const kept = () => [...db.reviewAddresses.values()].map((row) => row.address);
    let receipt = "";
    let code = "";
    const verification = new SampleVerification(
      () => Date.parse(db.now ?? ""),
      (_to, text, _headers, id) => {
        receipt = id;
        code = text.match(/\d{6}/)?.[0] ?? "";
      },
      worker(),
      new ReviewPrivacy(crypto.getRandomValues(new Uint8Array(32))),
      keys,
    );
    const simulated = createApp({
      authenticate: async () => null,
      publicStore: () => memoryStore(db, "nobody"),
      verification,
    });
    const post = (data: Record<string, string>) =>
      simulated.request(
        `/api/review-links/${token}`,
        {
          method: "POST",
          headers: { "CF-Connecting-IP": "192.0.2.8" },
          body: new URLSearchParams(data),
        },
        env,
      );
    const request = await post({ step: "request", address, eligible: "yes", consent: "yes" });
    const attempt = (await request.text()).match(/name="attempt" value="([^"]+)"/)?.[1] ?? "";
    await post({ step: "verify", attempt, code });
    expect(kept()).toEqual([address]);
    expect(await memoryStore(db, bob).approveReviewRequests(location.id)).toBe(1);
    const id = db.actions[0]?.id ?? "";
    const inbox: ReturnType<typeof import("../src/email/review-request").reviewRequestPayload>[] =
      [];
    const retries: (number | undefined)[] = [];
    let acknowledged = 0;
    const provider_id = crypto.randomUUID();
    const deliver = (
      attempt: number,
      response: "temporary" | "accepted" | "unknown" = "accepted",
    ) =>
      consumeAction(
        { action_id: id, step: "carry_out" },
        {
          ack: () => {
            acknowledged++;
          },
          retry: (options) => retries.push(options?.delaySeconds),
        },
        {
          store: dispatch,
          key: null,
          now: new Date(db.now ?? ""),
          sampleHandoff: {
            provider_id,
            inbox,
            keys,
            origin: "https://sample.example",
            activated: true,
            sender: true,
            unsubscribe: true,
            complaints: true,
            bounces: true,
            attempt,
            response,
            checked_at: db.now ?? "",
          },
        },
      );
    const dispatch = worker();
    expect(await deliver(1)).toBe("not_yet");
    db.now = morning + "00:00.000Z";
    expect(await deliver(1, "temporary")).toBe("again");
    expect(await deliver(1)).toBe("busy");
    expect(kept()).toEqual([address]);
    expect(retries).toEqual([600]);
    expect(inbox).toHaveLength(0);
    expect(acknowledged).toBe(2);
    if (day.endsWith("10")) {
      const handoff = dispatch.sampleReviewHandoff.bind(dispatch);
      dispatch.sampleReviewHandoff = async (action, script) => {
        const result = await handoff(action, script);
        if (result) throw new Error("Lost response");
        return result;
      };
      await expect(deliver(2)).rejects.toThrow("Lost response");
      expect(await deliver(2)).toBe("not_approved");
      expect(kept()).toEqual([]);
      expect(inbox).toHaveLength(0);
    } else if (day.endsWith("13")) {
      db.now = morning + "14:59.999Z";
      const results = await Promise.all([deliver(2), deliver(2)]);
      expect(results.filter((r) => r === "done")).toHaveLength(1);
      expect(inbox).toHaveLength(1);
      const mail = inbox[0];
      if (!mail) throw new Error("Missing review invitation");
      expect(mail.tags).toContainEqual({ name: "delivery", value: id });
      expect(kept()).toEqual([]);
      // Neither the history nor the download says whom it went to.
      const history = await (await call(bob, "GET", `/locations/${location.id}/actions`)).text();
      const download = await owner.exportOrganization(location.organization_id);
      for (const text of [history, JSON.stringify(download)]) {
        expect(text).toContain("Sample Google review request");
        expect(text).not.toMatch(/example\.test|•••/);
      }
      env.REVIEW_STOP_KEY = "s".repeat(64);
      env.RESEND_WEBHOOK_SECRET = WEBHOOK_SECRET;
      const event = async (type: string, valid = true, email_id = provider_id) => {
        const body = JSON.stringify({
          type,
          data: { email_id, tags: { kind: "review_request", delivery: id } },
        });
        const headers = await signed(valid ? body : body + " ");
        return (await app.request("/api/resend/webhook", { method: "POST", headers, body }, env))
          .status;
      };
      expect(await event("email.delivered", false)).toBe(400);
      expect(await event("email.delivered", true, crypto.randomUUID())).toBe(200);
      expect(await event("email.opened")).toBe(200);
      expect(await owner.getAction(id)).toMatchObject({ review_delivery: "accepted" });
      expect(await Promise.all([event("email.delivered"), event("email.delivered")])).toEqual([
        200, 200,
      ]);
      expect(await event("email.sent")).toBe(200);
      expect(await owner.getAction(id)).toMatchObject({ review_delivery: "delivered" });
      expect((await owner.getAllowanceUse(location.organization_id)).review_requests).toBe(1);
      const stop = await keys.choiceToken(receipt);
      expect(mail).toMatchObject({
        to: [address],
        from: '"Joe\'s Pizza" <reviews@nearcited.com>',
        replyTo: "reply@example.com",
        subject: "Would you review Joe's Pizza on Google?",
        headers: {
          "List-Unsubscribe": `<https://sample.example/api/opt-out/${stop}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      });
      for (const phrase of [
        "You requested",
        "honest feedback, positive or negative",
        "optional",
        "review solicitation",
        "Replies go directly",
        "1 Example Road, Raleigh NC 27601",
        "https://sample.example/privacy",
        `Unsubscribe from review requests: https://sample.example/opt-out/${stop}`,
      ]) {
        expect(mail.text).toContain(phrase);
      }
      expect(mail.text).not.toMatch(/all marketing/i);
      const path = mail.text.match(/https:\/\/sample.example(\/r\/\S+)/)?.[1] ?? "";
      env.SCAN_QUEUE.send = async () => {
        throw new Error("Offline");
      };
      const html = await (await app.request(path, {}, env)).text();
      const answers = Array.from(
        html.matchAll(/name="answer" value="([^"]+)"/g),
        (m) => m[1] ?? "",
      );
      expect(answers).toContain("skipped");
      expect(answers.length).toBeGreaterThan(5);
      for (const answer of answers) {
        const reply = await app.request(
          path,
          { method: "POST", body: new URLSearchParams({ answer }) },
          env,
        );
        expect(reply.status).toBe(303);
        expect(reply.headers.get("location")).toBe(GOOGLE);
      }
      expect(await deliver(3)).toBe("not_approved");
      const queued: unknown[] = [];
      env.SCAN_QUEUE.send = async (message) => {
        queued.push(message);
        return { metadata: { metrics: { backlogCount: 0, backlogBytes: 0 } } };
      };
      await app.request(path, {}, env);
      await app.request(
        path,
        { method: "POST", body: new URLSearchParams({ answer: "search" }) },
        env,
      );
      for (const item of queued) {
        const message = readFoundMessage(item);
        if (!message) throw new Error("Expected a found answer");
        await recordFound(message, { store: worker() });
      }
      await scanThatCited(location.id, [["google.com"]], true);
      const report = await call(alice, "GET", `/locations/${location.id}/found-answers`);
      expect(await report.json()).toMatchObject({
        sample_data: true,
        months: [{ answer: "search", count: 1 }],
        mentions: { before: { checks: 1, named: 1 }, since: { checks: 0, named: 0 } },
      });
      expect(db.foundCounts.size).toBe(0);
    } else {
      expect(await owner.removeMember(location.organization_id, bob)).toBe(true);
      expect(await deliver(2)).toBe("busy");
      expect(inbox).toHaveLength(0);
      db.now = morning + "15:00.000Z";
      expect(await deliver(2)).toBe("busy");
      expect(await worker().getAction(id)).toMatchObject({
        status: "lapsed",
        lapse_reason: "expired",
      });
      expect(kept()).toEqual([]);
    }
  },
);

it("ends a verified request and forgets its address when the business is verified again", async () => {
  db.now = "2026-12-22T18:00:00.000Z";
  const { location, owner } = await sampleMerchant();
  const token = await owner.issueReviewLink(location.id, crypto.randomUUID());
  if (!token) throw new Error("Missing invitation");
  const receipt = crypto.randomUUID();
  const fingerprint = "a".repeat(64);
  const address = "jane@example.test";
  await worker().sampleReviewPlace(token, { step: "prepare", receipt, fingerprint, address });
  const reserved = await worker().sampleReviewPlace(token, {
    step: "reserve",
    receipt,
    address_key: "e".repeat(64),
    requested_at: db.now,
    consent_version: "2026-12-22",
  });
  expect(reserved).toBe(true);
  await finishSetup(location);
  expect(db.reviewAddresses.size).toBe(0);
  expect(await owner.listLocationActions(location.id)).toMatchObject([
    { status: "lapsed", lapse_reason: "out_of_date" },
  ]);
});

it("ends a verified request and forgets its address when review requests are turned off", async () => {
  db.now = "2026-12-22T18:00:00.000Z";
  const { location, owner } = await sampleMerchant();
  const settings = ReviewRequestSettingsSchema.parse(
    await (await turnOn(alice, location.id, { reply_to: "reply@example.com" })).json(),
  );
  await finishSetup(location);
  const ready = async () => {
    const token = await owner.issueReviewLink(location.id, crypto.randomUUID());
    if (!token) throw new Error("Missing invitation");
    return token;
  };
  const prepare = (token: string, receipt: string = crypto.randomUUID()) =>
    worker().sampleReviewPlace(token, {
      step: "prepare",
      receipt,
      fingerprint: "a".repeat(64),
      address: "jane@example.test",
    });
  const token = await ready();
  const receipt = crypto.randomUUID();
  expect(await prepare(token, receipt)).toBe(true);
  expect(
    await worker().sampleReviewPlace(token, {
      step: "reserve",
      receipt,
      address_key: "e".repeat(64),
      requested_at: db.now,
      consent_version: "2026-12-22",
    }),
  ).toBe(true);
  expect(db.reviewAddresses.size).toBe(1);
  const later = await ready();
  expect((await call(alice, "DELETE", `/connections/${settings.connection_id}`)).status).toBe(200);
  expect(db.reviewAddresses.size).toBe(0);
  expect(await owner.listLocationActions(location.id)).toMatchObject([
    { status: "lapsed", lapse_reason: "turned_off" },
  ]);
  expect(await prepare(later)).toBe(false);
});

it("verifies a requested sample code once without collecting an address on deployed routes", async () => {
  db.now = "2026-12-31T18:00:00Z";
  const { location, owner } = await sampleMerchant();
  const token = await memoryStore(db, bob).issueReviewLink(location.id, crypto.randomUUID());
  const organization = db.organizations[0];
  if (!organization) throw new Error("Missing organization");
  organization.max_locations = 2;
  organization.allowances.review_requests = 3;
  const usage = `${organization.id}:review_requests:2027-01`;
  db.allowanceUse.set(usage, 5);
  const capacity = async (user: string) =>
    (await call(user, "GET", `/locations/${location.id}/review-capacity`)).json();
  expect(await capacity(alice)).toMatchObject({
    month: "2027-01-01",
    scheduled_at: "2027-01-01T15:00:00.000Z",
    remaining: 1,
    owner_notice: false,
  });
  const path = `/review-links/${token}`;
  const sent: string[] = [];
  for (const length of [31, 33]) {
    expect(() => new ReviewPrivacy(new Uint8Array(length))).toThrow(/32-byte consent key/);
  }
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const stable = btoa("a".repeat(32));
  const old = btoa("b".repeat(32));
  const keys = await askingKeys(stable, [old]);
  if (!keys) throw new Error("No signing keys");
  env.CONNECTIONS_KEY = stable;
  env.REVIEW_LINK_KEYS = [btoa("c".repeat(32)), old].join(",");
  env.REVIEW_STOP_KEY = "s".repeat(64);
  let unsubscribe = "";
  const verification = new SampleVerification(
    () => Date.parse(db.now ?? ""),
    (_to, message, headers, receipt) => {
      if (db.reviewChoices.get(receipt)?.cancelled !== false) return;
      sent.push(message);
      expect(headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
      unsubscribe = headers["List-Unsubscribe"] ?? "";
    },
    worker(),
    new ReviewPrivacy(secret),
    keys,
  );
  const store = memoryStore(db, "nobody");
  const simulated = createApp({
    authenticate: async () => null,
    publicStore: () => store,
    verification,
  });
  const address = "someone@example.test";
  const post = async (data: Record<string, string>, invitation = path) => {
    const response = await simulated.request(
      "/api" + invitation,
      {
        method: "POST",
        headers: { "CF-Connecting-IP": "192.0.2.1" },
        body: new URLSearchParams(data),
      },
      env,
    );
    const html = await response.text();
    expect(html).not.toContain(address);
    return html;
  };
  const input = { step: "request", address, eligible: "yes", consent: "yes" };
  expect((await call(null, "POST", path, input)).status).toBe(404);
  env.PROVIDER_MODE = "live";
  expect(await post(input)).not.toContain("Enter your code");
  env.PROVIDER_MODE = "mock";
  const refusals: Record<string, string>[] = [
    { eligible: "" },
    { consent: "" },
    { address: "person@example.org" },
    { dob: "2000-01-01" },
  ];
  for (const invalid of refusals) await post({ ...input, ...invalid });
  expect(sent).toHaveLength(0);
  const html = await post(input);
  expect(await capacity(alice)).toMatchObject({ remaining: 1 });
  expect(html).toContain("Enter your code");
  expect(sent).toHaveLength(1);
  expect(sent[0]).not.toMatch(/google|g\.page/i);
  const choice = sent[0]?.match(/\/opt-out\/(v2\.\S+)/)?.[1];
  expect(choice).toBeTruthy();
  const route = "/api/opt-out/" + choice;
  expect(unsubscribe).toContain(route);
  expect((await simulated.request(route, {}, env)).status).toBe(303);
  expect((await simulated.request(route + "x", { method: "POST" }, env)).status).toBe(404);
  const attempt = html.match(/name="attempt" value="([^"]+)"/)?.[1] ?? "";
  const code = sent[0]?.match(/\d{6}/)?.[0] ?? "";
  const verify = { step: "verify", attempt, code };
  const retry = await post({ ...input, previous: attempt });
  expect(retry).toContain(`name="attempt" value="${attempt}"`);
  const copy = await post({ ...input, address: "another@example.test" });
  expect(copy).not.toContain(attempt);
  const other = copy.match(/name="attempt" value="([^"]+)"/)?.[1] ?? "";
  const wrong = code === "000000" ? "111111" : "000000";
  const refused = await post({ ...verify, attempt: other, code: wrong });
  expect(refused.replaceAll(other, attempt)).toBe(await post({ ...verify, code: wrong }));
  expect(sent).toHaveLength(1);
  expect(await post({ ...verify, attempt: crypto.randomUUID() })).not.toContain("Email verified");
  const results = await Promise.all([post(verify), post(verify)]);
  expect(results.filter((html) => html.includes("Email verified"))).toHaveLength(1);
  expect(await post(verify)).not.toContain("Email verified");
  db.now = "2026-12-31T18:30:00Z";
  expect(await capacity(alice)).toMatchObject({ remaining: 0, owner_notice: true });
  expect(await capacity(bob)).toMatchObject({ remaining: 0, owner_notice: false });
  expect(db.allowanceUse.get(usage)).toBe(5);
  const full = await (await simulated.request("/api" + path, {}, env)).text();
  expect(full).toContain(GOOGLE);
  expect(full).not.toContain('name="address"');
  const another = await owner.issueReviewLink(location.id, crypto.randomUUID());
  expect(another).toBeTruthy();
  // A previously opened form cannot request another code after the pool fills.
  const stale = await post(input, `/review-links/${another}`);
  expect(stale).toContain(GOOGLE);
  expect(stale).not.toContain("Enter your code");
  expect(sent).toHaveLength(1);
  db.allowanceUse.set(usage, 4);
  const used = await (await simulated.request("/api" + path, {}, env)).text();
  expect(used).toContain(GOOGLE);
  expect(used).not.toContain('name="address"');
  db.allowanceUse.set(usage, 5);
  await post(input);
  expect(sent).toHaveLength(1);
  expect(verification.cancelled(token ?? "")).toBe(false);
  await post({ step: "cancel", attempt });
  expect(verification.cancelled(token ?? "")).toBe(false);
  const batch = `/locations/${location.id}/review-approvals`;
  const actions = async () =>
    (await call(bob, "GET", `/locations/${location.id}/actions`)).json() as Promise<{
      waiting: { id: string }[];
      record: { status: string }[];
    }>;
  const queue = await actions();
  expect(queue.waiting).toHaveLength(1);
  const individual = `/actions/${queue.waiting[0]?.id}`;
  expect((await call(bob, "POST", individual + "/approve", {})).status).toBe(409);
  expect(
    (await call(bob, "POST", individual + "/decline", { reason: "Expected rating" })).status,
  ).toBe(409);
  expect((await call(carol, "POST", batch, {})).status).toBe(404);
  expect((await call(erin, "POST", batch, {})).status).toBe(404);
  expect((await call(bob, "POST", batch, { ids: [] })).status).toBe(422);
  db.now = "2027-01-01T05:00:00Z";
  expect(await capacity(bob)).toMatchObject({
    scheduled_at: "2027-01-02T15:00:00.000Z",
    waiting: [{ scheduled_at: "2027-01-01T15:00:00.000Z", remaining: 0 }],
  });
  expect(await (await call(bob, "POST", batch, {})).json()).toEqual({ approved: 1 });
  expect(await (await call(bob, "POST", batch, {})).json()).toEqual({ approved: 0 });
  expect((await actions()).record).toMatchObject([
    { status: "approved", due_at: "2027-01-01T15:00:00.000Z" },
  ]);
  expect(await post(input)).not.toContain("Enter your code");
  expect(await capacity(alice)).toMatchObject({ remaining: 0 });
  const receipt =
    results
      .find((html) => html.includes("Email verified"))
      ?.match(/name="attempt" value="([^"]+)"/)?.[1] ?? "";
  expect(receipt).toBeTruthy();
  const withoutRetiredKey = { ...env, REVIEW_LINK_KEYS: btoa("c".repeat(32)) };
  expect(
    (await simulated.request(route + "/cancel", { method: "POST" }, withoutRetiredKey)).status,
  ).toBe(404);
  expect((await simulated.request(route + "/cancel", { method: "POST" }, env)).status).toBe(204);
  await post({ step: "cancel", attempt: receipt });
  const privacy = new ReviewPrivacy(secret);
  const match = (mailbox: string) => privacy.lookup(worker(), token ?? "", mailbox);
  expect(await match("another@example.test")).toBeNull();
  expect(
    await new ReviewPrivacy(new Uint8Array(32)).lookup(worker(), token ?? "", address),
  ).toBeNull();
  const evidence = await match(address.toUpperCase());
  expect(await privacy.lookup(worker(), token?.toUpperCase() ?? "", address)).toEqual(evidence);
  expect(evidence).toMatchObject({
    outcome: "cancel",
    withdrawn_at: db.now,
    adult: true,
    nc_resident: true,
    wording: expect.stringContaining("I am at least 18 years old and live in North Carolina."),
    consent_version: "2026-12-26",
  });
  expect(evidence?.wording).toContain("one review request from [business] through Nearcited");
  // A dispute about an earlier request still finds the words its customer saw.
  const earlier = db.reviewConsents.get(token ?? "");
  if (!earlier) throw new Error("Missing evidence");
  earlier.record.consent_version = "2026-12-22";
  const second = (await match(address))?.wording;
  expect(second).toContain("we delete it when the request is sent, cancelled or expires.");
  expect(second).toContain("I request one email tomorrow at 10 a.m.");
  earlier.record.consent_version = "2026-12-18";
  expect((await match(address))?.wording).toContain(
    "We discard your readable address after the code request.",
  );
  expect(JSON.stringify(evidence)).not.toMatch(/\S+@example\.test|192\.0\.2\.1|address_key/);
  expect(evidence?.expires_at).toBe("2029-12-31T18:00:00.000Z");
  expect(await capacity(alice)).toMatchObject({ remaining: 1 });
  expect(db.allowanceUse.get(usage)).toBe(5);
  expect((await actions()).record).toMatchObject([{ status: "lapsed" }]);
  const fingerprint = await keys.fingerprint(address);
  const canPrepare = async () => {
    const link = await owner.issueReviewLink(location.id, crypto.randomUUID());
    if (!link) throw new Error("Missing invitation");
    return worker().sampleReviewPlace(link, {
      step: "prepare",
      receipt: crypto.randomUUID(),
      fingerprint,
      address,
    });
  };
  db.now = "2026-12-31T19:00:00Z";
  expect(await canPrepare()).toBe(true);
  const secondAddress = "reply@example.test";
  const invite = `/review-links/${another}`;
  const before = await post({ ...input, address: secondAddress }, invite);
  const replyChoice = sent.at(-1)?.match(/\/opt-out\/(v2\.\S+)/)?.[1] ?? "";
  const reply = (sender: string, text: string) =>
    sampleStopReply(store, env, replyChoice, sender, text);
  expect(await reply(secondAddress, "Thanks")).toBe(false);
  await expect(reply(address, "STOP")).rejects.toThrow();
  expect(await reply(secondAddress, " Stop ")).toBe(true);
  const checkCode = {
    step: "verify",
    attempt: before.match(/name="attempt" value="([^"]+)"/)?.[1] ?? "",
    code: sent.at(-1)?.match(/\d{6}/)?.[0] ?? "",
  };
  expect(await post(checkCode, invite)).not.toContain("Email verified");
  const fresh = await owner.issueReviewLink(location.id, crypto.randomUUID());
  expect(fresh).toBeTruthy();
  await post({ ...input, address: secondAddress }, `/review-links/${fresh}`);
  expect(sent).toHaveLength(2);
  expect(await canPrepare()).toBe(true);
  db.now = "2027-01-31T18:00:00Z";
  const oneClick = {
    method: "POST",
    body: new URLSearchParams({ "List-Unsubscribe": "One-Click" }),
  };
  expect((await simulated.request(route, oneClick, env)).status).toBe(200);
  expect(await canPrepare()).toBe(false);
});

const worker = () => memoryStore(db, null);

/**
 * Alice's organization, with Bob a member, Dave an admin and Erin the operator, its review
 * requests given to it by hand, and a location with a time zone and listings on Google and BBB.
 */
async function withLocation({
  allowed = true,
  details = {} as Record<string, unknown>,
  listings = { "google.com": GOOGLE, "bbb.org": BBB } as Record<string, string>,
} = {}) {
  const organization = OrganizationSchema.parse(
    await (await call(alice, "POST", "/organizations", { name: "Raleigh Pizza Group" })).json(),
  );
  db.memberships.push({ organization_id: organization.id, user_id: bob, role: "member" });
  db.memberships.push({ organization_id: organization.id, user_id: dave, role: "admin" });
  db.operators.add(erin);
  db.emails.set(alice, "alice@example.com");
  db.emails.set(dave, `${dave}@example.com`);
  const kept = db.organizations.find((candidate) => candidate.id === organization.id);
  if (kept) {
    Object.assign(kept, {
      max_locations: 5,
      allowances: allowed ? { ...kept.allowances, review_requests: 100 } : {},
    });
  }
  const location = LocationSchema.parse(
    await (
      await call(alice, "POST", `/organizations/${organization.id}/locations`, {
        name: "Joe's Pizza",
        city: "Raleigh",
        region: "NC",
        primary_category: "Pizza restaurant",
        time_zone: "America/New_York",
        ...details,
      })
    ).json(),
  );
  for (const [site, url] of Object.entries(listings)) {
    const set = await call(alice, "PUT", `/locations/${location.id}/listings/${site}`, { url });
    expect(set.status, site).toBe(200);
  }
  return { organization, location };
}

/** A finished scan of the location with an answer for each list of hosts, citing a page on each. */
async function scanThatCited(locationId: string, answers: string[][], mentioned = false) {
  const queries: TrackedQuery[] = [];
  for (const [index] of answers.entries()) {
    queries.push(
      TrackedQuerySchema.parse(
        await (
          await call(alice, "POST", `/locations/${locationId}/queries`, {
            kind: "ai_prompt",
            text: `best pizza in Raleigh number ${index + 1} ${mentioned ? "today" : "near me"}`,
          })
        ).json(),
      ),
    );
  }
  const scan = await worker().createScan(locationId, "scheduled", null);
  await worker().markScanRunning(scan.id, true);
  await worker().completeScan(scan.id, {
    score: 0,
    results: answers.map((hosts, index) => ({
      tracked_query_id: queries[index]?.id ?? "",
      surface: "chatgpt" as const,
      mentioned,
      position: null,
      competitors: [],
      cited_urls: hosts.map((host) => `https://${host}/somewhere`),
      answer_excerpt: null,
      phones: [],
    })),
    recommendations: [],
  });
}

const standing = async (user: string, locationId: string) =>
  LocationReviewRequestsSchema.parse(
    await (await call(user, "GET", `/locations/${locationId}/review-requests`)).json(),
  );
const turnOn = (user: string | null, locationId: string, body: Record<string, unknown> = {}) =>
  call(user, "POST", `/locations/${locationId}/review-requests`, {
    site: "google.com",
    reply_to: "alice@example.com",
    confirmed: true,
    ...body,
  });

beforeEach(() => {
  db = createMemoryDb();
  env = {
    PROVIDER_MODE: "mock",
    SCAN_QUEUE: { send: async () => {}, sendBatch: async () => {} },
  } as unknown as Env;
});

it("counts a mention sampled exactly when review requests start in the since period", async () => {
  const { location } = await withLocation();
  await scanThatCited(location.id, [["google.com"]], true);
  const [result] = (await worker().listRecentResults(location.id, 1, true)).flat();
  if (!result) throw new Error("Missing sample result");
  db.now = result.sampled_at;
  const settings = ReviewRequestSettingsSchema.parse(
    await (await turnOn(alice, location.id)).json(),
  );
  expect(settings.turned_on_at).toBe(result.sampled_at);

  const report = await call(alice, "GET", `/locations/${location.id}/found-answers`);
  expect(await report.json()).toMatchObject({
    mentions: { before: { named: 0, checks: 0 }, since: { named: 1, checks: 1 } },
  });
});

it("separates mentions before and since requests started from customer answers", async () => {
  const { location } = await withLocation();
  await scanThatCited(location.id, [["google.com"]]);
  expect((await turnOn(alice, location.id)).status).toBe(201);
  await scanThatCited(location.id, [["google.com"]], true);
  const report = await call(alice, "GET", `/locations/${location.id}/found-answers`);
  expect(await report.json()).toMatchObject({
    mentions: { before: { named: 0, checks: 1 }, since: { named: 1, checks: 1 } },
  });
});

it("lets only the operator verify a business without enabling live requests", async () => {
  const { location } = await withLocation();
  const path = `/locations/${location.id}/business-review`;
  const read = async (user: string) =>
    (await call(user, "GET", path)).json() as Promise<{ status: string; revision: string }>;
  expect((await call(carol, "GET", path)).status).toBe(404);
  expect(await read(bob)).toEqual({ status: "needs_review" });
  const submit = (user: string, body: object) => call(user, "PUT", `/operator${path}`, body);
  const proof = {
    revision: (await read(erin)).revision,
    outcome: "verify",
    business_ref: "NC-12345",
    legal_name: "Example LLC",
    postal_address: "1 Example Road",
    business_email: "office@example.com",
    reply_email: "reply@example.com",
    control: "listing",
    identity_confirmed: true,
    authority_confirmed: true,
    address_authorized: true,
    mailboxes_confirmed: true,
  };
  for (const user of [alice, bob, carol, dave])
    expect((await submit(user, proof)).status).toBe(404);
  expect((await submit(erin, { ...proof, address_authorized: false })).status).toBe(422);
  expect((await submit(erin, proof)).status).toBe(200);
  expect(await read(alice)).toEqual({ status: "verified" });
  expect((await submit(erin, proof)).status).toBe(409);
  env.PROVIDER_MODE = "live";
  expect(
    await (await call(alice, "GET", `/locations/${location.id}/review-requests`)).json(),
  ).toMatchObject({ barred: "disabled" });
  expect((await call(alice, "POST", `/locations/${location.id}/review-requests`, {})).status).toBe(
    422,
  );
  expect(db.reviewRequests).toHaveLength(0);
});

it("resumes owner setup without enabling delivery or exposing verification evidence", async () => {
  db.now = "2028-02-29T12:00:00.000Z";
  const { location } = await withLocation();
  const path = `/locations/${location.id}/merchant-setup`;
  const review = `/locations/${location.id}/business-review`;
  const { revision } = (await (await call(erin, "GET", review)).json()) as { revision: string };
  const contacts = {
    reply_email: "reply@example.com",
    postal_address: "1 Example Road, Raleigh NC 27601",
  };
  expect(
    (
      await call(erin, "PUT", `/operator${review}`, {
        ...contacts,
        revision,
        outcome: "verify",
        business_ref: "NC-54321",
        legal_name: "Example LLC",
        business_email: "office@example.com",
        control: "listing",
        identity_confirmed: true,
        authority_confirmed: true,
        // Match the operator UI so the legacy authority check cannot mask a missing owner check.
        all_owners_confirmed: true,
        address_authorized: true,
        mailboxes_confirmed: true,
      })
    ).status,
  ).toBe(200);
  env.PROVIDER_MODE = "live";
  const read = async (user: string) => (await call(user, "GET", path)).json();
  const start = (await read(alice)) as { review_id: string; version: string };
  expect(start).toMatchObject({ step: "contacts", reply_email: null, postal_address: null });
  const save = (change: object, user = alice) =>
    call(user, "PUT", path, { review_id: start.review_id, version: start.version, ...change });
  for (const user of [bob, carol, dave, erin]) {
    expect(await read(user)).toBeNull();
    expect((await save({ step: "contacts", ...contacts }, user)).status).toBe(409);
  }
  expect((await save({ step: "contacts", ...contacts, reply_email: "invalid" })).status).toBe(422);
  expect(
    (await save({ step: "contacts", ...contacts, postal_address: "Wrong street" })).status,
  ).toBe(409);
  expect((await save({ step: "contacts", ...contacts })).status).toBe(200);
  expect(await read(alice)).toMatchObject({ step: "destination", destination: GOOGLE });
  expect((await save({ step: "destination", url: GOOGLE })).status).toBe(200);
  expect((await save({ step: "agreement", accepted: true }, dave)).status).toBe(409);
  expect((await save({ step: "agreement", accepted: true })).status).toBe(200);
  // An approval of wording that has since changed is refused, so the owner reads the new one.
  expect((await save({ step: "preview", approved: true, wording: "2026-12-21" })).status).toBe(422);
  expect(await read(alice)).toMatchObject({ step: "preview" });
  expect((await save({ step: "preview", approved: true, wording: "2026-12-26" })).status).toBe(200);
  expect((await save({ step: "test", code: "482615" })).status).toBe(200);
  expect(await read(alice)).toMatchObject({ step: "pending", tested_at: expect.any(String) });
  const renewal = async (user: string) =>
    (await call(user, "GET", `/locations/${location.id}/merchant-renewal`)).json();
  expect(await renewal(bob)).toBeNull();
  expect((await call(carol, "GET", `/locations/${location.id}/merchant-renewal`)).status).toBe(404);
  expect(await renewal(alice)).toMatchObject({
    state: "current",
    notice: false,
    due_at: "2029-02-28T12:00:00.000Z",
  });
  db.now = "2029-01-29T12:00:00.000Z";
  expect(await renewal(alice)).toMatchObject({ state: "current", notice: true });
  db.now = "2029-02-28T12:00:00.000Z";
  expect(await renewal(alice)).toMatchObject({ state: "expired", notice: true });
  expect(await read(alice)).toMatchObject({ step: "renew" });
  expect((await save({ step: "agreement", accepted: true })).status).toBe(409);
  expect((await turnOn(alice, location.id)).status).toBe(422);
  expect(db.reviewRequests).toHaveLength(0);
});

describe("turning review requests on", () => {
  it("keeps live receipt routing disabled even with an allowance and existing settings", async () => {
    const { location } = await withLocation();
    env.PROVIDER_MODE = "live";
    expect((await turnOn(alice, location.id)).status).toBe(422);
    env.PROVIDER_MODE = "mock";
    expect((await turnOn(alice, location.id)).status).toBe(201);
    env.PROVIDER_MODE = "live";
    expect(await standing(alice, location.id)).toMatchObject({
      barred: "disabled",
      settings: null,
      sites: expect.arrayContaining([expect.objectContaining({ link: GOOGLE })]),
    });
    const path = `/locations/${location.id}/review-requests/address`;
    expect((await call(alice, "POST", path)).status).toBe(422);
  });

  it("offers the sites the location has a listing with a review form on, the one cited most first", async () => {
    const { location } = await withLocation();
    await scanThatCited(location.id, [["www.bbb.org", "maps.google.com"], ["www.bbb.org"]]);
    expect(await standing(bob, location.id)).toEqual({
      barred: null,
      can_manage: false,
      settings: null,
      sites: [
        {
          site: "bbb.org",
          name: "BBB",
          link: `${BBB}/leave-a-review`,
          cited: 2,
        },
        { site: "google.com", name: "Google", link: GOOGLE, cited: 1 },
      ],
      reply_to: `${bob}@example.com`,
    });
  });

  it("is for an owner or admin, with the site chosen, and gives the location a receipt address", async () => {
    const { location } = await withLocation();
    for (const user of [bob, erin]) {
      const refused = await turnOn(user, location.id);
      expect(refused.status, user).toBe(403);
      expect((await errorOf(refused)).code).toBe("owners_and_admins_only");
    }
    expect((await turnOn(carol, location.id)).status).toBe(404);
    expect((await turnOn(null, location.id)).status).toBe(401);
    expect((await standing(alice, location.id)).settings).toBeNull();

    const made = await turnOn(dave, location.id, { reply_to: " Owner@Joes.example " });
    expect(made.status).toBe(201);
    const settings = ReviewRequestSettingsSchema.parse(await made.json());
    expect(settings).toMatchObject({
      location_id: location.id,
      site: "google.com",
      reply_to: "owner@joes.example",
      turned_on_by_email: `${dave}@example.com`,
      status: "working",
    });
    expect(settings.receipt_address).toMatch(/^receipts\+[0-9a-f]{32}@nearcited\.com$/);
    // Any member reads them, and the operator too.
    for (const user of [bob, erin]) {
      expect((await standing(user, location.id)).settings, user).toEqual(settings);
    }
    expect((await call(carol, "GET", `/locations/${location.id}/review-requests`)).status).toBe(
      404,
    );
    // Once for a location.
    expect((await turnOn(alice, location.id)).status).toBe(409);
  });

  it("takes another site that qualifies, and no site that does not", async () => {
    const { location } = await withLocation();
    await scanThatCited(location.id, [["maps.google.com"]]);
    const other = await turnOn(alice, location.id, { site: "trustpilot.com" });
    expect(other.status).toBe(422);
    expect((await errorOf(other)).code).toBe("not_a_site");
    const made = await turnOn(alice, location.id, { site: "bbb.org" });
    expect(made.status).toBe(201);
    expect(ReviewRequestSettingsSchema.parse(await made.json()).site).toBe("bbb.org");
  });

  it("is refused without a time zone, for a confidential category, without a site, and without the confirmation", async () => {
    const cases = [
      [{ details: { time_zone: "" } }, "no_time_zone"],
      [{ details: { primary_category: "Family dentist" } }, "confidential"],
      // A review site with no form known, which is all this location has a listing on.
      [{ listings: { "houzz.com": "https://www.houzz.com/professionals/joes" } }, "no_site"],
      [{ allowed: false }, "connection_unavailable"],
    ] as const;
    for (const [setUp, code] of cases) {
      db = createMemoryDb();
      const { location } = await withLocation(setUp);
      expect((await standing(alice, location.id)).barred, code).toBe(
        code === "connection_unavailable" ? "not_included" : code,
      );
      const refused = await turnOn(alice, location.id);
      expect(refused.status, code).toBe(422);
      expect((await errorOf(refused)).code).toBe(code);
    }

    db = createMemoryDb();
    const { location } = await withLocation();
    for (const confirmed of [false, undefined]) {
      const refused = await turnOn(alice, location.id, { confirmed });
      expect(refused.status).toBe(422);
      expect((await errorOf(refused)).message).toMatch(/customer list is not confidential/);
    }
    expect((await turnOn(alice, location.id, { reply_to: "nobody" })).status).toBe(422);
    expect((await standing(alice, location.id)).settings).toBeNull();
  });
});

describe("a receipt address", () => {
  it("is replaced by an owner or admin, and the old one no longer belongs to the location", async () => {
    const { location } = await withLocation();
    const path = `/locations/${location.id}/review-requests/address`;
    expect((await call(alice, "POST", path)).status).toBe(404);
    await turnOn(alice, location.id);
    const before = (await standing(alice, location.id)).settings?.receipt_address;

    for (const user of [bob, erin]) expect((await call(user, "POST", path)).status, user).toBe(403);
    expect((await call(carol, "POST", path)).status).toBe(404);
    expect((await standing(alice, location.id)).settings?.receipt_address).toBe(before);

    const replaced = await call(dave, "POST", path);
    expect(replaced.status).toBe(200);
    const after = ReviewRequestSettingsSchema.parse(await replaced.json()).receipt_address;
    expect(after).not.toBe(before);
    expect((await standing(bob, location.id)).settings?.receipt_address).toBe(after);
    const names = db.reviewRequests.map((kept) => kept.receipt_address);
    expect(names.some((name) => before?.startsWith(name))).toBe(false);
  });
});

describe("turning review requests off", () => {
  it("removes them as a connection, after which they can be turned on again with a new address", async () => {
    const { location } = await withLocation();
    const settings = ReviewRequestSettingsSchema.parse(
      await (await turnOn(alice, location.id)).json(),
    );
    // A plain member does not turn them off.
    expect((await call(bob, "DELETE", `/connections/${settings.connection_id}`)).status).toBe(404);
    const asked = await call(dave, "DELETE", `/connections/${settings.connection_id}`);
    expect(ConnectionSchema.parse(await asked.json()).status).toBe("removing");
    // While they are being turned off, the address is not replaced.
    expect(
      (await call(alice, "POST", `/locations/${location.id}/review-requests/address`)).status,
    ).toBe(404);

    expect(await removeConnection(settings.connection_id, { store: worker(), key: null })).toBe(
      "removed",
    );
    expect((await standing(alice, location.id)).settings).toBeNull();
    const again = ReviewRequestSettingsSchema.parse(
      await (await turnOn(alice, location.id)).json(),
    );
    expect(again.receipt_address).not.toBe(settings.receipt_address);
  });

  it("are not matched to another location by hand", async () => {
    const { organization, location } = await withLocation();
    const settings = ReviewRequestSettingsSchema.parse(
      await (await turnOn(alice, location.id)).json(),
    );
    const other = LocationSchema.parse(
      await (
        await call(alice, "POST", `/organizations/${organization.id}/locations`, {
          name: "Joe's Pizza Downtown",
          city: "Raleigh",
        })
      ).json(),
    );
    const moved = await call(
      alice,
      "PUT",
      `/connections/${settings.connection_id}/locations/${other.id}`,
      { external_id: other.id },
    );
    expect(moved.status).toBe(422);
    expect((await errorOf(moved)).code).toBe("not_matched_by_hand");
  });
});

describe("the privacy center", () => {
  const JANE = "jane@example.test";
  const SAM = "sam@example.test";
  const SITE = "https://www.joes-pizza.example/menu";
  const PATH = "/api/privacy-center";
  let inbox: { to: string; text: string }[];
  let simulated: ReturnType<typeof createApp>;
  let keys: NonNullable<Awaited<ReturnType<typeof askingKeys>>>;
  let shop: Awaited<ReturnType<typeof sampleMerchant>>;

  beforeEach(async () => {
    db.now = "2026-12-22T18:00:00.000Z";
    env.CONNECTIONS_KEY = btoa("p".repeat(32));
    env.REVIEW_STOP_KEY = "s".repeat(64);
    const made = await askingKeys(env.CONNECTIONS_KEY);
    if (!made) throw new Error("Missing signing key");
    keys = made;
    inbox = [];
    shop = await sampleMerchant(SITE);
    simulated = createApp({
      authenticate: async () => null,
      publicStore: () => memoryStore(db, "nobody"),
      // No route may take the worker's store. The exercise hands its center one directly.
      workerStore: () => {
        throw new Error("The worker's store was used on a request");
      },
      privacy: new PrivacyCenter(
        () => Date.parse(db.now ?? ""),
        (to, text) => inbox.push({ to, text }),
        memoryStore(db, null),
        keys,
      ),
    });
  });

  const post = async (fields: Record<string, string>, network = "192.0.2.7") => {
    const response = await simulated.request(
      PATH,
      {
        method: "POST",
        headers: { "CF-Connecting-IP": network },
        body: new URLSearchParams(fields),
      },
      env,
    );
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const html = await response.text();
    // No page repeats an address, the internal keys or the wrong mailbox's.
    expect(html).not.toMatch(/\w@example\.test|[a-f0-9]{64}/);
    return html;
  };
  const hidden = (html: string, name: string) =>
    html.match(new RegExp(`name="${name}" value="([^"]+)"`))?.[1] ?? "";
  const code = () => inbox.at(-1)?.text.match(/\d{6}/)?.[0] ?? "";
  const ask = (address: string, place: Record<string, string> = { website: SITE }, ip?: string) =>
    post({ step: "request", address, ...place }, ip);
  const enter = async (address: string, place?: Record<string, string>, ip?: string) => {
    const prompt = await ask(address, place, ip);
    const html = await post({ step: "verify", attempt: hidden(prompt, "attempt"), code: code() });
    return { html, session: hidden(html, "session") };
  };
  /** A verified invitation waiting for tomorrow, and the signed link its email carried. */
  const waiting = async (address: string) => {
    const token = await shop.owner.issueReviewLink(shop.location.id, crypto.randomUUID());
    if (!token) throw new Error("Missing invitation");
    const receipt = crypto.randomUUID();
    const store = worker();
    const fingerprint = await keys.fingerprint(address);
    expect(
      await store.sampleReviewPlace(token, { step: "prepare", receipt, fingerprint, address }),
    ).toBe(true);
    expect(
      await store.sampleReviewPlace(token, {
        step: "reserve",
        receipt,
        address_key: "e".repeat(64),
        requested_at: db.now ?? "",
        consent_version: "2026-12-18",
      }),
    ).toBe(true);
    return { receipt, link: await keys.choiceToken(receipt) };
  };

  it("discloses nothing before a code from the mailbox, and then only its own requests", async () => {
    const { link } = await waiting(JANE);
    const known = await ask(JANE);
    const unknown = await ask("nobody@example.test", { website: "https://nowhere.example" });
    const shape = (html: string) => html.replaceAll(/[0-9a-f-]{36}/g, "id");
    expect(shape(known)).toBe(shape(unknown).replace("https://nowhere.example", SITE));
    expect(known).not.toMatch(/Joe|Waiting/);
    expect(inbox.map(({ to }) => to)).toEqual([JANE, "nobody@example.test"]);
    // The email goes to an address anyone can type, so it names no business.
    expect(inbox[0]?.text).not.toMatch(/Joe|pizza/i);

    const { html } = await enter(JANE);
    expect(html).toContain("Joe&#39;s Pizza");
    expect(html).toContain("Waiting to be sent");

    // Someone else holding Jane's link proves their own mailbox and sees nothing of hers.
    const other = await enter(SAM, { link }, "192.0.2.8");
    expect(other.html).toContain("Joe&#39;s Pizza");
    expect(other.html).toContain("No review requests");
    expect(other.html).not.toContain("Waiting to be sent");
    const nowhere = await enter(SAM, { website: "https://nowhere.example" }, "192.0.2.9");
    expect(nowhere.html).toContain("couldn’t identify that business");
    expect(nowhere.session).toBe("");
  });

  it("refuses a wrong, reused or late code and an ended session", async () => {
    const attempt = hidden(await ask(JANE), "attempt");
    const wrong = code() === "000000" ? "111111" : "000000";
    const verify = (value: string) => post({ step: "verify", attempt, code: value });
    for (let i = 0; i < 5; i++) expect(hidden(await verify(wrong), "session")).toBe("");
    expect(hidden(await verify(code()), "session")).toBe("");

    db.now = "2026-12-22T18:01:00.000Z";
    const second = hidden(await ask(JANE), "attempt");
    const accepted = await post({ step: "verify", attempt: second, code: code() });
    const session = hidden(accepted, "session");
    expect(session).not.toBe("");
    const again = await post({ step: "verify", attempt: second, code: code() });
    expect(hidden(again, "session")).toBe("");
    expect(await post({ step: "stop", session: crypto.randomUUID() })).toContain("has ended");
    db.now = "2026-12-22T18:11:00.000Z";
    expect(await post({ step: "stop", session })).toContain("has ended");
    expect(db.businessReviewStops.size).toBe(0);

    const late = hidden(await ask(JANE), "attempt");
    db.now = "2026-12-22T18:21:00.000Z";
    expect(hidden(await post({ step: "verify", attempt: late, code: code() }), "session")).toBe("");
  });

  it("keeps the business a link named through a mistyped code or address", async () => {
    const { link } = await waiting(JANE);
    const attempt = hidden(await ask(JANE, { link }), "attempt");
    const wrong = code() === "000000" ? "111111" : "000000";
    expect(hidden(await post({ step: "verify", attempt, code: wrong }), "link")).toBe(link);
    expect(hidden(await ask("not an address", { link }), "link")).toBe(link);
    // A forged link is not put back into the page.
    expect(hidden(await ask("not an address", { link: "v2.forged" }), "link")).toBe("");
  });

  it("limits codes by mailbox and network without saying so", async () => {
    for (let i = 0; i < 4; i++)
      expect(await ask(JANE, undefined, "192.0.2." + i)).toContain("Enter your code");
    expect(inbox).toHaveLength(3);
    for (let i = 0; i < 4; i++) await ask(i + "@example.test", undefined, "198.51.100.1");
    expect(inbox).toHaveLength(7);
    const challenged = await ask("5@example.test", undefined, "198.51.100.1");
    expect(challenged).toContain("Enter the larger number");
    expect(challenged).toContain(`value="${SITE}"`);
    expect(inbox).toHaveLength(7);
  });

  it("sends twelve codes at most for one business, whoever asks from wherever", async () => {
    for (let i = 0; i < 13; i++)
      expect(await ask(`p${i}@example.test`, undefined, `203.0.113.${i}`)).toContain(
        "Enter your code",
      );
    expect(inbox.map(({ to }) => to)).toEqual(
      Array.from({ length: 12 }, (_, i) => `p${i}@example.test`),
    );
  });

  it("sends no code to an address outside the sample domain", async () => {
    for (const address of ["jane@example.com", "jane@example.test.example.com"])
      expect(await ask(address)).toContain("Check what you entered");
    expect(inbox).toEqual([]);
  });

  it("sends a network eight codes at most, however many puzzles it answers", async () => {
    const network = "198.51.100.2";
    for (let i = 0; i < 10; i++) {
      const place = { website: `https://shop${i}.example` };
      const html = await ask(`n${i}@example.test`, place, network);
      const puzzle = html.match(/Enter the larger number: (\d+) or (\d+)\./);
      if (puzzle)
        await ask(
          `n${i}@example.test`,
          { ...place, challenge: String(Math.max(Number(puzzle[1]), Number(puzzle[2]))) },
          network,
        );
    }
    expect(inbox.map(({ to }) => to)).toEqual(
      Array.from({ length: 8 }, (_, i) => `n${i}@example.test`),
    );
    // A request with no network source is refused rather than left unlimited.
    const response = await simulated.request(
      PATH,
      {
        method: "POST",
        body: new URLSearchParams({ step: "request", address: JANE, website: SITE }),
      },
      env,
    );
    expect(await response.text()).not.toContain("Enter your code");
    expect(inbox).toHaveLength(8);
  });

  it("stops, then lifts the stop only on the separate confirmed form, and sends nothing", async () => {
    const { link } = await waiting(JANE);
    const { session } = await enter(JANE);
    const stopped = await post({ step: "stop", session });
    expect(stopped).toContain("won’t email you review requests");
    expect(stopped).toContain("Cancelled");
    const resubscribe = { step: "resubscribe", session, version: "2026-12-22" };
    expect(stopped).toContain("at every location");
    expect(await post(resubscribe)).not.toContain("is lifted");
    expect(db.businessReviewStops.size).toBe(1);

    const actions = structuredClone(db.actions);
    const lifted = await post({ ...resubscribe, confirm: "yes" });
    expect(lifted).toContain("is lifted");
    // Another stop, or a request within the year, may still hold. Say so without saying which.
    expect(lifted).toContain("Other limits may still apply");
    expect(lifted).toContain("Cancelled");
    expect(lifted).not.toContain("Waiting to be sent");
    expect(db.businessReviewStops.size).toBe(0);
    expect(db.actions).toEqual(actions);
    expect(inbox).toHaveLength(1);
    expect(db.privacyRequests).toMatchObject([{ kind: "resubscribe" }]);

    // The link in the email needs no code, before or after.
    expect((await simulated.request(`/api/opt-out/${link}`, { method: "POST" }, env)).status).toBe(
      200,
    );
    expect(db.businessReviewStops.size).toBe(1);
  });

  it("does not claim to have resubscribed anyone while a wider opt-out holds", async () => {
    const organization = db.organizations[0];
    if (!organization) throw new Error("Missing organization");
    const fingerprint = await keys.fingerprint(JANE);
    await worker().optOutAddress(organization.id, fingerprint);
    await memoryStore(db, alice).createLocation(organization.id, {
      ...shop.location,
      name: "Another",
      website: null,
    });
    const { session } = await enter(JANE);
    const html = await post({
      step: "resubscribe",
      session,
      version: "2026-12-22",
      confirm: "yes",
    });
    expect(html).not.toContain("is lifted");
    expect(html).toContain("covers more than this business");
    expect(db.optedOutAddresses).toHaveLength(1);
  });

  it("cancels one request, and files what the customer asks for with a reference", async () => {
    const first = await waiting(JANE);
    await waiting(JANE);
    const sams = await waiting(SAM);
    const { session } = await enter(JANE);
    await post({ step: "cancel", session, receipt: sams.receipt });
    const html = await post({ step: "cancel", session, receipt: first.receipt });
    expect(html).toContain("Cancelled");
    expect(html).toContain("Waiting to be sent");
    expect(
      [...db.reviewChoices].filter(([, choice]) => choice.cancelled).map(([id]) => id),
    ).toEqual([first.receipt]);

    const asked: Record<string, string>[] = [
      { step: "access" },
      { step: "deletion" },
      { step: "correction", subject: "declarations" },
    ];
    for (const fields of asked) await post({ session, ...fields });
    const filed = await post({ step: "access", session });
    expect(db.privacyRequests.map(({ kind }) => kind)).toEqual([
      "access",
      "deletion",
      "correction",
    ]);
    for (const { id } of db.privacyRequests) expect(filed).toContain(id);
    expect(db.businessReviewStops.size).toBe(0);
    // An unknown correction, an extra field or a repeated one changes nothing.
    for (const body of [
      "step=correction&subject=other&session=" + session,
      "step=deletion&note=hello&session=" + session,
      `step=stop&session=${session}&session=${session}`,
    ])
      await simulated.request(
        PATH,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body,
        },
        env,
      );
    expect(db.privacyRequests).toHaveLength(3);
    expect(db.businessReviewStops.size).toBe(0);
  });

  it("never says a choice was kept when it could not be saved", async () => {
    const store = memoryStore(db, null);
    let down = false;
    const center = new PrivacyCenter(
      () => Date.parse(db.now ?? ""),
      (to, text) => inbox.push({ to, text }),
      {
        privacyCenter: async (...args) => {
          if (down) throw new Error("Unavailable for " + args[0]);
          return store.privacyCenter(...args);
        },
      },
      keys,
    );
    simulated = createApp({ authenticate: async () => null, privacy: center });
    const { session } = await enter(JANE);
    down = true;
    const failed = await simulated.request(
      PATH,
      { method: "POST", body: new URLSearchParams({ step: "stop", session }) },
      env,
    );
    expect(failed.status).toBe(503);
    const html = await failed.text();
    expect(html).toContain("couldn’t save that");
    expect(html).not.toMatch(/[a-f0-9]{64}/);

    down = false;
    const prompt = await ask(SAM);
    down = true;
    const verified = await post({
      step: "verify",
      attempt: hidden(prompt, "attempt"),
      code: code(),
    });
    expect(verified).toContain("couldn’t open your choices");
  });

  it("works in full while the whole service is suspended", async () => {
    const { receipt } = await waiting(JANE);
    const suspended = await call(erin, "POST", "/operator/review-suspensions", {
      step: "suspend",
      scope: "service",
      reason: "incident",
    });
    expect(suspended.status).toBe(200);
    const { html, session } = await enter(JANE);
    expect(html).toContain("Joe&#39;s Pizza");
    expect(html).not.toContain("Waiting to be sent");
    await post({ session, step: "deletion" });
    expect(db.privacyRequests).toMatchObject([{ kind: "deletion" }]);
    await post({ session, step: "stop" });
    // The link in an email they already have still works too.
    const link = await keys.choiceToken(receipt);
    expect((await call(null, "POST", `/opt-out/${link}`)).status).toBe(200);
    const id = db.privacyRequests[0]?.id;
    const acknowledged = await call(erin, "POST", `/operator/privacy-requests/${id}`, {
      step: "acknowledge",
      jurisdiction: "US-NC",
      legal_due_on: null,
    });
    expect(acknowledged.status).toBe(200);
    expect((await enter(JANE, { website: SITE }, "192.0.2.9")).html).toContain("Joe&#39;s Pizza");
  });

  describe("answering what was filed", () => {
    /** The operator's step on one request, which must go through. */
    const work = async (id: string, change: Record<string, unknown>) => {
      const response = await call(erin, "POST", `/operator/privacy-requests/${id}`, change);
      const text = await response.text();
      expect(response.status, text).toBe(200);
      // Nothing the operator is sent says whose request it is.
      expect(text).not.toMatch(/@|•|[a-f0-9]{64}/);
      return JSON.parse(text) as { case: Record<string, unknown>; held: unknown };
    };
    const refused = async (id: string, change: Record<string, unknown>) => {
      const response = await call(erin, "POST", `/operator/privacy-requests/${id}`, change);
      expect(response.status).toBe(409);
      return errorOf(response);
    };
    const acknowledge = { step: "acknowledge", jurisdiction: "US-NC", legal_due_on: null };
    const done = { step: "close", outcome: "done", reason: null };
    const fileAs = async (address: string, fields: Record<string, string>) => {
      const { session } = await enter(address);
      const html = await post({ session, ...fields });
      return { html, session, id: db.privacyRequests.at(-1)?.id ?? "" };
    };

    it("tells the customer each step, what was deleted, what stays and how to appeal", async () => {
      await waiting(JANE);
      const { id, html } = await fileAs(JANE, { step: "deletion" });
      expect(html).toContain("We’ll acknowledge it here by December 24, 2026.");
      await work(id, acknowledge);
      expect((await enter(JANE)).html).toContain("We aim to finish by December 29, 2026.");
      expect(await work(id, { step: "look" })).toMatchObject({
        held: { unsent: 1, addresses: 1, consents: 1 },
      });
      await work(id, { step: "carry_out" });
      expect(db.reviewAddresses.size).toBe(0);
      await work(id, done);

      const answered = await enter(JANE);
      expect(answered.html).toContain("Done on December 22, 2026.");
      expect(answered.html).toContain("The record of your consent");
      expect(answered.html).toContain("backups");
      expect(answered.html).toContain("You can appeal until February 20, 2027.");
      const appealed = await post({ step: "appeal", session: answered.session, request: id });
      expect(appealed).toContain("Your appeal is recorded.");
      expect(appealed).toContain("Appealed on December 22, 2026.");
      expect(appealed).not.toContain("Done on");
      // One appeal each: a second, once that is answered, records nothing.
      for (const change of [acknowledge, { step: "look" }, { step: "carry_out" }, done])
        await work(id, change);
      const second = await post({ step: "appeal", session: answered.session, request: id });
      expect(second).toContain("Nothing was changed.");
      expect(second).not.toContain("Your appeal is recorded.");
      expect(db.privacyRequests).toHaveLength(1);
    });

    it("shows the access answer to the mailbox it is about, and to nobody else", async () => {
      await waiting(JANE);
      const { id, session, html } = await fileAs(JANE, { step: "access" });
      expect(html).not.toContain("at least 18");
      for (const change of [acknowledge, { step: "look" }, done]) await work(id, change);
      const answered = (await enter(JANE)).html;
      expect(answered).toContain("You said you were at least 18 and lived in North Carolina.");
      expect(answered).toContain("Wording of December 18, 2026.");
      // The answer names everything held, not the consent alone.
      expect(answered).toContain("The links in your recent review emails");
      // The address itself is still held, waiting for the send, and the answer says so.
      expect(answered).toContain("Your email address, until the review request");
      expect(answered).not.toContain("Here, we know you only by a code");
      expect(answered).toContain("Joe&#39;s Pizza. You asked for a review email on");
      expect(answered).toContain("You can read these records here until February 20, 2027.");
      expect(answered).toContain("Some records can’t be part of this answer.");
      expect(answered).not.toContain("Sent on");
      const sams = await enter(SAM);
      expect(sams.html).not.toContain("at least 18");
      expect(await post({ step: "appeal", session: sams.session, request: id })).toContain(
        "Nothing was changed.",
      );
      expect(await post({ step: "stop", session })).toContain("Done on");
    });

    /** The page as it stands, read in an open session without changing anything. */
    const read = (session: string) =>
      post({ step: "cancel", session, receipt: crypto.randomUUID() });
    const consentOf = ({ receipt }: { receipt: string }) => {
      const record = db.reviewConsents.get(db.reviewChoices.get(receipt)?.token ?? "")?.record;
      if (!record) throw new Error("Missing consent");
      return record;
    };

    it("says only where the request stands, and offers an appeal only once it is answered", async () => {
      // Eight in the evening in Raleigh, already the next day in UTC.
      db.now = "2026-12-23T01:00:00.000Z";
      const { id, session, html } = await fileAs(JANE, { step: "deletion" });
      expect(html).toContain("We’ll acknowledge it here by December 24, 2026.");
      expect(html).not.toContain("Acknowledged.");
      expect(html).not.toContain("Appeal this answer");
      const early = await post({ step: "appeal", session, request: id });
      expect(early).toContain("Nothing was changed.");
      await work(id, acknowledge);
      const acknowledged = await read(session);
      expect(acknowledged).toContain("Acknowledged. We aim to finish by December 29, 2026.");
      expect(acknowledged).not.toContain("We’ll acknowledge");
      expect(acknowledged).not.toContain("Appeal this answer");
      for (const change of [{ step: "look" }, { step: "carry_out" }, done]) await work(id, change);
      const answered = await read(session);
      expect(answered).toContain("Appeal this answer");
      // Nothing was held, so nothing is said to be kept.
      expect(answered).not.toContain("We deleted the rest and kept");
      expect(answered).toContain("Some records can’t be part of this answer.");
      db.now = "2027-02-22T18:00:00.000Z";
      expect((await enter(JANE)).html).not.toContain("Appeal this answer");
    });

    it("answers a correction by what the record bears out", async () => {
      const mine = await waiting(JANE);
      const correct = async (address: string, answers: Record<string, unknown>[]) => {
        const { id, session } = await fileAs(address, { step: "correction", subject: "choice" });
        for (const change of [acknowledge, { step: "look" }, ...answers]) await work(id, change);
        return read(session);
      };
      const close = (reason: string) => ({ step: "close", outcome: "declined", reason });
      const accurate = await correct(JANE, [close("accurate")]);
      expect(accurate).toContain("We checked the record and found it accurate");
      expect(accurate).not.toContain("Some records can’t be part of this answer.");
      expect(consentOf(mine)).not.toHaveProperty("corrections");
      const none = await correct(SAM, [close("nothing_held")]);
      expect(none).toContain("We found no consent record of yours to correct at this business.");
      expect(none).not.toContain("We found nothing about you");
      const marked = await correct(JANE, [{ step: "carry_out" }, done]);
      expect(marked).toContain("Your correction is on the record");
    });

    it("spells out each consent record in an access answer", async () => {
      const [sent, cancelled] = [await waiting(JANE), await waiting(JANE)];
      const token = db.reviewChoices.get(sent.receipt)?.token;
      const link = db.reviewLinks.find((l) => l.token === token);
      if (!link) throw new Error("Missing link");
      link.handoff = { business: "", fingerprint: "", at: "2026-12-20T15:00:00.000Z" };
      Object.assign(consentOf(sent), { outcome: "sample_delivered", corrections: ["visit"] });
      Object.assign(consentOf(cancelled), {
        outcome: "cancel",
        withdrawn_at: "2026-12-21T15:00:00.000Z",
      });
      db.reviewAddresses.clear();
      const { id, session } = await fileAs(JANE, { step: "access" });
      for (const change of [acknowledge, { step: "look" }, done]) await work(id, change);
      const html = await read(session);
      const lines = html.split("<li>").filter((line) => line.includes("You asked for a review"));
      expect(lines).toHaveLength(2);
      const line = (outcome: string) => lines.find((text) => text.includes(outcome)) ?? "";
      expect(line("Delivered.")).toContain("Sent on December 20, 2026.");
      expect(line("Delivered.")).toContain("You told us: I wasn’t the customer for that visit.");
      expect(line("Delivered.")).toContain("We keep this record until December 22, 2029.");
      expect(line("Delivered.")).toContain(`Visit reference ${consentOf(sent).transaction_id}.`);
      expect(line("Delivered.")).not.toContain("Withdrawn");
      expect(line("Cancelled.")).toContain("Withdrawn on December 21, 2026.");
      expect(line("Cancelled.")).not.toContain("Sent on");
      expect(html).toContain("Here, we know you only by a code made from your address.");
    });

    it("says so when an access answer holds no consent", async () => {
      await post({ step: "stop", session: (await enter(SAM)).session });
      const { id, session } = await fileAs(SAM, { step: "access" });
      for (const change of [acknowledge, { step: "look" }, done]) await work(id, change);
      const html = await read(session);
      expect(html).toContain("We hold no record of your consent.");
      expect(html).toContain("Your opt-out, so that we can honor it");
    });

    it("asks which request only where there is more than one to correct", async () => {
      await waiting(JANE);
      const token = await shop.owner.issueReviewLink(shop.location.id, crypto.randomUUID());
      const fingerprint = await keys.fingerprint(JANE);
      const receipt = crypto.randomUUID();
      const prepare = { step: "prepare", receipt, fingerprint, address: JANE } as const;
      expect(await worker().sampleReviewPlace(token ?? "", prepare)).toBe(true);
      const { html } = await enter(JANE);
      expect(html).toContain("Address not verified");
      expect(html).not.toContain("Which request?");
    });

    it("corrects the one request the customer picks", async () => {
      const [first, second] = [await waiting(JANE), await waiting(JANE)];
      const { html } = await enter(JANE);
      expect(html).toContain("Which request?");
      const correction = { step: "correction", subject: "visit", receipt: first.receipt };
      const { id, session } = await fileAs(JANE, correction);
      for (const change of [acknowledge, { step: "look" }, { step: "carry_out" }, done])
        await work(id, change);
      expect(consentOf(first)).toMatchObject({ corrections: ["visit"], outcome: "cancel" });
      expect(consentOf(second)).toMatchObject({ outcome: "sample_unsent" });
      expect(consentOf(second)).not.toHaveProperty("corrections");

      // Left on "all of them", the form sends an empty choice.
      expect(await post({ ...correction, session, receipt: "" })).toContain(
        "Your request is recorded.",
      );
      expect(db.privacyRequests).toHaveLength(2);
      const other = { ...correction, session, receipt: crypto.randomUUID() };
      expect(await post(other)).toContain("Nothing was recorded.");
      expect(db.privacyRequests).toHaveLength(2);
    });

    it("stops showing the records after sixty days, and says so", async () => {
      await waiting(JANE);
      const { id } = await fileAs(JANE, { step: "access" });
      for (const change of [acknowledge, { step: "look" }, done]) await work(id, change);
      db.now = "2027-02-21T18:00:00.000Z";
      const { html } = await enter(JANE);
      expect(html).toContain("We no longer show the records here.");
      expect(html).not.toContain("at least 18");
    });

    it("tells the customer when an answer is late", async () => {
      const { id } = await fileAs(SAM, { step: "access" });
      db.now = "2026-12-28T18:00:00.000Z";
      const overdue = "We’re late. We should have acknowledged this by December 24, 2026.";
      expect((await enter(SAM)).html).toContain(overdue);
      await work(id, acknowledge);
      db.now = "2027-01-06T18:00:00.000Z";
      const { html } = await enter(SAM);
      expect(html).toContain("We’re late. We aimed to finish by January 5, 2027.");
      expect(html).not.toContain("We aim to finish");
    });

    it("gives the reason when a request is turned down", async () => {
      const { id } = await fileAs(SAM, { step: "access" });
      for (const change of [
        acknowledge,
        { step: "look" },
        { step: "close", outcome: "declined", reason: "nothing_held" },
      ])
        await work(id, change);
      const { html } = await enter(SAM);
      expect(html).toContain("We found nothing about you at this business.");
      expect(html).toContain("Some records can’t be part of this answer.");
    });

    it("says why a step cannot be taken yet, and changes nothing", async () => {
      await waiting(JANE);
      const { id } = await fileAs(JANE, { step: "deletion" });
      expect(await refused(id, { step: "look" })).toMatchObject({ code: "not_acknowledged" });
      await work(id, acknowledge);
      await work(id, { step: "look" });
      expect(await refused(id, done)).toMatchObject({
        code: "not_carried_out",
        message: "Carry the request out before you close it.",
      });
      await work(id, { step: "ask", party: "merchant" });
      await work(id, { step: "carry_out" });
      expect(await refused(id, done)).toMatchObject({ code: "waiting_on_help" });
      expect(
        (await call(erin, "POST", `/operator/privacy-requests/${id}`, { step: "x" })).status,
      ).toBe(422);
      const note = { ...done, note: "jane@example.test" };
      expect((await call(erin, "POST", `/operator/privacy-requests/${id}`, note)).status).toBe(422);
      for (const wrong of [
        { ...acknowledge, jurisdiction: "12 Main Street" },
        { ...acknowledge, jurisdiction: "Jane US-NC" },
        { ...done, reason: "nothing_held" },
        { ...done, outcome: "declined" },
      ]) {
        const answered = await call(erin, "POST", `/operator/privacy-requests/${id}`, wrong);
        expect(answered.status, JSON.stringify(wrong)).toBe(422);
      }
    });

    it("answers the operator alone, and shows an owner only what needs their help", async () => {
      await waiting(JANE);
      const { id } = await fileAs(JANE, { step: "correction", subject: "visit" });
      const listed = await call(erin, "GET", "/operator/privacy-requests");
      expect(listed.status).toBe(200);
      expect(await listed.json()).toMatchObject({
        cases: [{ id, business: "Joe's Pizza", kind: "correction", overdue: false }],
      });
      for (const user of [alice, bob, carol]) {
        expect((await call(user, "GET", "/operator/privacy-requests")).status).toBe(404);
        const path = `/operator/privacy-requests/${id}`;
        expect((await call(user, "POST", path, acknowledge)).status).toBe(404);
      }
      const missing = `/operator/privacy-requests/${crypto.randomUUID()}`;
      expect((await call(erin, "POST", missing, acknowledge)).status).toBe(404);

      const help = `/organizations/${shop.location.organization_id}/privacy-help`;
      expect(await (await call(alice, "GET", help)).json()).toEqual({ requests: [] });
      await work(id, acknowledge);
      await work(id, { step: "ask", party: "merchant" });
      const needed = await (await call(alice, "GET", help)).text();
      expect(JSON.parse(needed)).toMatchObject({
        requests: [{ id, business: "Joe's Pizza", subject: "visit", days: ["2026-12-22"] }],
      });
      expect(needed).not.toMatch(/@|•|[a-f0-9]{64}/);
      for (const user of [bob, carol, erin])
        expect((await call(user, "GET", help)).status).toBe(404);
      await work(id, { step: "confirm", party: "merchant" });
      expect(await (await call(alice, "GET", help)).json()).toEqual({ requests: [] });
    });

    it("reports a suspected breach in the log at once, by its reference alone", async () => {
      const { id } = await fileAs(JANE, { step: "access" });
      const reported = vi.spyOn(console, "error").mockImplementation(() => {});
      await work(id, { step: "breach" });
      expect(reported.mock.calls).toEqual([[`Suspected breach on privacy request ${id}`]]);
      expect(await refused(id, { step: "breach" })).toMatchObject({ code: "breach_open" });
      await work(id, acknowledge);
      expect(reported).toHaveBeenCalledTimes(1);
      reported.mockRestore();
    });
  });

  it("collects no address where the exercise is not installed, or on live data", async () => {
    for (const [target, mode] of [
      [app, "mock"],
      [simulated, "live"],
    ] as const) {
      env.PROVIDER_MODE = mode;
      const page = await target.request(PATH, {}, env);
      expect(page.status).toBe(200);
      const html = await page.text();
      expect(html).toContain("privacy@nearcited.com");
      expect(html).not.toMatch(/<form|<input/);
      const sent = await target.request(
        PATH,
        { method: "POST", body: new URLSearchParams({ step: "request", address: JANE }) },
        env,
      );
      expect(sent.status).toBe(404);
    }
    expect(inbox).toEqual([]);
  });
});

describe("suspending review requests", () => {
  const OPERATOR = "/operator/review-suspensions";
  const EVIDENCE = "We stopped asking only happy customers and retrained everyone on Monday.";
  let shop: Awaited<ReturnType<typeof sampleMerchant>>;
  const here = (path: string) => `/locations/${shop.location.id}${path}`;
  const read = async (response: Response, status = 200) => {
    const text = await response.text();
    expect(response.status, text).toBe(status);
    return JSON.parse(text);
  };
  const work = (step: object, user = erin) => call(user, "POST", OPERATOR, step);
  const suspend = async (change: object = {}): Promise<{ id: string }> =>
    (
      await read(
        await work({
          step: "suspend",
          scope: "location",
          location_id: shop.location.id,
          reason: "manipulation",
          ...change,
        }),
      )
    ).suspension;
  const told = async () =>
    (await read(await call(alice, "GET", here("/review-suspensions")))).suspensions;
  /** What the operator is shown as suspending one location. */
  const reaching = (location: string, user = erin) =>
    call(user, "GET", `${OPERATOR}?location_id=${location}`);
  const appeal = (id: string, statement = EVIDENCE, user = alice) =>
    call(user, "POST", `/review-suspensions/${id}/appeals`, { statement });
  const invite = async (): Promise<string> =>
    (
      await read(
        await call(bob, "POST", here("/review-links"), {
          transaction_id: crypto.randomUUID(),
          completed: true,
        }),
      )
    ).token;
  const prepare = (token: string, fingerprint: string, receipt: string = crypto.randomUUID()) =>
    worker().sampleReviewPlace(token, {
      step: "prepare",
      receipt,
      fingerprint,
      address: "jane@example.test",
    });
  const waiting = async (fingerprint = "a".repeat(64)) => {
    const token = await invite();
    const receipt = crypto.randomUUID();
    expect(await prepare(token, fingerprint, receipt)).toBe(true);
    expect(
      await worker().sampleReviewPlace(token, {
        step: "reserve",
        receipt,
        address_key: "e".repeat(64),
        requested_at: db.now ?? "",
        consent_version: "2026-12-22",
      }),
    ).toBe(true);
    return token;
  };
  const pass = (minutes: number) => {
    db.now = new Date(Date.parse(db.now ?? "") + minutes * 60_000).toISOString();
  };

  beforeEach(async () => {
    db.now = "2026-12-21T15:00:00.000Z";
    shop = await sampleMerchant();
  });

  it("tells the operator what suspends one location, and nobody else", async () => {
    const { id } = await suspend();
    const store = memoryStore(db, crypto.randomUUID());
    const group = await store.createOrganization("Taco group");
    const { organization_id: _org, id: _id, ...details } = shop.location;
    const elsewhere = await store.createLocation(group.id, { ...details, name: "Tacos" });
    expect((await read(await reaching(shop.location.id))).suspensions).toMatchObject([{ id }]);
    expect((await read(await reaching(elsewhere.id))).suspensions).toEqual([]);
    await read(await work({ step: "reinstate", id, reason: "corrected" }));
    expect((await read(await reaching(shop.location.id))).suspensions).toEqual([]);
    expect((await reaching("not-a-location")).status).toBe(404);
    expect((await reaching(shop.location.id, alice)).status).toBe(404);
  });

  it("ends what waits, refuses a new invitation and hands nothing to the sender", async () => {
    const link = await waiting();
    expect(await memoryStore(db, bob).approveReviewRequests(shop.location.id)).toBe(1);
    const action = db.actions[0];
    if (!action?.not_before) throw new Error("Missing request");
    expect(await suspend()).toMatchObject({
      scope: "location",
      location: "Joe's Pizza",
      reason: "manipulation",
      suspended_at: db.now,
      lifted_at: null,
    });
    expect(await read(await call(bob, "GET", here("/actions")))).toMatchObject({
      waiting: [],
      record: [{ status: "lapsed", lapse_reason: "suspended" }],
    });
    expect(db.reviewAddresses.size).toBe(0);
    expect(await shop.owner.reviewCapacity(shop.location.id)).toMatchObject({ waiting: [] });

    const refused = await call(bob, "POST", here("/review-links"), {
      transaction_id: crypto.randomUUID(),
      completed: true,
    });
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).message).toContain("suspended review requests here");
    // The customer's link still opens the review form, and offers no email.
    const page = await (await call(null, "GET", `/review-links/${link}`)).text();
    expect(page).toContain("Leave a review now");
    expect(page).toMatch(/disabled[^>]*>Email me a review link tomorrow/);

    // A message already queued for it sends nothing when its morning comes.
    db.now = action.not_before;
    const inbox: never[] = [];
    const keys = await askingKeys(btoa("s".repeat(32)));
    if (!keys) throw new Error("Missing key");
    expect(
      await consumeAction(
        { action_id: action.id, step: "carry_out" },
        { ack: () => {}, retry: () => {} },
        {
          store: worker(),
          key: null,
          now: new Date(db.now),
          sampleHandoff: {
            provider_id: crypto.randomUUID(),
            inbox,
            keys,
            origin: "https://sample.example",
            activated: true,
            sender: true,
            unsubscribe: true,
            complaints: true,
            bounces: true,
            attempt: 1,
            response: "accepted",
            checked_at: db.now,
          },
        },
      ),
    ).toBe("not_approved");
    expect(inbox).toEqual([]);
  });

  it("stops one organization or everyone, and leaves the others to carry on", async () => {
    const reach = async () =>
      (
        await call(bob, "POST", here("/review-links"), {
          transaction_id: crypto.randomUUID(),
          completed: true,
        })
      ).status;
    const elsewhere = await suspend({
      scope: "organization",
      location_id: undefined,
      organization_id: shop.location.organization_id,
    });
    expect(await reach()).toBe(409);
    await read(await work({ step: "reinstate", id: elsewhere.id, reason: "in_error" }));
    expect(await reach()).toBe(200);
    const everyone = { step: "suspend", scope: "service", reason: "incident" };
    await read(await work(everyone));
    expect(await reach()).toBe(409);
    const twice = await work(everyone);
    expect(twice.status).toBe(409);
    expect(await errorOf(twice)).toMatchObject({ code: "suspended" });
    const { suspensions } = await read(await call(erin, "GET", OPERATOR));
    expect(suspensions.map((item: { scope: string }) => item.scope)).toEqual([
      "service",
      "organization",
    ]);
  });

  it("answers the operator alone, and takes only a listed reason", async () => {
    const step = {
      step: "suspend",
      scope: "location",
      location_id: shop.location.id,
      reason: "abuse",
    };
    for (const user of [alice, bob, carol, dave]) {
      expect((await work(step, user)).status).toBe(404);
      expect((await call(user, "GET", OPERATOR)).status).toBe(404);
    }
    for (const wrong of [
      { ...step, reason: "jane@example.test complained" },
      { ...step, reason: "recovery" },
      { ...step, note: "Jane complained" },
      { ...step, scope: "service" },
      { step: "suspend", scope: "service", reason: "abuse" },
      { step: "reinstate", id: crypto.randomUUID(), reason: "not_corrected" },
      { step: "reject", id: crypto.randomUUID(), reason: "corrected" },
    ])
      expect((await work(wrong)).status, JSON.stringify(wrong)).toBe(422);
    expect((await work({ ...step, location_id: crypto.randomUUID() })).status).toBe(404);
    const missing = { step: "reinstate", id: crypto.randomUUID(), reason: "corrected" };
    expect((await work(missing)).status).toBe(404);
    expect((await read(await call(erin, "GET", OPERATOR))).suspensions).toEqual([]);
  });

  it("tells the owner why, takes one appeal at a time and gives a dated answer", async () => {
    const logged = (["log", "warn", "error"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );
    expect(await told()).toEqual([]);
    const { id } = await suspend();
    expect(await told()).toMatchObject([{ id, reason: "manipulation", can_appeal: true }]);
    for (const user of [bob, carol, dave, erin]) {
      expect((await call(user, "GET", here("/review-suspensions"))).status).toBe(404);
      expect((await appeal(id, EVIDENCE, user)).status).toBe(404);
    }
    expect((await appeal(id, "Please ask jane@example.test, who agreed to it.")).status).toBe(422);
    expect((await appeal(id, "Sorry")).status).toBe(422);
    await read(await appeal(id), 201);
    const second = await appeal(id);
    expect(second.status).toBe(409);
    expect(await errorOf(second)).toMatchObject({ code: "open" });
    expect(await told()).toMatchObject([
      {
        can_appeal: false,
        // Five business days from a Monday, over a weekend.
        appeals: [{ statement: EVIDENCE, due_at: "2026-12-28T15:00:00.000Z", outcome: null }],
      },
    ]);
    pass(60);
    await read(await work({ step: "reject", id, reason: "not_corrected" }));
    expect(await told()).toMatchObject([
      { can_appeal: true, appeals: [{ outcome: "rejected", decided_at: db.now }] },
    ]);
    const nothing = await work({ step: "reject", id, reason: "not_corrected" });
    expect(await errorOf(nothing)).toMatchObject({ code: "no_appeal" });
    // What an owner wrote is in no log.
    expect(JSON.stringify(logged.map((spy) => spy.mock.calls))).not.toContain("happy customers");
    for (const spy of logged) spy.mockRestore();
  });

  it("asks for a new transaction and consent once reinstated", async () => {
    const before = await invite();
    pass(1);
    const { id } = await suspend();
    pass(1);
    await read(await appeal(id), 201);
    await read(await work({ step: "reinstate", id, reason: "corrected" }));
    pass(1);
    expect(await told()).toMatchObject([
      { lift_reason: "corrected", can_appeal: false, appeals: [{ outcome: "reinstated" }] },
    ]);
    expect(await prepare(before, "a".repeat(64))).toBe(false);
    await waiting();
    const late = await appeal(id);
    expect(late.status).toBe(409);
    expect(await errorOf(late)).toMatchObject({ code: "lifted" });
  });

  it("is not lifted by a new plan, a new review or a new account for the business", async () => {
    // The same business under a second account.
    db.memberships = db.memberships.filter((m) => m.user_id !== alice);
    const twin = await sampleMerchant();
    expect(await twin.owner.merchantRenewal(twin.location.id)).toMatchObject({ state: "current" });
    await suspend();
    const kept = db.organizations.find((o) => o.id === shop.location.organization_id);
    if (kept) kept.allowances = { ...kept.allowances, review_requests: 500 };
    await verifyBusiness(shop.location);
    for (const location of [shop.location, twin.location])
      expect(await worker().merchantRenewal(location.id)).toMatchObject({ state: "restricted" });
    const response = await call(alice, "GET", `/locations/${twin.location.id}/review-suspensions`);
    expect(await read(response)).toEqual({
      suspensions: [
        {
          id: null,
          scope: "business",
          location_id: null,
          reason: null,
          suspended_at: null,
          lifted_at: null,
          lift_reason: null,
          can_appeal: false,
          appeals: [],
        },
      ],
    });
  });

  describe("an incident", () => {
    const MONITOR = "/operator/review-monitor";
    const INCIDENTS = "/operator/review-incidents";
    const step = (change: object, user = erin) => call(user, "POST", INCIDENTS, change);
    const did = async (change: object) => (await read(await step(change))).incident;
    const refused = async (change: object) => (await read(await step(change), 409)).error.code;
    const notices = async (user = alice) => read(await call(user, "GET", here("/review-notices")));
    const offered = async (token: string) =>
      "sample_offer" in ((await memoryStore(db, null).openReviewLink(token)) ?? {});

    beforeEach(() => {
      vi.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("pauses one location until it is worked through, and cancels nothing", async () => {
      const link = await waiting();
      expect(await notices()).toEqual({ paused: false, ended: false, watch: [] });
      const at = { step: "report", kind: "sensitive_intake", location_id: shop.location.id };
      expect(await refused({ ...at, reference: crypto.randomUUID() })).toBe("no_reference");
      const reference = db.actions[0]?.id;
      const { id } = await did({ ...at, reference });
      expect((await read(await step({ step: "look", id }))).references).toEqual([reference]);
      expect(await notices()).toMatchObject({ paused: true });
      expect(await offered(link)).toBe(false);
      expect(db.actions).toMatchObject([{ status: "proposed" }]);
      expect((await read(await call(erin, "GET", MONITOR))).businesses).toEqual({
        active: 0,
        paused: 1,
        suspended: 0,
      });

      expect(await refused({ step: "close", id })).toBe("not_escalated");
      expect(await refused({ step: "assess", id, notify: "required" })).toBe("no_counsel");
      for (const next of ["owner", "counsel"]) await did({ step: next, id });
      await did({ step: "assess", id, notify: "required" });
      expect(await refused({ step: "close", id })).toBe("not_notified");
      for (const next of ["notified", "fixed", "retested"]) await did({ step: next, id });
      expect(await did({ step: "close", id })).toMatchObject({ closed_at: db.now });
      expect(await notices()).toMatchObject({ paused: false });
      expect(await offered(link)).toBe(true);
    });

    it("suspends every business for an email nobody handed over, and lifts nothing while it is open", async () => {
      const link = await waiting();
      const action = db.actions[0];
      if (!action) throw new Error("Missing request");
      await worker().recordReviewStop("s".repeat(64), {
        delivery: { action_id: action.id, provider_id: crypto.randomUUID(), event: "delivered" },
      });
      expect(action).toMatchObject({ status: "lapsed", lapse_reason: "suspended" });
      expect(await offered(link)).toBe(false);
      const monitor = await read(await call(erin, "GET", MONITOR));
      expect(monitor.incidents).toMatchObject([
        { kind: "unauthorized", severity: "critical", scope: "service", references: 1 },
      ]);
      // Which request it was is shown to a recorded look alone.
      expect(JSON.stringify(monitor)).not.toContain(action.id);
      const { id, suspension_id } = monitor.incidents[0];
      expect((await read(await step({ step: "look", id }))).references).toEqual([action.id]);
      const lift = await work({ step: "reinstate", id: suspension_id, reason: "resolved" });
      expect((await read(lift, 409)).error).toEqual({
        code: "incident",
        message: "Close the incident behind this suspension first.",
      });
    });

    it("ends access after a repeated breach, and tells the owner", async () => {
      const first = await suspend();
      await read(await work({ step: "reinstate", id: first.id, reason: "corrected" }));
      const second = await suspend();
      expect(await notices()).toMatchObject({ ended: true });
      expect((await read(await call(erin, "GET", MONITOR))).ended).toEqual([second.id]);
      const lift = (reason: string) => work({ step: "reinstate", id: second.id, reason });
      expect((await read(await lift("corrected"), 409)).error.code).toBe("final");
      await read(await lift("in_error"));
      expect(await notices()).toMatchObject({ ended: false });
    });

    it("is the operator's to read and work, and the notice the owner's", async () => {
      for (const user of [alice, bob]) {
        expect((await call(user, "GET", MONITOR)).status).toBe(404);
        expect((await step({ step: "report", kind: "breach" }, user)).status).toBe(404);
      }
      expect(db.reviewIncidents).toEqual([]);
      expect((await call(bob, "GET", here("/review-notices"))).status).toBe(404);
      expect((await call(erin, "GET", here("/review-notices"))).status).toBe(404);
      expect((await step({ step: "report", kind: "tired" })).status).toBe(422);
      const nowhere = crypto.randomUUID();
      expect((await step({ step: "fixed", id: nowhere })).status).toBe(404);
      expect(
        (await step({ step: "report", kind: "eligibility", location_id: nowhere })).status,
      ).toBe(404);
    });
  });
});
