import { expect, test } from "@playwright/test";

/** A link no review request ever carried. */
const MADE_UP = "/opt-out/made-up-token-that-no-email-carried";

test("can still stop review emails while the marketing request is stalled", async ({ page }) => {
  await page.route("**/api/opt-out/v2.slow/marketing", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { marketing: "available" } });
    // Leave the marketing POST unanswered until the page closes.
  });
  await page.route("**/api/opt-out/v2.slow", (route) =>
    route.fulfill({ json: { opted_out: true } }),
  );
  await page.goto("/opt-out/v2.slow");
  await page.getByRole("button", { name: "Stop all marketing emails from this business" }).click();
  await expect(page.getByText(/Recording your choices/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel this request" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Stop all marketing emails from this business" }),
  ).toHaveCount(0);
  const narrow = page.getByRole("button", { name: "Stop these emails" });
  await expect(narrow).toBeEnabled();
  await narrow.click();
  await expect(page.getByRole("heading", { name: "You won't be asked again" })).toBeVisible();
});

test("keeps the review stop available and distinguishes pending marketing work from completion", async ({
  page,
}) => {
  let marketing = "unavailable";
  const posts: string[] = [];
  await page.route("**/api/opt-out/v2.customer/marketing", (route) => {
    if (route.request().method() === "POST") {
      posts.push("marketing");
      marketing = "pending";
    }
    return route.fulfill({ json: { marketing } });
  });
  const broader = page.getByRole("button", {
    name: "Stop all marketing emails from this business",
  });
  await page.goto("/opt-out/v2.customer");
  await expect(page.getByRole("button", { name: "Stop these emails" })).toBeVisible();
  await expect(broader).toHaveCount(0);
  marketing = "available";
  await page.reload();
  await expect(broader).toBeVisible();
  expect(posts).toEqual([]);
  await broader.click();
  await expect(page.getByText(/review requests have stopped/i)).toBeVisible();
  await expect(page.getByText(/still pending/i)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/still pending/i)).toBeVisible();
  marketing = "completed";
  await page.getByRole("button", { name: "Check status" }).click();
  await expect(page.getByText(/business confirmed/i)).toBeVisible();
  expect(posts).toEqual(["marketing"]);
});

test("opens the verification link without withdrawing and cancels just one request on confirmation", async ({
  page,
}) => {
  const posts: string[] = [];
  await page.route("**/api/opt-out/**", (route) => {
    posts.push(route.request().method() + " " + new URL(route.request().url()).pathname);
    if (route.request().method() === "GET")
      return route.fulfill({ json: { marketing: "unavailable" } });
    return route.fulfill({ status: 204 });
  });
  await page.goto("/opt-out/v2.sample");
  await expect(page.getByRole("button", { name: "Stop these emails" })).toBeVisible();
  await expect(page.getByText(/already accepted/)).toBeVisible();
  await expect.poll(() => posts).toEqual(["GET /api/opt-out/v2.sample/marketing"]);
  await page.getByRole("button", { name: "Cancel this request" }).click();
  await expect(page.getByRole("heading", { name: "Cancellation recorded" })).toBeVisible();
  expect(posts).toEqual([
    "GET /api/opt-out/v2.sample/marketing",
    "POST /api/opt-out/v2.sample/cancel",
  ]);
});

test("asks once before stopping review requests, and says when the link does not work", async ({
  page,
}) => {
  await page.goto(MADE_UP);
  await expect(page.getByRole("heading", { name: "Stop these review requests?" })).toBeVisible();
  // There is no app bar here, so the wordmark says whose page this is.
  await expect(page.getByRole("link", { name: "Nearcited", exact: true })).toBeVisible();
  await expect(
    page.getByText(
      "One click and the business that sent you this link stops emailing you review requests, from all of its locations.",
    ),
  ).toBeVisible();
  // Nothing is recorded until the click, and a link nobody sent is refused then.
  await page.getByRole("button", { name: "Stop these emails" }).click();
  await expect(page.getByRole("heading", { name: "This link does not work" })).toBeVisible();
  await expect(page.getByRole("button")).toHaveCount(0);
});

test("says the business won't ask again once the click is taken", async ({ page }) => {
  await page.route("**/api/opt-out/*", (route) =>
    route.fulfill({ status: 200, json: { opted_out: true } }),
  );
  await page.goto(MADE_UP);
  await page.getByRole("button", { name: "Stop these emails" }).click();
  await expect(page.getByRole("heading", { name: "You won't be asked again" })).toBeVisible();
  await expect(
    page.getByText(
      "The business that sent you this link won't email you to ask for a review again, from any of its locations.",
    ),
  ).toBeVisible();
});

test("verifies a mailbox before showing one business's records, and resubscribes only on a separate choice", async ({
  page,
}) => {
  // The real server-rendered page over the in-memory store. No deployment installs it.
  const { PrivacyCenter } = await import("../../api/src/privacy-center");
  const { askingKeys } = await import("../../api/src/actions/review-requests");
  const { createMemoryDb, memoryStore } = await import("../../api/test/memory-store");
  const keys = await askingKeys(btoa("a".repeat(32)));
  if (!keys) throw new Error("Missing synthetic signing key");
  const now = "2026-12-22T18:00:00.000Z";
  const db = createMemoryDb();
  db.now = now;
  const owner = "a0000000-0000-4000-8000-000000000001";
  db.testAccounts.add(owner);
  const store = memoryStore(db, owner);
  const organization = await store.createOrganization("Raleigh Pizza Group");
  /** A business with one invitation of Jane's waiting for tomorrow. */
  const business = async (name: string, website: string) => {
    const key = crypto.randomUUID();
    const location = await store.createLocation(organization.id, {
      name,
      website,
      address_line: null,
      city: "Raleigh",
      region: "NC",
      country_code: "US",
      google_place_id: null,
      primary_category: "Restaurant",
      time_zone: "America/New_York",
      phone: null,
      postal_code: null,
    });
    db.businessReviews.set(location.id, {
      facts: "",
      revision: "",
      key: "",
      businessKey: key,
      status: "verified",
      reviewed_at: now,
    });
    const token = crypto.randomUUID();
    const receipt = crypto.randomUUID();
    db.reviewChoices.set(receipt, {
      token,
      org: organization.id,
      business: key,
      fingerprint: await keys.fingerprint("jane@example.test"),
      cancelled: false,
    });
    db.reviewLinks.push({
      approval: null,
      locationId: location.id,
      transactionId: crypto.randomUUID(),
      token,
      form: "https://g.page/r/example/review",
      zone: "America/New_York",
      day: "2026-12-22",
      reservation: { receipt, verified_at: now, scheduled_at: "2026-12-23T15:00:00.000Z" },
    });
    db.reviewConsents.set(token, {
      fingerprint: "e".repeat(64),
      record: {
        invitation: token,
        business_key: "b".repeat(64),
        location_id: location.id,
        transaction_id: crypto.randomUUID(),
        consent_at: now,
        consent_version: "2026-12-18",
        zone: "America/New_York",
        adult: true,
        nc_resident: true,
        verified_at: now,
        withdrawn_at: null,
        outcome: "sample_unsent",
        expires_at: "2029-12-22T18:00:00.000Z",
      },
    });
    return { key, receipt, link: await keys.choiceToken(receipt) };
  };
  const pizza = await business("Joe's Pizza", "https://joes.example");
  const tacos = await business("Durham Tacos", "https://tacos.example");
  const inbox: string[] = [];
  const center = new PrivacyCenter(
    () => Date.parse(now),
    (_, text) => inbox.push(text),
    memoryStore(db, null),
    keys,
  );
  await page.route("**/api/privacy-center*", async (route) => {
    const incoming = route.request();
    const result = await center.respond(
      new Request(incoming.url(), {
        method: incoming.method(),
        headers: {
          "CF-Connecting-IP": "192.0.2.15",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: incoming.postData(),
      }),
    );
    await route.fulfill({
      status: result.status,
      headers: Object.fromEntries(result.headers),
      body: await result.text(),
    });
  });
  await page.route("**/api/opt-out/**", (route) =>
    route.fulfill({ json: { marketing: "unavailable" } }),
  );
  const verify = async (address: string) => {
    await page.getByLabel(/Sample email address/).fill(address);
    await page.getByRole("button", { name: "Email me a code" }).click();
    await page.getByLabel("Enter your code").fill(inbox.at(-1)?.match(/\d{6}/)?.[0] ?? "");
    await page.getByRole("button", { name: "Verify code" }).click();
  };

  // Someone holding Jane's link proves their own mailbox, and sees nothing of Jane's.
  await page.goto(`/opt-out/${pizza.link}`);
  await expect(page.getByRole("button", { name: "Stop these emails" })).toBeVisible();
  await page.getByRole("link", { name: "More privacy choices" }).click();
  await expect(page.getByRole("heading", { name: "Your privacy choices" })).toBeVisible();
  await expect(page.getByText("It works right away and needs no code.")).toBeVisible();
  await expect(page.getByText(/Joe's Pizza|Waiting to be sent/)).toHaveCount(0);
  await verify("sam@example.test");
  await expect(page.getByText("No review requests from the last month.")).toBeVisible();
  await expect(page.getByText(/Waiting to be sent/)).toHaveCount(0);

  // A wrong code shows nothing either.
  await page.goto("/api/privacy-center");
  await page.getByLabel(/Sample email address/).fill("jane@example.test");
  await page.getByLabel("The business’s website").fill("joes.example");
  await page.getByRole("button", { name: "Email me a code" }).click();
  const right = inbox.at(-1)?.match(/\d{6}/)?.[0] ?? "";
  await page.getByLabel("Enter your code").fill(right === "000000" ? "111111" : "000000");
  await page.getByRole("button", { name: "Verify code" }).click();
  await expect(page.getByLabel("Enter your code")).toBeVisible();
  await page.getByLabel("Enter your code").fill(right);
  await page.getByRole("button", { name: "Verify code" }).click();
  await expect(page.getByText("Waiting to be sent")).toHaveCount(1);
  await expect(page.locator("body")).not.toContainText(/Durham|Tacos/);

  await page.getByRole("button", { name: "Cancel this request" }).click();
  await expect(page.getByRole("status")).toContainText("Cancelled.");
  await page.getByRole("button", { name: "Stop all review requests from Joe's Pizza" }).click();
  await expect(page.getByText(/You’ve opted out/)).toBeVisible();

  // Resubscribing is a form of its own, and its box starts empty.
  await page.getByText("Resubscribe", { exact: true }).first().click();
  const confirm = page.getByRole("checkbox");
  await expect(confirm).not.toBeChecked();
  await page.getByRole("button", { name: "Resubscribe" }).click();
  expect(db.businessReviewStops.size).toBe(1);
  await confirm.check();
  await page.getByRole("button", { name: "Resubscribe" }).click();
  await expect(page.getByRole("status")).toContainText("Your opt-out for Joe's Pizza is lifted.");
  await expect(page.getByText("Waiting to be sent")).toHaveCount(0);
  expect(db.actions).toHaveLength(0);

  await page.getByRole("button", { name: "Ask to see what you hold" }).click();
  await page.getByLabel("What is wrong?").selectOption("My age or state is wrong");
  await page.getByRole("button", { name: "Ask for a correction" }).click();
  await page.getByRole("button", { name: "Ask for deletion" }).click();
  for (const { id } of db.privacyRequests) await expect(page.getByText(id)).toBeVisible();
  expect(db.privacyRequests.map(({ kind, business: at }) => [kind, at])).toEqual(
    ["resubscribe", "access", "correction", "deletion"].map((kind) => [kind, pizza.key]),
  );
  expect(db.reviewChoices.get(tacos.receipt)?.cancelled).toBe(false);
  expect(inbox).toHaveLength(2);
});
