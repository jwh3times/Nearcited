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
