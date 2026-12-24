import { expect, type Page, test } from "@playwright/test";
import {
  allowReviewRequests,
  api,
  createAccount,
  grantRole,
  signIn,
  withScannedLocation,
} from "../support/account";

// Suspending the whole service is left to the API and database tests: here it would stop every
// other test that is making review requests on the same stack.

/** A customer with a location that may ask for reviews, and the operator. */
async function shop() {
  const customer = await createAccount();
  const name = `Suspended ${crypto.randomUUID().slice(0, 8)}`;
  const { organization, location } = await withScannedLocation(customer, name);
  await allowReviewRequests(organization.id, location.id);
  await api(customer, "PUT", `/locations/${location.id}/listings/google.com`, {
    url: "https://g.page/r/joes-pizza/review",
  });
  const operator = await createAccount();
  await api(operator, "POST", "/organizations", { name: "Compliance desk" });
  await grantRole(operator, "operator");
  const invite = () =>
    api(customer, "POST", `/locations/${location.id}/review-links`, {
      transaction_id: crypto.randomUUID(),
      completed: true,
    });
  return { customer, name, organization, location, operator, invite };
}
const notice = (page: Page) => page.getByRole("region", { name: "Review request suspension" });

test("suspends a location, hears the owner's appeal and reinstates it", async ({
  page,
  browser,
}) => {
  const { customer, name, organization, location, operator, invite } = await shop();
  await invite();

  await signIn(page, operator, `/operator/o/${organization.id}/locations/${location.id}`);
  await page.getByRole("tab", { name: "Settings" }).click();
  const panel = page.getByRole("region", { name: "Suspend review requests" });
  await expect(panel.getByRole("status")).toHaveText("Not suspended");
  await panel.getByLabel("Reason").selectOption("manipulation");
  await panel.getByRole("button", { name: "Suspend", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("cancelled for good");
  await dialog.getByRole("button", { name: "Suspend", exact: true }).click();
  await expect(panel.getByRole("status")).toContainText("Suspended: choosing, paying or steering");
  await expect(invite()).rejects.toThrow(/suspended review requests here/);

  // The owner reads why and what to correct, and answers it.
  const context = await browser.newContext();
  const owner = await context.newPage();
  await signIn(owner, customer, `/locations/${location.id}`);
  await expect(notice(owner)).toContainText("Review requests are suspended at this location");
  await expect(notice(owner)).toContainText("steered toward good reviews");
  await expect(owner.getByText("Contact support about the restriction")).toHaveCount(0);
  const words = notice(owner).getByLabel("Your appeal");
  await words.fill("Ask jane@example.test, who was glad to be asked.");
  await notice(owner).getByRole("button", { name: "Send the appeal" }).click();
  await expect(notice(owner).getByRole("alert").last()).toContainText("Leave email addresses out");
  await words.fill("Staff asked only happy tables. We retrained them on Monday.");
  await notice(owner).getByRole("button", { name: "Send the appeal" }).click();
  await expect(notice(owner)).toContainText("We aim to answer by");
  await expect(words).toHaveCount(0);

  // The operator turns the first appeal down, and accepts the second.
  await page.goto("/operator");
  const list = page.getByRole("region", { name: "Review request suspensions" });
  const item = list.locator("details", { hasText: name });
  await expect(item).toContainText("Appeal");
  await item.locator("summary").click();
  await expect(item).toContainText("Staff asked only happy tables.");
  await item.getByLabel("Turn the appeal down because").selectOption("unsupported");
  await item.getByRole("button", { name: "Turn it down" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Turn it down" }).click();
  await expect(item).toContainText("turned down");

  await owner.reload();
  await expect(notice(owner)).toContainText("We turned down your appeal on");
  await expect(notice(owner)).toContainText("the evidence doesn’t show what changed");
  await words.fill("Here are the training records and the new sign by the till.");
  await notice(owner).getByRole("button", { name: "Send the appeal" }).click();
  await expect(notice(owner)).toContainText("We aim to answer by");

  await page.reload();
  await item.locator("summary").click();
  await item.getByLabel("Lift it because").selectOption("corrected");
  await item.getByRole("button", { name: "Lift the suspension" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Lift the suspension" }).click();
  await expect(item).toContainText("Lifted");

  await owner.reload();
  await expect(notice(owner)).toContainText("Review requests are reinstated at this location");
  await expect(notice(owner)).toContainText("Make a new link");
  await invite();
  await context.close();
});

test("shows an owner a suspension without spilling sideways @phone", async ({ page }) => {
  const { customer, organization, location, operator } = await shop();
  await api(operator, "POST", "/operator/review-suspensions", {
    step: "suspend",
    scope: "organization",
    organization_id: organization.id,
    reason: "consent",
  });
  await signIn(page, customer, `/locations/${location.id}`);
  await expect(notice(page)).toContainText("Review requests are suspended at all your locations");
  await notice(page).getByLabel("Your appeal").fill("W".repeat(300));
  await notice(page).getByRole("button", { name: "Send the appeal" }).click();
  await notice(page).getByText("What you sent").click();
  await expect(notice(page).getByText("WWW")).toBeVisible();
  const spill = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(spill).toBeLessThanOrEqual(0);
});
