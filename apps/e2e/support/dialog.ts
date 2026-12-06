import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Opens a step's dialog and backs out of it both ways. It shows the question and the sentence
 * under it, with Cancel focused, and Cancel and Escape each close it. Answers the dialog, for the
 * test to go ahead through it.
 */
export async function backsOut(
  page: Page,
  opener: Locator,
  question: string,
  sentence: string,
): Promise<Locator> {
  const dialog = page.getByRole("dialog", { name: question });
  await opener.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAccessibleDescription(sentence);
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await opener.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  return dialog;
}
