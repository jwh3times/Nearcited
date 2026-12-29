import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  type Account,
  allowReviewRequests,
  api,
  createAccount,
  grantRole,
  onPlan,
  signIn,
  withCounted,
  withDrop,
  withNamedAnswer,
  withNewBusiness,
  withOtherNumber,
  withReviewRequests,
  withScannedLocation,
  withUncheckedDetails,
  withUnnamedSource,
} from "../support/account";
import { backsOut } from "../support/dialog";

let account: Account;
let organizationId: string;
let locationId: string;
let locationPath: string;

test.beforeEach(async () => {
  account = await createAccount();
  const { organization, location } = await withScannedLocation(account);
  organizationId = organization.id;
  locationId = location.id;
  locationPath = `/locations/${location.id}`;
});

async function openTrend(page: Page, firstScan = () => 0) {
  await page.route(`**/api${locationPath}/scans`, async (route) => {
    const response = await route.fetch();
    const [scan] = await response.json();
    const scans = [20, 50, 85, 90].map((score, i) => ({
      ...scan,
      id: `00000000-0000-4000-8000-00000000000${i}`,
      created_at: `2026-10-0${i + 1}T12:00:00Z`,
      finished_at: `2026-10-0${i + 1}T12:01:00Z`,
      visibility_score: score,
      tiers: { chatgpt: i === 0 ? "standard" : "stronger" },
    }));
    const start = firstScan();
    await route.fulfill({ response, json: scans.slice(start, start + 3) });
  });
  await signIn(page, account, locationPath);
  const slider = page.getByRole("slider", { name: "Visibility by scan" });
  await expect(slider).toHaveAttribute("aria-valuetext", /Oct 3.*85 of 100/);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    const plot = await slider.boundingBox();
    if (!plot) throw new Error("Missing visibility plot");
    for (const score of [0, 50, 100]) {
      const label = await slider.getByText(String(score), { exact: true }).boundingBox();
      if (!label) throw new Error("Missing score label");
      expect(
        Math.abs(label.y + label.height / 2 - (plot.y + plot.height * (1 - score / 100))),
      ).toBeLessThan(1);
      expect(label.x + label.width).toBeLessThan(plot.x);
    }
  }
  return slider;
}

test.describe("Visibility by scan", () => {
  test.use({ locale: "en-US", timezoneId: "UTC" });

  test("reads the score by pointer and keyboard without moving the table", async ({ page }) => {
    const slider = await openTrend(page);
    const readout = page.locator(".chart-readout");
    const table = page.getByText("Show as a table");
    const before = await table.boundingBox();
    await slider.hover({ position: { x: 1, y: 30 } });
    await expect(readout).toContainText(/Oct 1.*20 of 100/);
    await page.mouse.move(0, 0);
    await expect(readout).toContainText(/Oct 3.*85 of 100/);
    await slider.focus();
    await slider.press("ArrowLeft");
    await expect(slider).toHaveAttribute(
      "aria-valuetext",
      /Oct 2.*50 of 100.*ChatGPT on a stronger model from here/,
    );
    await expect(readout).toContainText("ChatGPT on a stronger model from here");
    await slider.press("Home");
    await expect(slider).toHaveAttribute("aria-valuetext", /Oct 1.*20 of 100/);
    await slider.press("ArrowRight");
    await expect(slider).toHaveAttribute("aria-valuenow", "2");
    await slider.press("End");
    await expect(slider).toHaveAttribute("aria-valuenow", "3");
    await slider.press("Home");
    await slider.press("Tab");
    await expect(readout).toContainText(/Oct 3.*85 of 100/);
    expect(await table.boundingBox()).toEqual(before);
  });

  test("holds the tapped scan as a new scan replaces the oldest @phone", async ({ page }) => {
    let start = 0;
    const slider = await openTrend(page, () => start);
    await slider.tap();
    await expect(slider).toHaveAttribute("aria-valuetext", /Oct 2.*50 of 100/);
    start = 1;
    // Reconnecting refreshes the history without moving focus off the plot.
    await page.evaluate(() => {
      window.dispatchEvent(new Event("offline"));
      window.dispatchEvent(new Event("online"));
    });
    await expect(slider).toHaveAttribute("aria-valuenow", "1");
    await expect(slider).toHaveAttribute("aria-valuetext", /Oct 2.*50 of 100/);
  });

  test("holds the tapped score until the next outside tap @phone", async ({ page }) => {
    const slider = await openTrend(page);
    expect((await slider.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await slider.tap({ position: { x: 1, y: 30 } });
    await expect(page.locator(".chart-readout")).toContainText(/Oct 1.*20 of 100/);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await page.getByText("Show as a table").tap();
    await expect(slider).toHaveAttribute("aria-valuetext", /Oct 3.*85 of 100/);
  });
});

test("holds both labels on a keyword set aside by the plan @phone", async ({ page }) => {
  await api(account, "POST", `/locations/${locationId}/queries`, {
    kind: "search_keyword",
    text: "pizza near me",
  });
  await onPlan(organizationId, "free");
  await signIn(page, account, `${locationPath}?tab=settings`);
  const inactive = page.getByRole("region", { name: "Inactive prompts and keywords" });
  await expect(inactive.getByRole("heading")).toBeVisible();
  await expect(inactive).toContainText("A larger plan brings back the ones your plan set aside.");
  const keyword = inactive.getByRole("listitem").filter({ hasText: "pizza near me" });
  await expect(keyword).toContainText("Google keyword");
  await expect(keyword).toContainText("set aside by your plan");
  const spill = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(spill).toBeLessThanOrEqual(0);
});

test("lists the location with its score and how often each assistant named it", async ({
  page,
}) => {
  await signIn(page, account);
  const row = page.getByRole("link", { name: /Joe's Pizza/ }).filter({ hasText: "Raleigh, NC" });
  await expect(row.first()).toBeVisible();
  // A rate for an assistant, as a percentage.
  await expect(page.locator(".rate-cell").first()).toHaveText(/^\d+%$/);
  await expect(page.getByText("1 of 3 locations")).toBeVisible();

  // Above the list, three tiles count across every location. With one location none says at
  // how many.
  const tiles = page.getByRole("region", { name: "Across every location" });
  await expect(tileOf(tiles, "Waiting for your yes")).toHaveText(
    /^Waiting for your yes(0Nothing waiting|\d+)$/,
  );
  await expect(tileOf(tiles, "Alerts")).toHaveText("Alerts0No alerts");
  // The scan just run makes the next one a whole interval away: on a date or a weekday.
  await expect(tileOf(tiles, "Next scan")).toHaveText(
    /^Next scan(Mon|Tue|Wed|Thu|Fri|Sat|Sun|[A-Z][a-z]{2} \d{1,2})every location, (daily|weekly|every \d+ days)$/,
  );
  await expect(tiles).not.toContainText("at 1 location");
});

test("shows a dash in a tile until what it adds up has loaded", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/actions/waiting", async (route) => {
    await held;
    await route.continue();
  });
  await signIn(page, account);
  const waiting = tileOf(
    page.getByRole("region", { name: "Across every location" }),
    "Waiting for your yes",
  );
  await expect(waiting).toHaveText("Waiting for your yes—");
  release();
  await expect(waiting).not.toContainText("—");
});

test("moves between the tabs by click, by arrow key and by address", async ({ page }) => {
  const prompt = await withNamedAnswer(account, locationId);
  await signIn(page, account, locationPath);
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByRole("heading", { name: "What to do next" })).toBeVisible();

  await page.getByRole("tab", { name: "Sources" }).click();
  await expect(page).toHaveURL(/tab=sources/);
  await expect(panel.getByRole("heading", { name: "Where the answers come from" })).toBeVisible();
  // Each cited site says its kind. The sample's sites are on no list, and the legend says so.
  await expect(panel.getByRole("definition")).toHaveText([
    "We don't know what kind of site this is. Open its page to see whether you can be listed.",
  ]);
  // The legend says "Kind not known" once; the rest are the table's Kind cells.
  expect(await panel.getByText("Kind not known", { exact: true }).count()).toBeGreaterThan(1);

  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: /Website/ })).toHaveAttribute("aria-selected", "true");
  await expect(panel.getByRole("heading", { name: "Your website" })).toBeVisible();

  await page.goto(`${locationPath}?tab=answers`);
  await expect(panel.getByRole("heading", { name: "What the answers said" })).toBeVisible();
  // The business's name is marked wherever an answer says it, as in the answer made to name it.
  const named = panel
    .getByRole("figure")
    .filter({ hasText: /^ChatGPT/ })
    .filter({ hasText: prompt })
    .filter({ has: page.getByText("Named", { exact: true }) });
  await expect(named.locator("mark")).toHaveText(["Joe's Pizza"]);
});

test("filters the answers by surface and by whether they named the business", async ({ page }) => {
  await signIn(page, account, `${locationPath}?tab=answers`);
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByText(/^The latest answer to each prompt and keyword/)).toBeVisible();
  const chips = panel.getByRole("group", { name: "Show" });
  const all = chips.getByRole("button", { name: "All" });
  const answers = panel.getByRole("figure");
  const tagged = (tag: string) => answers.getByText(tag, { exact: true });
  await expect(all).toHaveAttribute("aria-pressed", "true");
  const total = await answers.count();
  expect(total).toBeGreaterThan(1);

  // Named and Not named split the answers between them.
  await chips.getByRole("button", { name: "Named", exact: true }).click();
  await expect(all).toHaveAttribute("aria-pressed", "false");
  await expect(tagged("Not named")).toHaveCount(0);
  const named = await answers.count();
  await expect(tagged("Named")).toHaveCount(named);
  await chips.getByRole("button", { name: "Not named" }).click();
  await expect(tagged("Named")).toHaveCount(0);
  await expect(answers).toHaveCount(total - named);

  // A surface on its own narrows them, and each answer left is that surface's.
  await all.click();
  const surface = chips.getByRole("button").nth(1);
  const label = (await surface.textContent()) ?? "";
  await surface.click();
  await expect(surface).toHaveAttribute("aria-pressed", "true");
  await expect(answers.filter({ hasNotText: new RegExp(`^${label}`) })).toHaveCount(0);
  const onSurface = await answers.count();
  expect(onSurface).toBeGreaterThan(0);
  expect(onSurface).toBeLessThan(total);

  // With Not named beside it, only that surface's answers that didn't name the business are left.
  await chips.getByRole("button", { name: "Not named" }).click();
  await expect(surface).toHaveAttribute("aria-pressed", "true");
  await expect(tagged("Named")).toHaveCount(0);
  await expect(answers.filter({ hasNotText: new RegExp(`^${label}`) })).toHaveCount(0);

  await all.click();
  await expect(answers).toHaveCount(total);
  // Every answer keeps the pages it cited.
  await expect(panel.getByText(/^Sources:/).first()).toBeVisible();
});

test("counts the active prompts and the failed site checks on their tabs", async ({ page }) => {
  const locationId = locationPath.replace("/locations/", "");
  await withUncheckedDetails(account, locationId);
  // A keyword is searched on Google, not asked of the assistants, so it is not a prompt counted.
  await api(account, "POST", `/locations/${locationId}/queries`, {
    kind: "search_keyword",
    text: "pizza near me",
  });
  await signIn(page, account, locationPath);
  const tabs = page.getByRole("tablist");
  await expect(
    tabs.getByRole("tab", { name: /Prompts/ }).getByText("3", { exact: true }),
  ).toBeVisible();
  // One of the seven checks failed: the structured details.
  await expect(
    tabs.getByRole("tab", { name: /Website/ }).getByText("1", { exact: true }),
  ).toBeVisible();
  // A tab with nothing to count carries no number.
  await expect(tabs.getByRole("tab", { name: "Sources" })).toHaveText("Sources");

  // A retired prompt is no longer asked, so it no longer counts.
  await tabs.getByRole("tab", { name: /Prompts/ }).click();
  await page.getByRole("button", { name: 'Retire "Who makes the best pizza in Raleigh?"' }).click();
  await expect(
    tabs.getByRole("tab", { name: /Prompts/ }).getByText("2", { exact: true }),
  ).toBeVisible();
});

test("adds a prompt, refuses one that says nothing, and retires and restores one", async ({
  page,
}) => {
  await signIn(page, account, `${locationPath}?tab=prompts`);
  const field = page.getByPlaceholder(/What would a customer ask/);

  await field.fill("??");
  await page.getByRole("button", { name: "Add prompt" }).click();
  await expect(page.getByText("Use at least three letters")).toBeVisible();

  await field.fill("Who delivers pizza in Raleigh?");
  await page.getByRole("button", { name: "Add prompt" }).click();
  await expect(page.getByText("“Who delivers pizza in Raleigh?”")).toBeVisible();
  await expect(page.getByText("4 of 10 used")).toBeVisible();

  await page.getByRole("button", { name: 'Retire "Who delivers pizza in Raleigh?"' }).click();
  await expect(page.getByText("“Who delivers pizza in Raleigh?”")).toBeHidden();

  await page.getByRole("tab", { name: "Settings" }).click();
  const inactive = page.getByRole("region", { name: "Inactive prompts and keywords" });
  await expect(inactive).toBeVisible();
  await expect(inactive).not.toContainText("Google keyword");
  await expect(inactive).not.toContainText("A larger plan");
  await inactive.getByRole("button", { name: 'Restore "Who delivers pizza in Raleigh?"' }).click();
  await page.getByRole("tab", { name: /Prompts/ }).click();
  await expect(page.getByText("“Who delivers pizza in Raleigh?”")).toBeVisible();
});

test("says a location with every prompt retired is not scanned, and how to start again", async ({
  page,
}) => {
  await api(account, "POST", `/locations/${locationId}/queries`, {
    kind: "search_keyword",
    text: "pizza near me",
  });
  const { queries } = await api<{ queries: { id: string }[] }>(
    account,
    "GET",
    `/locations/${locationId}`,
  );
  for (const query of queries) {
    await api(account, "PATCH", `/queries/${query.id}`, { is_active: false });
  }

  await signIn(page, account);
  const row = page.getByRole("link", { name: /Joe's Pizza/ }).filter({ hasText: "Raleigh, NC" });
  await expect(row.first()).toContainText("nothing to scan · scanned");

  await page.goto(locationPath);
  const meta = page.locator(".loc-meta");
  await expect(meta).toContainText("Not being scanned: no prompt or keyword is active");
  await expect(meta).not.toContainText(/Scanned (daily|weekly|every)/);
  const stopped = page.getByRole("status").filter({ hasText: "Scanning has stopped" });
  await expect(stopped).toContainText("The figures below are from the last scan, on");

  await stopped.getByRole("button", { name: "Restore a prompt or keyword" }).click();
  const inactive = page.getByRole("region", { name: "Inactive prompts and keywords" });
  await expect(inactive.getByRole("listitem").filter({ hasText: "pizza near me" })).toContainText(
    "Google keyword",
  );
  await page
    .getByRole("button", { name: 'Restore "Who makes the best pizza in Raleigh?"' })
    .click();
  await page.getByRole("tab", { name: "Overview" }).click();
  await expect(meta).toContainText(/Scanned (daily|weekly|every)/);
  await expect(page.getByText("Scanning has stopped")).toBeHidden();
});

test("checks a location's details beside each field, and saves them tidied", async ({ page }) => {
  await signIn(page, account, `${locationPath}?tab=settings`);
  const phone = page.getByLabel("Phone");

  await phone.fill("555-0100");
  await page.getByLabel("Postal code").fill("2760");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Enter a full phone number, with the area code")).toBeVisible();
  await expect(page.getByText("Enter a 5-digit ZIP code")).toBeVisible();
  await expect(page.getByText("Saved.")).toBeHidden();

  // A whole number is set out the way it is written once the field is left.
  await phone.fill("9195550100");
  await phone.blur();
  await expect(phone).toHaveValue("(919) 555-0100");
  await page.getByLabel("Postal code").fill("27601");
  await page.getByLabel("Website").fill("joespizza.example");
  await page.getByLabel("What we do").fill("  Wood-fired pizza, family-run since 1998.  ");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();

  await page.reload();
  await expect(phone).toHaveValue("(919) 555-0100");
  await expect(page.getByLabel("Website")).toHaveValue("https://joespizza.example");
  await expect(page.getByLabel("What we do")).toHaveValue(
    "Wood-fired pizza, family-run since 1998.",
  );
  // How often it is scanned is the plan's to say: the page states it and offers no setting.
  await expect(page.getByRole("group", { name: "Scheduled scans" })).toHaveCount(0);
});

test("deletes the location only once its dialog says everything that goes and is answered", async ({
  page,
}) => {
  await signIn(page, account, `${locationPath}?tab=settings`);
  const card = page.getByRole("region", { name: "Delete this location" });
  // The card says what goes, in the dialog's own first sentence.
  await expect(card).toContainText(
    "This removes the location and everything recorded for it: its prompts and keywords, every scan, its alerts, tasks and drafts, its actions and their history, the pages Nearcited hosts for it, the visits and fetches counted for it, and its customer contacts.",
  );

  const dialog = await backsOut(
    page,
    card.getByRole("button", { name: "Delete location" }),
    "Delete Joe's Pizza?",
    "This removes the location and everything recorded for it: its prompts and keywords, every scan, its alerts, tasks and drafts, its actions and their history, the pages Nearcited hosts for it, the visits and fetches counted for it, and its customer contacts. Its answer subdomain and receipt address stop working. A page already published on your own site stays there. This can't be undone.",
  );
  // Backing out deleted nothing.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Joe's Pizza", level: 1 })).toBeVisible();

  await card.getByRole("button", { name: "Delete location" }).click();
  await dialog.getByRole("button", { name: "Delete location" }).click();
  await expect(page.getByText("No locations yet")).toBeVisible();
  // With no locations there is nothing to count across them.
  await expect(page.getByRole("region", { name: "Across every location" })).toHaveCount(0);
  const left = await api<unknown[]>(account, "GET", `/organizations/${organizationId}/locations`);
  expect(left).toHaveLength(0);
});

test("adds a Google listing in Settings without a review task and turns requests on", async ({
  page,
}) => {
  await allowReviewRequests(organizationId, locationId);
  const detail = await api<{ tasks: { listing: { site: string } | null }[] }>(
    account,
    "GET",
    `/locations/${locationId}`,
  );
  expect(detail.tasks.some((task) => task.listing?.site === "google.com")).toBe(false);
  await signIn(page, account, `${locationPath}?tab=settings`);
  const card = page.getByRole("region", { name: "Review requests", exact: true });
  const site = card.getByLabel("Review site");
  await expect(site.locator("option")).toHaveText(["BBB", "Google", "Trustpilot"]);
  await site.selectOption("bbb.org");
  await card.getByLabel("Your listing on bbb.org").fill("https://www.bbb.org/us/nc/raleigh");
  await card.getByRole("button", { name: "Save the listing" }).click();
  await expect(card.getByText(/Use the full address of your business profile/)).toBeVisible();
  await site.selectOption("google.com");
  await expect(card.getByLabel("Your review link from Google")).toHaveValue("");
  await card
    .getByLabel("Your review link from Google")
    .fill("https://g.page/r/CZx1AbCdEfGhEAE/review");
  await card.getByRole("button", { name: "Save the link" }).click();
  await expect(card.getByLabel("Site to ask for")).toHaveValue("google.com");
  await card.getByRole("checkbox").check();
  await card.getByRole("button", { name: "Approve the wording and turn on" }).click();
  await expect(card.getByText("On", { exact: true })).toBeVisible();
});

test("keeps the listing editor out of the operator's read-only Settings", async ({ page }) => {
  await allowReviewRequests(organizationId, locationId);
  const operator = await createAccount();
  await api(operator, "POST", "/organizations", { name: "The operator's own" });
  await grantRole(operator, "operator");
  await signIn(page, operator, `/operator/o/${organizationId}${locationPath}?tab=settings`);

  const card = page.getByRole("region", { name: "Review requests", exact: true });
  await expect(card.getByText(/Add a listing for this location/)).toBeVisible();
  await expect(card.getByLabel("Review site")).toHaveCount(0);
});

test("asks for the time zone before offering the listing editor", async ({ page }) => {
  await allowReviewRequests(organizationId, locationId, null);
  await signIn(page, account, `${locationPath}?tab=settings`);

  const card = page.getByRole("region", { name: "Review requests", exact: true });
  await expect(card.getByText(/Set this location's time zone above first/)).toBeVisible();
  await expect(card.getByLabel("Review site")).toHaveCount(0);
});

test("aligns the sample banner with the logo", async ({ page }) => {
  await signIn(page, account, locationPath);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 880 });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      const logo = await page.getByRole("link", { name: "Nearcited, all locations" }).boundingBox();
      const start = await page.locator(".sample-banner").evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element.querySelector("span") ?? element);
        return range.getBoundingClientRect().left;
      });
      expect(start).toBeCloseTo(logo?.x ?? -1, 0);
    }
  }
});

test("turns review requests off only once their dialog is answered", async ({ page }) => {
  await withReviewRequests(account, organizationId, locationId);
  await signIn(page, account, `${locationPath}?tab=settings`);
  const card = page.getByRole("region", { name: "Review requests", exact: true });
  await expect(card.getByText("On", { exact: true })).toBeVisible();

  await backsOut(
    page,
    card.getByRole("button", { name: "Turn off" }),
    "Turn off review requests for this location?",
    "Its receipt address stops working.",
  );
  // Backing out left them on.
  await page.reload();
  await expect(card.getByText("On", { exact: true })).toBeVisible();
  await expect(card.getByRole("button", { name: "Copy the address" })).toBeVisible();

  await card.getByRole("button", { name: "Turn off" }).click();
  await page
    .getByRole("dialog", { name: "Turn off review requests for this location?" })
    .getByRole("button", { name: "Turn off" })
    .click();
  await expect(card.getByRole("button", { name: "Copy the address" })).toHaveCount(0);
  await expect(card.getByText("On", { exact: true })).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Turn off" })).toHaveCount(0);
});

test("puts the score first, and reads the website's counts once for the Overview and the Website tab", async ({
  page,
}) => {
  const locationId = locationPath.replace("/locations/", "");
  // What the line on the site reported, on a plan that counts visits.
  await withCounted(locationId, [{ ago: 1, assistant: "chatgpt", path: "/menu", count: 6 }]);
  const asked = { visits: 0, fetches: 0 };
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith(`/locations/${locationId}/visits`)) asked.visits += 1;
    if (path.endsWith(`/locations/${locationId}/fetches`)) asked.fetches += 1;
  });
  await signIn(page, account, locationPath);
  const panel = page.getByRole("tabpanel");

  await expect(panel.getByRole("img", { name: /^Visibility \d+(\.\d+)? of 100$/ })).toBeVisible();
  await expect(panel.getByText(/^Latest scan · ChatGPT/)).toBeVisible();
  await expect(panel.getByText(/Ticks are kept in this browser\.$/)).toBeVisible();

  const website = panel.getByRole("region", { name: "From your website" });
  await expect(website).toContainText(
    "At least 6 visits from assistants in the last 30 days, counted by the line on your site",
  );
  expect(asked).toEqual({ visits: 1, fetches: 1 });

  await website.getByRole("button", { name: "Open the Website tab" }).click();
  await expect(page.getByRole("tab", { name: /Website/ })).toHaveAttribute("aria-selected", "true");
  const visits = panel.getByRole("region", { name: "Visits from assistants" });
  await expect(visits.getByRole("heading", { name: "From the line on your site" })).toBeVisible();
  await expect(visits).toContainText("6 visits in the last 30 days");
  // The Website tab read the counts the Overview had already fetched, and asks for nothing more
  // once it has settled.
  await page.waitForLoadState("networkidle");
  expect(asked).toEqual({ visits: 1, fetches: 1 });
});

test("ticks a step of the plan off, and remembers it in this browser", async ({ page }) => {
  await signIn(page, account, locationPath);
  await expect(page.getByText(/^0 of \d+ done$/)).toBeVisible();
  await page
    .getByRole("button", { name: /^Mark ".*" as done$/ })
    .first()
    .click();
  await expect(page.getByText(/^1 of \d+ done$/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/^1 of \d+ done$/)).toBeVisible();
});

test("marks a task done, keeps that with the location, and takes it back", async ({ page }) => {
  await withUnnamedSource(locationPath.replace("/locations/", ""), "yelp.com");
  await signIn(page, account, locationPath);
  const task = page
    .getByRole("listitem")
    .filter({ hasText: "Claim and complete your listing on yelp.com" });
  await expect(task).toBeVisible();
  await expect(task.getByText("Review site · forbids asking")).toBeVisible();

  await task.getByRole("button", { name: "Mark done" }).click();
  await expect(task.getByText(/^Marked done /)).toContainText("Since: too early to say.");

  // It is kept with the location, not in this browser.
  await page.reload();
  await expect(task.getByText(/^Marked done /)).toBeVisible();
  await task.getByRole("button", { name: "Undo" }).click();
  await expect(task.getByText(/^Marked done /)).toHaveCount(0);
  await expect(task.getByRole("button", { name: "Mark done" })).toBeVisible();
});

test("shows a drop on the Overview and in the list, and takes it off when dismissed", async ({
  page,
}) => {
  const prompt = await withDrop(account, locationPath.replace("/locations/", ""));
  await signIn(page, account);
  const row = page.getByRole("link", { name: /Joe's Pizza/ }).filter({ hasText: "1 alert" });
  await expect(row).toBeVisible();
  await expect(
    tileOf(page.getByRole("region", { name: "Across every location" }), "Alerts"),
  ).toHaveText("Alerts1");

  await row.click();
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByRole("heading", { name: "Alerts" })).toBeVisible();
  const alert = panel
    .getByRole("listitem")
    .filter({ hasText: `No longer named for "${prompt}" on ChatGPT` });
  // It says what was counted, and nothing about what to do.
  await expect(alert).toContainText(
    "It was named in 4 of the 4 checks before that and in none of the 3 since.",
  );

  await alert.getByRole("button", { name: /^Dismiss/ }).click();
  await expect(alert).toHaveCount(0);
  // It is kept with the location, not in this browser.
  await page.reload();
  await expect(panel.getByRole("heading", { name: "What to do next" })).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Alerts" })).toHaveCount(0);
});

test("shows a business named for the first time, and leads to the answers that named it", async ({
  page,
}) => {
  await withNewBusiness(locationPath.replace("/locations/", ""), "Corner Slice Co");
  await signIn(page, account, locationPath);
  const panel = page.getByRole("tabpanel");
  const alert = panel
    .getByRole("listitem")
    .filter({ hasText: "Corner Slice Co is named for the first time" });
  await expect(alert).toContainText(
    'Named in 4 answers across 2 of the last 3 scans, and in no answer before. It was named for "Who makes the best pizza in Raleigh?" on ChatGPT and Claude.',
  );

  await alert.getByRole("button", { name: /Read the answers/ }).click();
  await expect(page).toHaveURL(/tab=answers/);
  await expect(panel.getByRole("heading", { name: "What the answers said" })).toBeVisible();
});

test("shows a phone number the answers give that is not on file, and lets a member say it is theirs", async ({
  page,
}) => {
  await withOtherNumber(locationPath.replace("/locations/", ""));
  await signIn(page, account, locationPath);
  const panel = page.getByRole("tabpanel");
  const alert = panel
    .getByRole("listitem")
    .filter({ hasText: "The answers give a different phone number: (919) 555-0199" });
  await expect(alert).toContainText("The number on file is (919) 555-0100.");

  await alert.getByRole("button", { name: /^This number is ours/ }).click();
  await expect(alert).toHaveCount(0);
  await page.reload();
  await expect(panel.getByRole("heading", { name: "What to do next" })).toBeVisible();
  await expect(panel.getByText("different phone number")).toHaveCount(0);
});

test("offers the structured details to paste where the page has none, and copies them", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await withUncheckedDetails(account, locationPath.replace("/locations/", ""));
  await signIn(page, account, `${locationPath}?tab=website`);
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByText("Your home page has no structured business details")).toBeVisible();
  // It says where it goes, and what is not on file to put in it.
  await expect(panel.getByText(/Paste it into the HTML of joespizza\.example/)).toBeVisible();
  await expect(
    panel.getByText(
      "Not on file, so not in the block: street address, postal code and phone number.",
    ),
  ).toBeVisible();

  await panel.getByRole("button", { name: "Copy the block" }).click();
  await expect(panel.getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/^<script type="application\/ld\+json">/);
  expect(JSON.parse(copied.slice(copied.indexOf("{"), copied.lastIndexOf("}") + 1))).toEqual({
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    name: "Joe's Pizza",
    url: "https://joespizza.example",
    address: {
      "@type": "PostalAddress",
      addressLocality: "Raleigh",
      addressRegion: "NC",
      addressCountry: "US",
    },
  });

  // The block can be read before it is copied, and the missing details lead to Settings.
  await panel.getByText("See the block").click();
  // The tab holds another thing to paste, the line that counts visits, so the block is named.
  await expect(panel.locator("pre").filter({ hasText: "application/ld+json" })).toContainText(
    '"@type": "LocalBusiness"',
  );
  await panel.getByRole("button", { name: "Add them in Settings" }).click();
  await expect(page).toHaveURL(/tab=settings/);

  // The plan's website step offers the same block.
  await page.getByRole("tab", { name: "Overview" }).click();
  const step = panel.getByRole("listitem").filter({ hasText: "Your website is not being cited" });
  await expect(step.getByRole("button", { name: "Copy the block" })).toBeVisible();
});

test("marks the structured details as pasted, keeps that with the location, and takes it back", async ({
  page,
}) => {
  await withUncheckedDetails(account, locationPath.replace("/locations/", ""));
  await signIn(page, account, `${locationPath}?tab=website`);
  const card = page.getByRole("tabpanel").locator(".paste-block");
  await expect(card.getByText("Once it is on the page, mark it done.")).toBeVisible();

  await card.getByRole("button", { name: "Mark done" }).click();
  const marked = card.getByText(/^Marked done /);
  // No scan has looked since, and it does not pretend one has.
  await expect(marked).toContainText("The next scan will look for it.");
  await expect(marked).toContainText("Before: 0 of 6 answers cited your website.");
  await expect(marked).toContainText("Since: too early to say. No answer has come in yet.");

  // It is kept with the location, not in this browser.
  await page.reload();
  await expect(marked).toBeVisible();
  await card.getByRole("button", { name: "Undo" }).click();
  await expect(marked).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Mark done" })).toBeVisible();
});

/**
 * The space above each label in the Business details form, from the last thing that shows above
 * it in its column: the field's input, or its hint where it has one. An empty line under a field
 * is space too, since it shows nothing.
 */
async function spaceAboveLabels(page: Page): Promise<{ label: string; space: number }[]> {
  const fields = page
    .locator("form", { has: page.getByRole("heading", { name: "Business details" }) })
    .locator(".set-fields > .field");
  await expect(fields.getByLabel("What we do")).toBeVisible();
  const boxes = await fields.evaluateAll((elements) =>
    elements.map((field) => {
      const label = field.querySelector("label") as HTMLElement;
      const note = field.querySelector(".field-note") as HTMLElement;
      let bottom = (field.querySelector("input, textarea") as HTMLElement).getBoundingClientRect()
        .bottom;
      if (note.textContent) {
        const text = document.createRange();
        text.selectNodeContents(note);
        bottom = Math.max(...[...text.getClientRects()].map((line) => line.bottom));
      }
      const { left, right } = field.getBoundingClientRect();
      const top = label.getBoundingClientRect().top;
      return { label: label.firstChild?.textContent ?? "", top, left, right, bottom };
    }),
  );
  return boxes.flatMap((box) => {
    const above = boxes.filter(
      (other) => other.top < box.top - 1 && other.left < box.right && other.right > box.left,
    );
    if (above.length === 0) return [];
    const nearest = Math.max(...above.map((other) => other.top));
    const lowest = Math.max(
      ...above.filter((other) => other.top > nearest - 1).map((other) => other.bottom),
    );
    return [{ label: box.label, space: box.top - lowest }];
  });
}

async function sameSpaceAboveLabels(page: Page): Promise<void> {
  await signIn(page, account, `${locationPath}?tab=settings`);
  const spaces = await spaceAboveLabels(page);
  // Two of the labels sit under a hint (issue #458): "What we do" under the time zone's, at any
  // width, and the one after the country code under its own.
  expect(spaces.map(({ label }) => label)).toContain("What we do");
  const first = spaces[0]?.space ?? 0;
  for (const { label, space } of spaces) {
    expect(Math.abs(space - first), `the space above ${label}`).toBeLessThanOrEqual(1);
  }
}

test("keeps the same space above every label in the details form, under a hint or not", async ({
  page,
}) => {
  await sameSpaceAboveLabels(page);
});

test("keeps the same space above every label in the details form at a width with room for three", async ({
  page,
}) => {
  // About 900 to 1020px wide, with the side column wrapped below, the form has room for three
  // columns. A hint there would make its whole row taller, and push the labels under the fields
  // beside it down.
  await page.setViewportSize({ width: 1000, height: 900 });
  await sameSpaceAboveLabels(page);
});

test("keeps the same space above every label in the details form on a phone @phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await sameSpaceAboveLabels(page);
});

test("opens the menu on a phone, and stacks the tables @phone", async ({ page }) => {
  await signIn(page, account);
  // The app bar is folded away behind a button, and its menus open stacked inside it.
  const switcher = page.getByRole("button", { name: /All locations/ });
  await expect(switcher).toBeHidden();
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "Account menu" }).click();
  await expect(page.getByRole("link", { name: "Account settings" })).toBeVisible();
  await switcher.click();
  await page.getByRole("navigation", { name: "Locations" }).getByText("Joe's Pizza").click();

  // Going somewhere closes it again, and nothing scrolls sideways.
  await expect(page.getByRole("heading", { name: "Joe's Pizza", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Menu" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await expect(page.getByRole("link", { name: "Account settings" })).toBeHidden();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("keeps a quoted answer with a long address inside its card on a phone @phone", async ({
  page,
}) => {
  // ChatGPT's answers carry addresses with no break in them (issue #454). The sample data has
  // none, so one answer's excerpt is given one as the API sends it. At 390px, the width it was
  // seen at, the quote spills far enough past its card to widen the page.
  await page.setViewportSize({ width: 390, height: 844 });
  const address =
    "https://www.example.com/professionals/real-estate-agent-reviews/raleigh-nc-pizza-restaurants-ranked?utm_source=openai";
  await page.route(`**/api/locations/${locationId}`, async (route) => {
    const response = await route.fetch();
    const detail = await response.json();
    const [result] = detail.latest_scan.results;
    result.answer_excerpt = `People in Raleigh point to Joe's Pizza (${address}).`;
    await route.fulfill({ response, json: detail });
  });
  await signIn(page, account, `${locationPath}?tab=answers`);
  const quote = page.getByRole("tabpanel").locator(".quote-text").filter({ hasText: address });
  await expect(quote).toBeVisible();

  // The quote breaks the address to fit its card, so neither it nor the page scrolls sideways.
  const spill = await quote.evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(spill).toBeLessThanOrEqual(0);
  // On a phone the window's own width grows with what it holds, so the page is measured against
  // the screen's width, which does not.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("pauses what a smaller plan does not cover, deletes nothing, and lets the owner swap", async ({
  page,
}, testInfo) => {
  const owner = await createAccount();
  const { organization, location } = await withScannedLocation(owner, "Shrinking Pizza Group");
  const second = await api<{ id: string }>(
    owner,
    "POST",
    `/organizations/${organization.id}/locations`,
    { name: "Joe's Pizza Durham", city: "Durham", region: "NC" },
  );
  // The subscription ends: the organization is back on the free plan, which covers one location
  // and two prompts.
  await onPlan(organization.id, "free");

  // In the list the paused location says so, and keeps its next step.
  await signIn(page, owner);
  const pausedRow = page.getByRole("link", { name: /Joe's Pizza Durham/ });
  await expect(pausedRow).toContainText("Paused");
  await expect(pausedRow).toContainText("Not scanned while paused");
  await expect(pausedRow).toContainText("Waiting for first scan");
  // The next scan takes one of the two: the paused one counts among them.
  await expect(
    tileOf(page.getByRole("region", { name: "Across every location" }), "Next scan"),
  ).toContainText(/1 of 2 locations, /);
  await page.screenshot({ path: testInfo.outputPath("paused-row.png"), fullPage: true });

  await page.goto(`/locations/${second.id}`);
  const notice = page.getByRole("status").filter({ hasText: "This location is paused" });
  await expect(notice).toContainText("Your plan covers 1 location");
  await expect(page.getByRole("button", { name: "Run scan" })).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath("paused.png") });

  // The first location kept its results, and its third prompt was set aside, not removed.
  await page.goto(`/locations/${location.id}`);
  await expect(page.getByText("/ 100")).toBeVisible();
  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.getByText("set aside by your plan")).toHaveCount(1);

  // Swap: scan the second location in place of the first.
  await page.goto(`/locations/${second.id}`);
  await notice.getByRole("button", { name: "Scan this one instead of Joe's Pizza" }).click();
  await expect(notice).toBeHidden();
  await page.goto(`/locations/${location.id}`);
  await expect(notice).toBeVisible();
});

/** One of the Locations page's tiles, found by what it counts. */
function tileOf(tiles: Locator, label: string): Locator {
  return tiles.locator("div").filter({ has: tiles.page().getByText(label, { exact: true }) });
}
