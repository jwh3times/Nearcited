import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { api, createAccount, signIn, signInWithPassword } from "../support/account";
import { SESSION_KEY } from "../support/stack";

test("an owner exports records, closes the account, and the account is gone", async ({ page }) => {
  const account = await createAccount();
  const organization = await api<{ id: string }>(account, "POST", "/organizations", {
    name: "Closing Pizza Group",
  });
  await api(account, "POST", `/organizations/${organization.id}/locations`, {
    name: "Joe's Pizza",
    city: "Raleigh",
  });
  await signIn(page, account, "/settings");

  // Everything, first: a ZIP named for the organization, with a spreadsheet for each list.
  const downloading = page.waitForEvent("download");
  await expect(page.getByText(/excludes customer contacts and sign-ins/)).toBeVisible();
  await page.getByRole("button", { name: "Download organization data" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(
    /^nearcited-closing-pizza-group-\d{4}-\d{2}-\d{2}\.zip$/,
  );
  // A ZIP names its files in the clear at its end.
  const zip = (await readFile(await download.path())).toString("latin1");
  expect(zip.startsWith("PK")).toBe(true);
  for (const name of ["everything.json", "locations.csv", "README.txt"]) {
    expect(zip).toContain(name);
  }

  // What closing does is said in a dialog before anything is done. Focus starts on keeping it,
  // and Escape keeps it too.
  const closeAccount = page.getByRole("button", { name: "Close this account" });
  await closeAccount.click();
  const dialog = page.getByRole("dialog", { name: "Close this account" });
  await expect(dialog).toContainText("It cannot be undone.");
  await expect(dialog).toContainText("Backups can outlast deletion");
  await expect(dialog).toContainText("The rest of this month is not refunded.");
  await expect(dialog).toContainText("stays there until you remove it");
  await expect(dialog.getByRole("button", { name: "Keep it" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await closeAccount.click();
  await dialog.getByRole("button", { name: "Keep it" }).click();
  await expect(dialog).toBeHidden();

  // The name has to be typed out before it closes, and what was typed is not kept for next time.
  await closeAccount.click();
  const typed = dialog.getByLabel("Type Closing Pizza Group to confirm");
  const confirm = dialog.getByRole("button", { name: "Close the account" });
  await expect(confirm).toBeDisabled();
  await typed.fill("Closing Pizza");
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("button", { name: "Keep it" }).click();
  await closeAccount.click();
  await expect(typed).toHaveValue("");
  await typed.fill("Closing Pizza Group");
  await confirm.click();

  // Signed out at once, and told what happens next.
  await expect(page.getByRole("heading", { name: "Your account is being closed" })).toBeVisible();
  expect(await page.evaluate((key) => window.localStorage.getItem(key), SESSION_KEY)).toBeNull();

  // The worker closes it within moments: the sign-in is gone, and signing in again is refused.
  await expect
    .poll(
      () =>
        signInWithPassword(account.email, account.password).then(
          () => "still there",
          () => "gone",
        ),
      { timeout: 60_000, intervals: [1_000] },
    )
    .toBe("gone");
});
