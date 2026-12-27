import type { ReviewPlace } from "@nearcited/shared";
import { expect, it } from "vitest";
import { askingKeys } from "../src/actions/review-requests";
import { ReviewPrivacy, SampleVerification } from "../src/review-verification";

async function exercise() {
  const keys = await askingKeys(btoa("a".repeat(32)));
  if (!keys) throw new Error("Missing signing key");
  let now = Date.parse("2026-03-08T06:55:00Z");
  const sent: string[] = [];
  const places: ReviewPlace[] = [];
  const refused = new Set<string>();
  const simulation = new SampleVerification(
    () => now,
    (_, message) => sent.push(message),
    {
      sampleReviewPlace: async (_, change) => {
        places.push(change);
        return !refused.has(change.step);
      },
    },
    new ReviewPrivacy(crypto.getRandomValues(new Uint8Array(32))),
    keys,
  );
  const post = async (
    token: string,
    fields: Record<string, string>,
    network = "192.0.2.1",
    location_id = "shop",
  ) => {
    const request = new Request("https://example.test", {
      method: "POST",
      headers: { "CF-Connecting-IP": network },
      body: new URLSearchParams(fields),
    });
    const response = await simulation.respond(request, token, "https://g.page/r/example/review", {
      business: "Sample",
      zone: "America/New_York",
      transaction_day: "2026-03-08",
      location_id,
    });
    return response.text();
  };
  const ask = async (
    token: string,
    address = "a@example.test",
    ip?: string,
    location?: string,
    challenge?: string,
  ) => {
    const html = await post(
      token,
      {
        step: "request",
        address,
        consent: "yes",
        eligible: "yes",
        ...(challenge ? { challenge } : {}),
      },
      ip,
      location,
    );
    const attempt = html.match(/name="attempt" value="([^"]+)"/)?.[1] ?? "";
    const code = sent.at(-1)?.match(/\d{6}/)?.[0] ?? "";
    return {
      html,
      code,
      check: (tryCode = code) => post(token, { step: "verify", attempt, code: tryCode }),
    };
  };
  return {
    ask,
    sent,
    places,
    refused,
    page: () =>
      simulation
        .respond(
          new Request("https://example.test"),
          "purchase",
          "https://g.page/r/example/review",
          {
            business: "Sample",
            zone: "America/New_York",
            transaction_day: "2026-03-08",
            location_id: "shop",
          },
        )
        .then((response) => response.text()),
    advance: (ms: number) => {
      now += ms;
    },
    at: (iso: string) => {
      now = Date.parse(iso);
    },
  };
}

it("enforces ten minutes, five mistakes, three sends and the local midnight cutoff", async () => {
  const { ask, sent, advance, at } = await exercise();
  const first = await ask("purchase");
  expect(sent[0]).toContain("/opt-out/v2.");
  advance(59999);
  await ask("purchase");
  expect(sent).toHaveLength(1);
  advance(1);
  const second = await ask("purchase");
  expect(sent).toHaveLength(2);
  expect(await first.check()).not.toContain("Email verified");
  advance(900000);
  const third = await ask("purchase");
  expect(sent).toHaveLength(3);
  advance(60000);
  await ask("purchase");
  expect(sent).toHaveLength(3);
  expect(await second.check()).not.toContain("Email verified");
  const wrong = third.code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) expect(await third.check(wrong)).not.toContain("Email verified");
  expect(await third.check()).not.toContain("Email verified");
  const valid = await exercise();
  const fresh = await valid.ask("purchase");
  for (let i = 0; i < 4; i++) await fresh.check(fresh.code === "000000" ? "111111" : "000000");
  valid.advance(599999);
  expect(await fresh.check()).toContain("Email verified");
  const stale = await exercise();
  const old = await stale.ask("purchase");
  stale.advance(600000);
  expect(await old.check()).not.toContain("Email verified");
  at("2026-03-09T03:59:59Z");
  const late = await ask("late", "late@example.test");
  expect(sent).toHaveLength(4);
  advance(1000);
  expect(await late.check()).not.toContain("Email verified");
  await ask("tomorrow");
  expect(sent).toHaveLength(4);
});

it("tells the customer what happens to their address before asking for it", async () => {
  const { ask, page, sent } = await exercise();
  const form = await page();
  const explained = form.slice(0, form.indexOf('name="address"'));
  for (const told of [
    // The business decides, so a request can come to nothing.
    "If Sample approves your request",
    // Nor does a second request for the same business within the year send one.
    "unless we sent you one for it in the last twelve months",
    // What the code proves, and all it proves.
    "check that you can read mail at this address",
    // How far each way out reaches.
    "cancel this request",
    "stop all review requests from Sample at every location",
    "You can skip the question",
    // What outlasts the address, and who else holds a copy.
    "for three years, or longer if it is disputed",
    "Our email provider and our backups keep their own copies",
    "I agree to receive one review request from Sample through Nearcited",
    "I can cancel before it is sent.",
    "I am at least 18 years old and live in North Carolina.",
  ])
    expect(explained).toContain(told);
  expect(explained).not.toContain("24 hours");
  expect(explained).toContain('href="/privacy"');

  await ask("purchase");
  expect(sent[0]).toContain("https://example.test/privacy");
  expect(sent[0]).toContain("Cancel this request or stop all review requests from Sample");
});

it("stores the address only to verify it, and forgets it with the fifth mistake", async () => {
  const { ask, places, page, sent, advance } = await exercise();
  const form = await page();
  const deadline = form.indexOf("we delete it within 15 minutes of your last chance");
  expect(deadline).toBeGreaterThan(-1);
  expect(deadline).toBeLessThan(form.indexOf('name="address"'));
  expect(form).toContain("never later than midnight");
  expect(form).toContain("we delete it when the request is sent, cancelled or expires");

  const { check, code } = await ask("purchase", "Jane@example.test");
  const prepared = places.filter((change) => change.step === "prepare");
  expect(prepared).toEqual([expect.objectContaining({ address: "jane@example.test" })]);
  const wrong = code === "000000" ? "111111" : "000000";
  const forgotten = () => places.filter((change) => change.step === "forget");
  for (let i = 0; i < 4; i++) await check(wrong);
  expect(forgotten()).toEqual([]);
  await check(wrong);
  expect(forgotten()).toEqual([{ step: "forget", receipt: prepared[0]?.receipt }]);
  await check(wrong);
  expect(forgotten()).toHaveLength(1);
  // Nor does asking for a new code store it again.
  advance(60_000);
  await ask("purchase", "Jane@example.test");
  expect(places.filter((change) => change.step === "prepare")).toHaveLength(1);
  expect(sent).toHaveLength(1);
});

it("forgets the address when the code is right and no place is left", async () => {
  const { ask, places, refused } = await exercise();
  const { check } = await ask("purchase");
  refused.add("reserve");
  expect(await check()).not.toContain("Email verified");
  const prepared = places.find((change) => change.step === "prepare");
  expect(prepared).toBeDefined();
  expect(places.at(-1)).toEqual({ step: "forget", receipt: prepared?.receipt });
});

it("throttles across invitations by mailbox, network and location and challenges bursts", async () => {
  const { ask, sent, advance } = await exercise();
  for (let i = 0; i < 4; i++) await ask("order" + i, "A@example.test", "192.0.2." + i, "store" + i);
  expect(sent).toHaveLength(3);
  const burst = await exercise();
  const comparison = (html: string) => {
    const match = html.match(/Enter the larger number: (\d+) or (\d+)\./);
    if (!match) throw new Error("Missing comparison challenge");
    const a = Number(match[1]);
    const b = Number(match[2]);
    expect(a).not.toBe(b);
    return { smaller: String(Math.min(a, b)), larger: String(Math.max(a, b)) };
  };
  for (let i = 0; i < 4; i++) await burst.ask("order" + i, i + "@example.test");
  expect(burst.sent.every((message) => message.includes("/opt-out/v2."))).toBe(true);
  for (let i = 4; i <= 8; i++) {
    const token = "burst" + i;
    const address = i + "@example.test";
    const next = await burst.ask(token, address);
    expect(burst.sent).toHaveLength(i);
    if (i === 8) expect(next.html).not.toContain('name="challenge"');
    else {
      const wrong = comparison(next.html).smaller;
      const retry = await burst.ask(token, address, undefined, undefined, wrong);
      expect(burst.sent).toHaveLength(i);
      await burst.ask(token, address, undefined, undefined, comparison(retry.html).larger);
      expect(burst.sent).toHaveLength(i + 1);
    }
  }
  expect(burst.sent).toHaveLength(8);
  for (let i = 0; i < 13; i++) await ask("many" + i, i + "@example.test", "192.0.2." + (i + 10));
  expect(sent).toHaveLength(15);
  advance(900000);
  await ask("after", "a@example.test");
  expect(sent).toHaveLength(16);
});
