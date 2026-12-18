import { expect, it } from "vitest";
import { SampleVerification } from "../src/review-verification";

function exercise() {
  let now = Date.parse("2026-03-08T06:55:00Z");
  const sent: string[] = [];
  const simulation = new SampleVerification(
    () => now,
    (_, message) => sent.push(message),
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
    advance: (ms: number) => {
      now += ms;
    },
    at: (iso: string) => {
      now = Date.parse(iso);
    },
  };
}

it("enforces ten minutes, five mistakes, three sends and the local midnight cutoff", async () => {
  const { ask, sent, advance, at } = exercise();
  const first = await ask("purchase");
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
  const valid = exercise();
  const fresh = await valid.ask("purchase");
  for (let i = 0; i < 4; i++) await fresh.check(fresh.code === "000000" ? "111111" : "000000");
  valid.advance(599999);
  expect(await fresh.check()).toContain("Email verified");
  const stale = exercise();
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

it("throttles across invitations by mailbox, network and location and challenges bursts", async () => {
  const { ask, sent, advance } = exercise();
  for (let i = 0; i < 4; i++) await ask("order" + i, "A@example.test", "192.0.2." + i, "store" + i);
  expect(sent).toHaveLength(3);
  const burst = exercise();
  for (let i = 0; i < 4; i++) await burst.ask("order" + i, i + "@example.test");
  const prompt = await burst.ask("more", "more@example.test");
  expect(burst.sent).toHaveLength(4);
  const challenge = prompt.html.match(/What is (\d+) plus (\d+)\?/);
  expect(challenge).toBeTruthy();
  await burst.ask(
    "more",
    "more@example.test",
    undefined,
    undefined,
    String(Number(challenge?.[1]) + Number(challenge?.[2])),
  );
  expect(burst.sent).toHaveLength(5);
  for (let i = 5; i <= 8; i++) {
    const next = await burst.ask("burst" + i, i + "@example.test");
    const puzzle = next.html.match(/What is (\d+) plus (\d+)\?/);
    if (i === 8) expect(puzzle).toBeNull();
    else {
      expect(puzzle).toBeTruthy();
      await burst.ask(
        "burst" + i,
        i + "@example.test",
        undefined,
        undefined,
        String(Number(puzzle?.[1]) + Number(puzzle?.[2])),
      );
    }
  }
  expect(burst.sent).toHaveLength(8);
  for (let i = 0; i < 13; i++) await ask("many" + i, i + "@example.test", "192.0.2." + (i + 10));
  expect(sent).toHaveLength(15);
  advance(900000);
  await ask("after", "a@example.test");
  expect(sent).toHaveLength(16);
});
