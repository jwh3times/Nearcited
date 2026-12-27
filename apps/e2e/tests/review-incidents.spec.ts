import { expect, type Page, test } from "@playwright/test";
import {
  allowReviewRequests,
  api,
  createAccount,
  grantRole,
  signIn,
  withScannedLocation,
} from "../support/account";

// Only incidents at one location are reported here. One that stops every business would stop every
// other test that is making review requests on the same stack, so the API and database tests have it.

/** A customer with a location that may ask for reviews, and the operator. */
async function shop() {
  const customer = await createAccount();
  const name = `Paused ${crypto.randomUUID().slice(0, 8)}`;
  const { organization, location } = await withScannedLocation(customer, name);
  await allowReviewRequests(organization.id, location.id);
  const operator = await createAccount();
  await api(operator, "POST", "/organizations", { name: "Compliance desk" });
  await grantRole(operator, "operator");
  return { customer, name, organization, location, operator };
}
const notice = (page: Page) => page.getByRole("region", { name: "Review request notice" });
const safeguards = (page: Page) => page.getByRole("region", { name: "Review request safeguards" });

test("pauses a location for an incident, works through it and ends the pause", async ({
  page,
  browser,
}) => {
  const { customer, name, organization, location, operator } = await shop();
  const context = await browser.newContext();
  const owner = await context.newPage();
  await signIn(owner, customer, `/locations/${location.id}`);
  await expect(owner.getByRole("tab", { name: "Settings" })).toBeVisible();
  await expect(notice(owner)).toHaveCount(0);

  await signIn(page, operator, `/operator/o/${organization.id}/locations/${location.id}`);
  await page.getByRole("tab", { name: "Settings" }).click();
  const panel = page.getByRole("region", { name: "Suspend review requests" });
  const kind = panel.getByLabel("Report an incident");
  await kind.selectOption("breach");
  await panel.getByRole("button", { name: "Report", exact: true }).click();
  // A critical one says it stops everybody, before it does.
  await expect(page.getByRole("dialog")).toContainText("for every business?");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await kind.selectOption("sensitive_intake");
  await panel.getByRole("button", { name: "Report", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("at this location?");
  await page.getByRole("dialog").getByRole("button", { name: "Report and pause" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await expect(async () => {
    await owner.reload();
    await expect(notice(owner)).toContainText("Review requests are paused", { timeout: 3_000 });
  }).toPass();
  await expect(notice(owner)).toContainText("start them again once it’s fixed");
  // What it is about stays with the operator.
  await expect(owner.getByText("Sensitive information")).toHaveCount(0);

  await page.goto("/operator");
  const item = safeguards(page).locator("details", { hasText: name });
  await expect(item).toContainText("Paused");
  await item.locator("summary").click();
  for (const step of [
    "Record that the owner was told",
    "Record that counsel was told",
    "People must be told",
    "Record that people were told",
    "Record the fix",
    "Record a passing retest",
    "Close the incident",
  ])
    await item.getByRole("button", { name: step }).click();
  await expect(item).toContainText("Closed");
  await expect(item.getByRole("button")).toHaveCount(0);

  await owner.reload();
  await expect(owner.getByRole("tab", { name: "Settings" })).toBeVisible();
  await expect(notice(owner)).toHaveCount(0);
  await context.close();
});

test("shows the operator the safeguards without spilling sideways @phone", async ({ page }) => {
  const { name, location, operator } = await shop();
  await api(operator, "POST", "/operator/review-incidents", {
    step: "report",
    kind: "sensitive_intake",
    location_id: location.id,
  });
  await signIn(page, operator, "/operator");
  const item = safeguards(page).locator("details", { hasText: name });
  await item.locator("summary").click();
  await expect(item.getByRole("button", { name: "Record that the owner was told" })).toBeVisible();
  const spill = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(spill).toBeLessThanOrEqual(0);
});
