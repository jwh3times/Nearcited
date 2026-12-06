import { expect, test } from "@playwright/test";

/** A link no review request ever carried. */
const MADE_UP = "/opt-out/made-up-token-that-no-email-carried";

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
