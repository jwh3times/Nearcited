import { expect, test } from "@playwright/test";
import { api, createAccount, signIn } from "../support/account";

test("says a location that could not be loaded could not be, and goes back to the locations", async ({
  page,
}) => {
  const account = await createAccount();
  await api(account, "POST", "/organizations", { name: "Raleigh Pizza Group" });

  // No location has this id, so the page cannot load it.
  await signIn(page, account, "/locations/0e000000-0000-4000-8000-000000000001");
  await expect(page.getByRole("heading", { name: "This could not be loaded" })).toBeVisible();
  await expect(page.getByRole("alert")).not.toBeEmpty();
  // The app bar already names the app, so the card adds no wordmark of its own.
  await expect(page.getByRole("link", { name: "Nearcited", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Back to locations" }).click();
  await expect(page.getByRole("heading", { name: "Locations", level: 1 })).toBeVisible();
});
