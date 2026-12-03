import { expect, type Page, test } from "@playwright/test";
import { api, createAccount, signIn, withScannedLocation } from "../support/account";

// The page's own background, read as the browser draws it, so two themes can be told apart
// without the test knowing either one's colours.
const shade = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const themeAttribute = (page: Page) =>
  page.evaluate(() => document.documentElement.getAttribute("data-theme"));
const storedTheme = (page: Page) =>
  page.evaluate(() => window.localStorage.getItem("nearcited:theme"));

test("moves between locations from the switcher, wherever the page is", async ({ page }) => {
  const account = await createAccount();
  const { organization } = await withScannedLocation(account);
  await api(account, "POST", `/organizations/${organization.id}/locations`, {
    name: "Zed's Subs",
    city: "Durham",
    region: "NC",
    primary_category: "Sandwich shop",
  });
  await signIn(page, account);

  // Away from a location, the switcher reads All locations and the organization.
  const switcher = page.getByRole("button", { name: /All locations/ });
  await expect(switcher).toContainText("Raleigh Pizza Group");
  await switcher.click();
  const list = page.getByRole("navigation", { name: "Locations" });
  const rows = list.getByRole("link", { name: /Joe's Pizza|Zed's Subs/ });
  await expect(rows).toHaveCount(2);
  // Each with where it is and its score, or a dash before its first scan.
  const joes = list.getByRole("link", { name: /Joe's Pizza/ });
  await expect(joes).toContainText("Raleigh, NC");
  await expect(joes).toContainText(/\d+$/);
  await expect(list.getByRole("link", { name: /Zed's Subs/ })).toContainText("Durham, NC");
  await expect(list.getByRole("link", { name: /Zed's Subs/ })).toContainText("—");
  const order = await rows.allInnerTexts();
  const placeOf = (name: string) => order.findIndex((row) => row.includes(name)) + 1;

  // On a location it names the location, where it is, and its place in the list.
  await joes.click();
  await expect(page.getByRole("heading", { name: "Joe's Pizza", level: 1 })).toBeVisible();
  await expect(list).toHaveCount(0);
  const here = page.getByRole("button", { name: /Joe's Pizza/ });
  await expect(here).toContainText(`Raleigh, NC · ${placeOf("Joe's Pizza")} of 2`);

  // The open one is marked, and the other is a click away.
  await here.click();
  await expect(list.getByRole("link", { name: /Joe's Pizza/ })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await list.getByRole("link", { name: /Zed's Subs/ }).click();
  await expect(page.getByRole("heading", { name: "Zed's Subs", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: /Zed's Subs/ })).toContainText(
    `Durham, NC · ${placeOf("Zed's Subs")} of 2`,
  );

  // And All locations goes back to the list.
  await page.getByRole("button", { name: /Zed's Subs/ }).click();
  await list.getByRole("link", { name: "All locations" }).click();
  await expect(page.getByRole("heading", { name: "Locations", level: 1 })).toBeVisible();
});

test("holds the account in one menu, and its theme follows the device until one is chosen", async ({
  page,
}) => {
  const account = await createAccount();
  await api(account, "POST", "/organizations", { name: "Raleigh Pizza Group" });
  await page.emulateMedia({ colorScheme: "light" });
  await signIn(page, account);
  await expect(page.getByRole("heading", { name: "Locations", level: 1 })).toBeVisible();

  const opener = page.getByRole("button", { name: "Account menu" });
  await opener.click();
  await expect(opener).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText(account.email)).toBeVisible();
  await expect(page.getByText("Owner · Raleigh Pizza Group")).toBeVisible();
  await expect(page.getByRole("link", { name: "Account settings" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Plans and pricing" })).toHaveAttribute(
    "href",
    "/pricing",
  );
  const policies = page.getByRole("navigation", { name: "Policies" });
  for (const name of ["Privacy", "Terms", "Our crawler", "Contact"]) {
    await expect(policies.getByRole("link", { name })).toBeVisible();
  }

  // Nothing is chosen at first: no theme is set or kept, and the page follows the device.
  const theme = page.getByRole("group", { name: "Theme" });
  await expect(theme.getByRole("button", { name: "Device" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect.poll(() => themeAttribute(page)).toBeNull();
  const light = await shade(page);
  await page.emulateMedia({ colorScheme: "dark" });
  const dark = await shade(page);
  expect(dark).not.toBe(light);

  // Light holds against a dark device, and is kept for the next visit.
  await theme.getByRole("button", { name: "Light" }).click();
  await expect(theme.getByRole("button", { name: "Light" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect.poll(() => shade(page)).toBe(light);
  await expect.poll(() => storedTheme(page)).toBe("light");

  // Dark holds against a light device, from the first paint of the next visit.
  await theme.getByRole("button", { name: "Dark" }).click();
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => shade(page)).toBe(dark);
  await page.reload();
  await expect.poll(() => themeAttribute(page)).toBe("dark");
  await expect.poll(() => shade(page)).toBe(dark);

  // Device again: nothing kept, and the page goes on following the device as it changes.
  await opener.click();
  await theme.getByRole("button", { name: "Device" }).click();
  await expect.poll(() => storedTheme(page)).toBeNull();
  await expect.poll(() => themeAttribute(page)).toBeNull();
  await expect.poll(() => shade(page)).toBe(light);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => shade(page)).toBe(dark);

  // Escape closes the menu and puts focus back on its button.
  await page.keyboard.press("Escape");
  await expect(opener).toHaveAttribute("aria-expanded", "false");
  await expect(opener).toBeFocused();
  await expect(page.getByRole("link", { name: "Account settings" })).toHaveCount(0);

  // Signing out from it leaves the account.
  await opener.click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
