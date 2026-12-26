import { expect, test } from "@playwright/test";
import {
  allowReviewRequests,
  api,
  createAccount,
  grantRole,
  onPlan,
  recordUsage,
  signIn,
  withScannedLocation,
} from "../support/account";

test("shows the operator every organization, and lets them read a customer's account without changing it", async ({
  page,
}) => {
  const customerName = `Customer ${Date.now()}`;
  const customer = await createAccount();
  const { location } = await withScannedLocation(customer, customerName);

  const operator = await createAccount();
  await api(operator, "POST", "/organizations", { name: "The operator's own" });
  await grantRole(operator, "operator");
  await signIn(page, operator);

  // The link is in the app bar, and the page lists the customer among everyone.
  await page.getByRole("link", { name: "Operator", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Operator", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Needs attention" })).toBeVisible();
  await expect(page.getByText("Deployed commit")).toBeVisible();
  // The customer is among the accounts, with how far they have got; the funnel counts them.
  await expect(page.getByRole("heading", { name: "Accounts" })).toBeVisible();
  const account = page.locator("div.gtable-row", { hasText: customer.email });
  await expect(account).toContainText(customerName);
  await expect(account).toContainText("Scanned in the last 7 days");
  await expect(page.getByRole("heading", { name: "Audits" })).toBeVisible();
  // The customer also appears under "Needs attention", so the row is found in the table.
  // A row of the organizations table is a link; an account's row, which also names it, is not.
  const row = page.locator("a.gtable-row", { hasText: customerName });
  await expect(row).toContainText("1 of");
  await expect(row).toContainText("Succeeded");

  // Reading through: the customer's app bar and pages, under a bar that says whose they are.
  await row.click();
  await expect(page.getByRole("status").filter({ hasText: "as the operator" })).toContainText(
    customerName,
  );
  await expect(page.getByRole("button", { name: /All locations/ })).toContainText(customerName);
  await expect(page.getByRole("button", { name: "Add location" })).toBeHidden();
  await page
    .getByRole("link", { name: /Joe's Pizza/ })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`/operator/o/[0-9a-f-]+/locations/${location.id}`));
  await expect(page.getByRole("heading", { name: "Joe's Pizza", level: 1 })).toBeVisible();
  await expect(page.getByText("/ 100")).toBeVisible();

  // Nothing that changes anything is offered.
  await expect(page.getByRole("button", { name: "Run scan" })).toBeHidden();
  await page.getByRole("tab", { name: /Prompts/ }).click();
  await expect(page.getByText("“Who makes the best pizza in Raleigh?”")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Retire/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add prompt" })).toBeHidden();
  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.getByLabel("Business name")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save changes" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Delete location" })).toBeHidden();
  // Their connections are read, and nothing is offered to connect, even greyed out.
  await page.getByRole("link", { name: /^Connections/ }).click();
  await expect(page.getByRole("heading", { name: "Connections", level: 1 })).toBeVisible();
  await expect(page.getByText("Nothing is connected.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Connect/ })).toHaveCount(0);
  await expect(page.getByText("Only the organization's owner or an admin")).toHaveCount(0);

  // And back out to the operator's own account.
  await page.getByRole("link", { name: "Back to the operator view" }).click();
  await expect(page.getByRole("heading", { name: "Operator", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: /All locations/ })).toContainText(
    "The operator's own",
  );
});

test("reviews business evidence in the operator view and shows only status to the owner", async ({
  page,
}) => {
  const customer = await createAccount();
  const { organization, location } = await withScannedLocation(customer);
  await allowReviewRequests(organization.id, location.id);
  await api(customer, "PUT", `/locations/${location.id}/listings/google.com`, {
    url: "https://g.page/r/joes-pizza/review",
  });
  const operator = await createAccount();
  await api(operator, "POST", "/organizations", { name: "Review desk" });
  await grantRole(operator, "operator");
  await signIn(page, operator, `/operator/o/${organization.id}/locations/${location.id}`);
  await page.getByRole("tab", { name: "Settings" }).click();
  const panel = page.getByRole("region", { name: "Business verification" });
  await expect(panel).toContainText("Needs manual review");
  const business_ref = `NC-${crypto.randomUUID()}`;
  await panel.getByLabel("Business reference").fill(business_ref);
  await panel.getByLabel("Decision").selectOption("verify");
  await panel.getByLabel("Legal name", { exact: true }).fill("Example Pizza LLC");
  await panel.getByLabel("Authorized postal address").fill("1 Example Road, Raleigh NC 27601");
  await panel.getByLabel("Business email").fill("office@example.com");
  await panel.getByLabel("Reply email").fill("reply@example.com");
  await panel.getByLabel("Proof of control").selectOption("listing");
  for (const box of await panel.getByRole("checkbox").all()) await box.check();
  await panel.getByRole("button", { name: "Review decision" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Record decision" }).click();
  await expect(panel.getByRole("status")).toHaveText("Verified");
  const ownerPage = await page.context().newPage();
  await signIn(ownerPage, customer, `/locations/${location.id}`);
  await ownerPage.getByRole("tab", { name: "Settings" }).click();
  const ownerPanel = ownerPage.getByRole("region", { name: "Business verification" });
  await expect(ownerPanel.getByRole("status")).toHaveText("Verified");
  await expect(ownerPanel.getByLabel("Business reference")).toHaveCount(0);
  await expect(ownerPanel).toContainText("Delivery remains disabled");
  const setup = ownerPage.getByRole("region", { name: "Automated review setup" });
  await setup.getByLabel("Verified reply email").fill("reply@example.com");
  await setup.getByLabel("Postal address for display").fill("1 Example Road, Raleigh NC 27601");
  await setup.getByRole("button", { name: "Check contact details" }).click();
  await expect(setup).toContainText("https://g.page/r/joes-pizza/review");
  await setup.getByRole("button", { name: "Confirm Google destination" }).click();
  await expect(setup).toContainText("Merchant agreement");
  await ownerPage.reload();
  await ownerPage.getByRole("tab", { name: "Settings" }).click();
  await setup.getByRole("button", { name: "Review acceptance" }).click();
  await ownerPage.getByRole("dialog").getByRole("button", { name: "Accept agreement" }).click();
  await expect(setup).toContainText("Consent page");
  // The same words the consent page and the emails use.
  await expect(setup).toContainText("approves your request, we send you one email");
  await expect(setup).toContainText("we delete it when the request is sent, cancelled or expires");
  await expect(setup).toContainText("I can cancel before it is sent.");
  await expect(setup).toContainText("Nearcited sent this review solicitation");
  await expect(setup).toContainText("Unsubscribe from review requests");
  await expect(setup).toContainText("Verification email");
  await expect(setup).toContainText("Would you review");
  await expect(setup).toContainText("reviews@nearcited.com");
  await expect(setup).toContainText("honest feedback, positive or negative");
  await expect(setup).toContainText("Privacy: ");
  await expect(setup).not.toContainText("Stop all marketing");
  await expect(setup).toContainText("reply@example.com");
  await setup.getByRole("button", { name: "Approve previews" }).click();
  await expect(setup).toContainText("Your Nearcited verification code is 482615");
  await setup.getByLabel("Sample code").fill("482615");
  await setup.getByRole("button", { name: "Run synthetic test" }).click();
  await expect(setup).toContainText("Activation pending");
  await expect(setup).toContainText("Nothing was sent.");
  await setup.getByText("View the simulated inbox").click();
  await expect(setup).toContainText("reviews@nearcited.com");
  await expect(setup).toContainText("1 Example Road, Raleigh NC 27601");
  const requests = ownerPage.getByRole("region", { name: "Review requests", exact: true });
  await requests.getByRole("checkbox").check();
  await requests.getByRole("button", { name: "Approve the wording and turn on" }).click();
  await expect(ownerPanel.getByRole("status")).toHaveText("Needs manual review");
  await expect(setup).toHaveCount(0);
  await ownerPage.getByRole("tab", { name: "Overview" }).click();
  const notice = ownerPage.getByRole("region", { name: "Review request renewal" });
  await expect(notice).toContainText("Business details need review");
  await expect(notice).toContainText("reply mailbox");
  await notice.getByRole("button", { name: "Open renewal settings" }).click();
  await expect(ownerPanel).toBeVisible();
  const path = `/locations/${location.id}/business-review`;
  const { revision } = await api<{ revision: string }>(operator, "GET", path);
  const hold = () =>
    api(operator, "PUT", `/operator${path}`, {
      outcome: "hold",
      revision,
      business_ref,
    });
  const results = await Promise.allSettled([hold(), hold()]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(String(results.find((r) => r.status === "rejected")?.reason)).toContain("409");
});

test("shows drafts of the legal pages to the operator and nobody else", async ({ page }) => {
  const operator = await createAccount();
  await api(operator, "POST", "/organizations", { name: "Drafts desk" });
  await grantRole(operator, "operator");
  await signIn(page, operator, "/operator");
  await page.getByRole("link", { name: "Legal drafts" }).click();
  await expect(page.getByRole("heading", { name: "Legal drafts" })).toBeVisible();
  await expect(page.getByText("Not approved and not in effect.")).toBeVisible();
  const privacy = page.getByRole("region", { name: "Privacy policy" });
  await expect(privacy).toContainText("What a review email involves");
  await expect(privacy.getByRole("link", { name: "privacy@nearcited.com" })).toHaveAttribute(
    "href",
    "mailto:privacy@nearcited.com",
  );
  await expect(page.getByRole("region", { name: "Merchant agreement" })).toContainText(
    "Only the customer enters their email address",
  );

  const owner = await createAccount();
  await withScannedLocation(owner, "Drafts Pizza");
  const theirs = await page.context().newPage();
  await signIn(theirs, owner, "/operator/legal-drafts");
  await expect(theirs).toHaveURL(/\/$/);
  await expect(theirs.getByText("Not approved and not in effect.")).toHaveCount(0);
});

test("lets the operator change a customer's limits, which the customer then has", async ({
  page,
}) => {
  const customerName = `Customer ${Date.now()}`;
  const customer = await createAccount();
  const organization = await api<{ id: string; max_locations: number }>(
    customer,
    "POST",
    "/organizations",
    { name: customerName },
  );
  const operator = await createAccount();
  await api(operator, "POST", "/organizations", { name: "The operator's own" });
  await grantRole(operator, "operator");

  await signIn(page, operator, `/operator/o/${organization.id}`);
  await page.getByRole("link", { name: "plan and limits" }).click();
  await expect(page.getByRole("heading", { name: "Plan and limits", level: 1 })).toBeVisible();
  const locations = page.getByRole("textbox", { name: "Locations", exact: true });
  await expect(locations).toHaveValue(String(organization.max_locations));
  await expect(page.getByRole("button", { name: "Save limits" })).toBeDisabled();
  // What a change does, and that it is kept, are said before anything is saved.
  await expect(page.getByText(/^Lowering a limit removes nothing\./)).toBeVisible();
  await expect(
    page.getByText("Each change is recorded with who made it and what it replaced."),
  ).toBeVisible();

  // A value the plan cannot hold is refused beside the field, before anything is sent.
  const every = page.getByLabel("Days between scheduled scans");
  await every.fill("0");
  await every.blur();
  await expect(page.getByRole("alert")).toHaveText("Enter 1 or more");
  await every.fill("1");

  await locations.fill("3");
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await expect(page.getByRole("link", { name: /All locations/ })).toContainText("0/3");

  // The customer's own account now says so.
  const me = await api<{ organizations: { max_locations: number; scan_every_days: number }[] }>(
    customer,
    "GET",
    "/me",
  );
  expect(me.organizations[0]).toMatchObject({ max_locations: 3, scan_every_days: 1 });
});

test("offers the operator a form for a new audit, which a sample-data deployment refuses to run", async ({
  page,
}, testInfo) => {
  const operator = await createAccount();
  await api(operator, "POST", "/organizations", { name: "The operator's own" });
  await grantRole(operator, "operator");
  await signIn(page, operator, "/operator");

  await page.getByRole("button", { name: "New audit" }).click();
  // Nothing is sent until the form would be accepted, and each field says what it lacks.
  await page.getByRole("button", { name: "Make audit" }).click();
  await expect(page.getByText("Name is required")).toBeVisible();
  await expect(page.getByText("Give at least one prompt")).toBeVisible();

  await page.getByLabel("Business name").fill("Tony's Slice House");
  await page.getByLabel("Website").fill("tonys.example");
  await page.getByLabel("City").fill("Raleigh");
  await page.getByLabel("Prompt 1").fill("Who makes the best pizza in Raleigh?");
  await page.getByRole("button", { name: "Add another prompt" }).click();
  await page.getByLabel("Prompt 2").fill("Where can I eat late in Raleigh?");
  await page.getByLabel("Times each prompt is asked").fill("2");
  await expect(page.getByText("This asks every assistant for 4 answers")).toBeVisible();
  await page
    .locator("form", { hasText: "New audit" })
    .screenshot({ path: testInfo.outputPath("new-audit.png") });

  // An audit is read as a measurement, so the local stack, which serves sample data, makes none.
  await page.getByRole("button", { name: "Make audit" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Audits need live data" })).toBeVisible();
  await expect(page.getByText("Tony's Slice House")).toHaveCount(0);
});

test("shows the operator what each month cost, and says what it could not price", async ({
  page,
}, testInfo) => {
  const customer = await createAccount();
  const organization = await api<{ id: string }>(customer, "POST", "/organizations", {
    name: `Spender ${Date.now()}`,
  });
  // A model nothing has a rate for, so this reads the same whatever rates the build was given.
  const model = `e2e-unpriced-${Date.now()}`;
  await recordUsage(organization.id, { model, calls: 3 });
  await recordUsage(organization.id, { model, calls: 4 });

  const operator = await createAccount();
  await api(operator, "POST", "/organizations", { name: "The operator's own" });
  await grantRole(operator, "operator");
  await signIn(page, operator, "/operator");

  await expect(page.getByRole("heading", { name: "Spend" })).toBeVisible();
  const thisMonth = new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date());
  await expect(page.getByText(`${thisMonth}, so far`)).toBeVisible();
  // The two scans' calls are added up, and their cost is admitted to be unknown.
  await expect(page.getByRole("status").filter({ hasText: "Not counted" })).toContainText(
    `7 calls to ${model} in ${thisMonth}`,
  );
  await page
    .locator("section", { has: page.getByRole("heading", { name: "Spend" }) })
    .screenshot({ path: testInfo.outputPath("spend.png") });
});

test("has no operator page for anyone else", async ({ page }) => {
  const account = await createAccount();
  await api(account, "POST", "/organizations", { name: "Raleigh Pizza Group" });
  await signIn(page, account, "/operator");
  // The address leads nowhere and the app bar offers no way in.
  await expect(page.getByRole("heading", { name: "Locations", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Operator", exact: true })).toHaveCount(0);
});

test("shows the operator who is on each plan, and changes what one allows for everyone on it", async ({
  page,
}) => {
  const customer = await createAccount();
  const organization = await api<{ id: string }>(customer, "POST", "/organizations", {
    name: `Enterprise customer ${Date.now()}`,
  });
  // Enterprise, because no other test reads what it allows: a plan is shared by everyone.
  await onPlan(organization.id, "enterprise");
  const operator = await createAccount();
  await api(operator, "POST", "/organizations", { name: "The operator's own" });
  await grantRole(operator, "operator");
  const [before] = (
    await api<
      { key: string; max_manual_scans_per_month: number; allowances: Record<string, unknown> }[]
    >(operator, "GET", "/operator/plans")
  ).filter((plan) => plan.key === "enterprise");

  await signIn(page, operator, "/operator");
  await expect(page.getByRole("heading", { name: "Plans" })).toBeVisible();
  const row = page.locator("div.gtable-row", { hasText: "Enterprise" }).first();
  await expect(row).toContainText("$399");
  await row.getByRole("button", { name: "Edit Enterprise" }).click();

  const form = page.getByRole("form", { name: "Edit Enterprise" });
  await expect(form.getByRole("button", { name: "Save plan" })).toBeDisabled();
  const byHand = form.getByLabel("Scans run by hand per month");
  try {
    // Lowering a limit says who it reaches, and waits to be told again.
    await byHand.fill("7");
    await form.getByRole("button", { name: "Save plan" }).click();
    await expect(form.getByRole("alert")).toContainText("This lowers what the plan allows for");
    await expect(form.getByRole("alert")).toContainText("Nothing is deleted.");
    const me = () =>
      api<{ organizations: { max_manual_scans_per_month: number }[] }>(customer, "GET", "/me");
    expect((await me()).organizations[0]?.max_manual_scans_per_month).toBe(
      before?.max_manual_scans_per_month,
    );

    await form.getByRole("button", { name: "Save, and lower it for them" }).click();
    await expect(form).toBeHidden();
    // The customer has the new limit without doing anything.
    expect((await me()).organizations[0]?.max_manual_scans_per_month).toBe(7);
  } finally {
    await api(operator, "PUT", "/operator/plans/enterprise", {
      name: "Enterprise",
      on_sale: true,
      max_queries_per_location: 15,
      assistants: 2,
      scan_every_days: 1,
      max_manual_scans_per_month: before?.max_manual_scans_per_month ?? 60,
      emails_report: true,
      // What the plan includes is put back as it was, not taken away.
      allowances: before?.allowances ?? {},
    });
  }
});

test("lets the operator set a plan's prices in dollars, and says who goes on paying the old one", async ({
  page,
}) => {
  const operator = await createAccount();
  await api(operator, "POST", "/organizations", { name: "The operator's own" });
  await grantRole(operator, "operator");
  // The local stack has no payment provider to make a price at, so the saving is stood in for.
  const sent: unknown[] = [];
  await page.route("**/api/operator/plans/pro/prices", async (route) => {
    sent.push(route.request().postDataJSON());
    const plans = await api<{ key: string }[]>(operator, "GET", "/operator/plans");
    await route.fulfill({ json: plans.find((plan) => plan.key === "pro") });
  });

  await signIn(page, operator, "/operator");
  await page.getByRole("button", { name: "Edit Pro" }).click();
  const form = page.getByRole("form", { name: "Prices of Pro" });
  await expect(form).toContainText("Nobody subscribes to this plan yet.");
  // Nothing is set up at the payment provider locally, so the plan can be saved as it stands.
  await expect(form).toContainText("This plan has no price at Stripe yet");
  await expect(
    form.getByRole("button", { name: "Set up at Stripe, and sell at $129" }),
  ).toBeEnabled();
  const price = form.getByLabel("Price a month");
  await expect(price).toHaveValue("129");
  // A stronger model is priced as a rate, paid for each location on each assistant.
  await expect(
    form.getByLabel("A stronger model a month, for each location on each assistant"),
  ).toHaveValue("");

  // Something that is not an amount is refused beside the field, before anything is sent.
  await price.fill("lots");
  await price.blur();
  await expect(form.getByRole("alert")).toHaveText("Enter a price");

  // The button says the price back in dollars, which is where a slipped digit shows.
  await price.fill("149.50");
  await form.getByRole("button", { name: "Set up at Stripe, and sell at $149.50" }).click();
  await expect(form.getByRole("status")).toContainText("New subscribers pay this from now.");
  // Pro sells no stronger model, so its price for one is left empty.
  expect(sent).toEqual([
    { price_cents: 14950, extra_location_price_cents: 3500, stronger_price_cents: null },
  ]);

  // The free plan has no price to set.
  await page.getByRole("button", { name: "Edit Free" }).click();
  await expect(page.getByRole("form", { name: "Edit Free" })).toBeVisible();
  await expect(page.getByRole("form", { name: "Prices of Free" })).toHaveCount(0);
});

test("has the operator ask twice before announcing a price change, and shows it once announced", async ({
  page,
}) => {
  const operator = await createAccount();
  await api(operator, "POST", "/organizations", { name: "The operator's own" });
  await grantRole(operator, "operator");
  // The local stack has no payment provider and sends no email, so the plan is shown as one
  // with a subscriber, and the announcing is stood in for.
  let announced: Record<string, unknown> | null = null;
  const sent: unknown[] = [];
  await page.route("**/api/operator/plans", async (route) => {
    const plans = (await (await route.fetch()).json()) as Record<string, unknown>[];
    await route.fulfill({
      json: plans.map((plan) =>
        plan.key === "standard" ? { ...plan, subscribers: 2, price_change: announced } : plan,
      ),
    });
  });
  await page.route("**/api/operator/plans/standard/price-change", async (route) => {
    if (route.request().method() === "DELETE") {
      const off = { ...announced, called_off_at: new Date().toISOString() };
      announced = null;
      return route.fulfill({ json: off });
    }
    const input = route.request().postDataJSON() as { effective_on: string };
    sent.push(input);
    announced = {
      id: "0c000000-0000-4000-8000-000000000001",
      plan_key: "standard",
      stripe_price_id: "price_x",
      effective_at: `${input.effective_on}T00:00:00.000Z`,
      announced_at: new Date().toISOString(),
      reminded_at: null,
      called_off_at: null,
      completed_at: null,
      told: 2,
      moved: 0,
    };
    await route.fulfill({ status: 201, json: announced });
  });

  await signIn(page, operator, "/operator");
  await page.getByRole("button", { name: "Edit Standard" }).click();
  const form = page.getByRole("form", { name: "Prices of Standard" });
  await expect(form).toContainText("2 subscribers go on paying what they pay now.");

  // The first click only says what it will do.
  await form.getByRole("button", { name: "Announce to current subscribers" }).click();
  await expect(form.getByRole("alert")).toContainText("This emails the owners");
  expect(sent).toEqual([]);
  await form.getByRole("button", { name: "Announce, and send the emails" }).click();

  await expect(form.getByRole("heading", { name: "Price change announced" })).toBeVisible();
  await expect(form).toContainText("2 organizations told so far, 0 moved.");
  expect(sent).toHaveLength(1);
  // The prices are held as announced.
  await expect(form.getByLabel("Price a month")).toBeDisabled();

  await form.getByRole("button", { name: /Call it off/ }).click();
  await expect(form.getByRole("button", { name: "Announce to current subscribers" })).toBeVisible();
  await expect(form.getByLabel("Price a month")).toBeEnabled();
});

test("has the operator announce a reduction for a day where subscribers pay, and shows who was told", async ({
  page,
}) => {
  const operator = await createAccount();
  await api(operator, "POST", "/organizations", { name: "The operator's own" });
  await grantRole(operator, "operator");
  // The local stack has no subscribers and sends no email, so Standard is shown as a plan with
  // two, and the saving is stood in for.
  let announced: Record<string, unknown> | null = null;
  const sent: Record<string, unknown>[] = [];
  await page.route("**/api/operator/plans", async (route) => {
    const plans = (await (await route.fetch()).json()) as Record<string, unknown>[];
    await route.fulfill({
      json: plans.map((plan) =>
        plan.key === "standard" ? { ...plan, subscribers: 2, limit_change: announced } : plan,
      ),
    });
  });
  await page.route("**/api/operator/plans/standard", async (route) => {
    const input = route.request().postDataJSON() as Record<string, unknown>;
    sent.push(input);
    announced = {
      id: "0d000000-0000-4000-8000-000000000001",
      plan_key: "standard",
      lowered: { max_queries_per_location: { from: 10, to: 5 } },
      effective_at: `${input.reduce_on}T00:00:00.000Z`,
      announced_at: new Date().toISOString(),
      reminded_at: null,
      called_off_at: null,
      completed_at: null,
      told: 1,
      not_told: ["Raleigh Pizza Group"],
    };
    const plans = await api<{ key: string }[]>(operator, "GET", "/operator/plans");
    await route.fulfill({ json: plans.find((plan) => plan.key === "standard") });
  });

  await signIn(page, operator, "/operator");
  await page.getByRole("button", { name: "Edit Standard" }).click();
  const form = page.getByRole("form", { name: "Edit Standard" });
  await form.getByLabel("Prompts and keywords per location").fill("5");
  await form.getByLabel("Scans run by hand per month").fill("20");
  await form.getByRole("button", { name: "Save plan" }).click();

  // It cannot be lowered today: a day is asked for, and nothing has been sent.
  await expect(form.getByRole("alert")).toContainText("2 subscribers pay for this plan");
  await expect(form.getByRole("alert")).toContainText(
    "Anything you raised, and the name, are saved at once.",
  );
  await expect(form.getByLabel("Reduce from")).toBeVisible();
  expect(sent).toEqual([]);

  await form.getByRole("button", { name: "Announce the reduction, and send the emails" }).click();
  await expect(form).toBeHidden();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ max_queries_per_location: 5, max_manual_scans_per_month: 20 });
  expect(String(sent[0]?.reduce_on)).toMatch(/^\d{4}-\d{2}-\d{2}$/);

  // Open again, it says what is coming, who has not been told, and holds the field.
  await page.getByRole("button", { name: "Edit Standard" }).click();
  await expect(form.getByRole("heading", { name: "Reduction announced" })).toBeVisible();
  await expect(form).toContainText("Prompts and keywords for each location: 10 now, 5 after");
  await expect(form.getByRole("alert")).toContainText("Not told yet: Raleigh Pizza Group.");
  await expect(form.getByLabel("Prompts and keywords per location")).toBeDisabled();
  await expect(form.getByLabel("Scans run by hand per month")).toBeEnabled();
});
