import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { api, createAccount, onPlan, signIn } from "../support/account";

test("an owner reviews dated terms before accepting and can retrieve the receipt", async ({
  page,
}) => {
  const account = await createAccount();
  const { id } = await api<{ id: string }>(account, "POST", "/organizations", {
    name: "Terms Pizza",
  });
  // Only the local test database can seed a receipt that predates the current terms.
  // The public endpoint intentionally refuses earlier versions.
  const actor = (account.session.user as { id: string }).id;
  execFileSync(
    "docker",
    [
      "exec",
      "-i",
      "supabase_db_nearcited",
      "psql",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-v",
      `org=${id}`,
      "-v",
      `actor=${actor}`,
    ],
    {
      input: `insert into public.terms_acceptances (organization_id, actor_id, version, accepted_at)
      values (:'org', :'actor', '2026-10-31', '2026-11-01T00:00:00Z');`,
    },
  );
  await signIn(page, account, "/", { acceptTerms: false });
  await expect(page.getByRole("heading", { name: "Review the terms of service" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Locations" })).toHaveCount(0);
  const link = page.getByRole("link", { name: "Terms of service · December 17, 2026" });
  await expect(link).toHaveAttribute("href", "/terms/2026-12-17");
  const [terms] = await Promise.all([page.waitForEvent("popup"), link.click()]);
  await expect(terms.getByRole("main")).toContainText("standing permission");
  await terms.getByRole("link", { name: "October 31, 2026" }).click();
  await expect(terms.getByRole("banner")).toContainText("October 31, 2026");
  await terms.close();
  const path = `/organizations/${id}/terms`;
  expect(await api(account, "GET", path)).toMatchObject({ history: [{ version: "2026-10-31" }] });
  await page.goto("/pricing");
  await expect(page.getByText(/before choosing a plan/)).toBeVisible();
  await page.getByRole("link", { name: "Account settings", exact: true }).click();
  await expect(page.getByRole("button", { name: "Close this account" })).toBeVisible();
  await expect(page.getByLabel("Organization name")).toHaveCount(0);
  await page.getByRole("button", { name: "Accept terms for Terms Pizza" }).click();
  await expect(page.getByText(/You accepted/)).toHaveCount(2);
  await expect(page.getByLabel("Organization name")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("link", { name: "version 2026-10-31" })).toBeVisible();
  await expect(page.getByRole("link", { name: "version 2026-12-17" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept terms for Terms Pizza" })).toHaveCount(0);
  expect(await api(account, "GET", path)).toMatchObject({
    history: [
      {
        version: "2026-12-17",
        actor_id: actor,
        accepted_at: expect.any(String),
      },
      { actor_id: actor, version: "2026-10-31" },
    ],
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Locations" })).toBeVisible();
  // Simulate a material change while this browser still has the preceding bundle.
  const receipt = await api<{ history: unknown[] }>(account, "GET", path);
  await page.route(`**/api${path}`, (route) =>
    route.fulfill({ json: { ...receipt, current_version: "2027-01-01" } }),
  );
  await page.reload();
  await expect(page.getByText(/Reload to review the latest terms/)).toBeVisible();
  await expect(page.getByText(/You accepted/)).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Accept terms for Terms Pizza" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Locations" })).toHaveCount(0);
});

test("renames the organization from Account settings, everywhere at once", async ({ page }) => {
  const account = await createAccount();
  await api(account, "POST", "/organizations", { name: "Raleigh Pizza Group" });
  await signIn(page, account);

  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("link", { name: "Account settings" }).click();
  await expect(page.getByRole("heading", { name: "Account settings" })).toBeVisible();
  // Nothing to save until the name is different.
  await expect(page.getByRole("button", { name: "Save name" })).toBeDisabled();

  const name = page.getByLabel("Organization name");
  await name.fill("   ");
  await name.blur();
  await expect(page.getByText("Name is required")).toBeVisible();

  await name.fill("Triangle Pizza Group");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  // The app bar's switcher names the organization away from a location.
  const switcher = page.getByRole("button", { name: /All locations/ });
  await expect(switcher).toContainText("Triangle Pizza Group");

  await page.reload();
  await expect(switcher).toContainText("Triangle Pizza Group");
  // What the plan allows is shown, and not offered for editing.
  await expect(page.getByText("Prompts and keywords")).toBeVisible();
  await expect(page.getByText("0 of 0 this month")).toBeVisible();
  // The owner is shown the way to the plans. Nothing can be bought where no provider is set up.
  await expect(page.getByText("Subscriptions are not available here yet.")).toBeVisible();
  await page.getByRole("link", { name: "See plans and prices" }).click();
  await expect(page.getByRole("heading", { name: "Pricing", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Free plan" })).toContainText("Your plan");
  await expect(page.getByRole("region", { name: "Starter plan" })).toContainText(
    "Subscriptions are not available here yet.",
  );
});

test("lets the owner of a free organization choose which assistant it is checked on", async ({
  page,
}) => {
  const account = await createAccount();
  await api(account, "POST", "/organizations", { name: "Free Pizza Group" });
  await signIn(page, account, "/settings");

  await expect(page.getByRole("heading", { name: "Your plan: Free" })).toBeVisible();
  const chooser = page.getByRole("group", { name: "Assistant to check" });
  await expect(chooser.getByRole("button", { name: "ChatGPT" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await chooser.getByRole("button", { name: "Claude" }).click();
  await expect(chooser.getByRole("button", { name: "Claude" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // It is what the account now says, not only what the button shows.
  const me = await api<{ organizations: { surfaces: string[] }[] }>(account, "GET", "/me");
  expect(me.organizations[0]?.surfaces).toEqual(["claude"]);
});

test("reviews the full monthly order before checkout and shows cancellation instead of renewal", async ({
  page,
}) => {
  const account = await createAccount();
  await api(account, "POST", "/organizations", { name: "Order Pizza" });
  const billing = {
    available: true,
    subscribed: false,
    status: null as string | null,
    has_customer: false,
    locations: null as number | null,
    renews_at: null,
    paying: null,
    stronger_offered: [],
    price_change: null,
    pending: null,
  };
  await page.route("**/api/organizations/*/account", (route) =>
    route.fulfill({
      json: { manual_scans_used: 0, allowance_use: {}, limit_change: null, billing },
    }),
  );
  const orders: unknown[] = [];
  await page.route("**/api/organizations/*/checkout", (route) => {
    orders.push(route.request().postDataJSON());
    return route.fulfill({
      json: { url: new URL("/settings?billing=cancelled", page.url()).href },
    });
  });
  await signIn(page, account, "/pricing");
  await page.clock.setFixedTime(new Date("2027-01-31T12:00:00Z"));
  const starter = page.getByRole("region", { name: "Starter plan" });
  await starter.getByRole("button", { name: "One location more" }).click();
  const subscribe = starter.getByRole("button", { name: "Subscribe to Starter" });
  await subscribe.click();
  const review = page.getByRole("dialog");
  await expect(review).toContainText("$39 a month");
  await expect(review).toContainText("2 locations");
  await expect(review).toContainText("tax");
  await expect(review).toContainText("automatically");
  await expect(review).toContainText("February 28, 2027");
  await expect(review).toContainText("prorated");
  await expect(review).toContainText("refund");
  await expect(review.getByRole("link", { name: /Terms of service/ })).toHaveAttribute(
    "href",
    "/terms/2026-12-17",
  );
  await review.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.clock.setFixedTime(new Date());
  expect(orders).toHaveLength(0);
  await subscribe.click();
  await review.getByRole("button", { name: "Agree and continue to Stripe" }).click();
  await expect(page).toHaveURL(/billing=cancelled/);
  expect(orders).toEqual([
    {
      plan_key: "starter",
      locations: 2,
      confirmation: { terms_version: "2026-12-17", monthly_cents: 3900 },
    },
  ]);
  Object.assign(billing, {
    subscribed: true,
    has_customer: true,
    locations: 2,
    status: "active",
    cancels_at: "2027-01-20T12:00:00.000Z",
  });
  await page.goto("/settings");
  await expect(page.getByText(/will not renew/)).toContainText("January 20, 2027");
  await expect(page.getByText(/will not renew/)).toContainText("deletes stored customer contacts");
  await expect(page.getByRole("button", { name: "Manage billing" })).toBeVisible();
  await page.goto("/pricing");
  await expect(page.getByText(/will not renew/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Switch to/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel subscription" })).toHaveCount(0);
  Object.assign(billing, { status: "past_due", cancels_at: undefined });
  await page.goto("/settings");
  await expect(page.getByRole("alert")).toContainText("update your payment method");
  await expect(page.getByRole("button", { name: "Manage billing" })).toBeVisible();
  Object.assign(billing, { status: "unpaid", subscribed: false });
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("subscription has ended");
  await expect(page.getByRole("alert")).toContainText("expire after 30 days");
});

test("lets a subscriber change plan and locations, saying what it costs before it is done", async ({
  page,
}) => {
  const account = await createAccount();
  const organization = await api<{ id: string }>(account, "POST", "/organizations", {
    name: "Subscribed Pizza Group",
  });
  await onPlan(organization.id, "starter");
  // The local stack has no payment provider, so what it would say is supplied here.
  const billing = {
    available: true,
    subscribed: true,
    status: "active",
    has_customer: true,
    locations: 1,
    renews_at: "2026-11-09T00:00:00.000Z",
    paying: {
      price_cents: 2900,
      extra_location_price_cents: 1000,
      stronger_price_cents: null,
      monthly_cents: 2900,
    },
    stronger_offered: [],
    price_change: null,
    pending: null as null | Record<string, unknown>,
  };
  const asked: unknown[] = [];
  await page.route("**/api/organizations/*/account", (route) =>
    route.fulfill({
      json: { manual_scans_used: 0, allowance_use: {}, limit_change: null, billing },
    }),
  );
  await page.route("**/api/organizations/*/subscription/preview", (route) => {
    const input = route.request().postDataJSON() as { plan_key: string; locations: number };
    const upgrade = input.plan_key !== "starter" || input.locations > 1;
    return route.fulfill({
      json: {
        kind: upgrade ? "upgrade" : "downgrade",
        stronger: [],
        ...input,
        monthly_cents: 4900,
        due_now_cents: upgrade ? 2145 : null,
        effective_at: upgrade ? null : billing.renews_at,
      },
    });
  });
  await page.route("**/api/organizations/*/subscription", (route) => {
    const input = route.request().postDataJSON() as { plan_key: string; locations: number };
    asked.push(input);
    return route.fulfill({
      json: {
        kind: "upgrade",
        stronger: [],
        ...input,
        monthly_cents: 4900,
        due_now_cents: 2145,
        effective_at: null,
      },
    });
  });

  await signIn(page, account, "/settings");
  await expect(
    page.getByText("Paying $29 a month for 1 location, before tax. Renews on"),
  ).toBeVisible();
  await page.getByRole("link", { name: "Change plan or locations" }).click();

  // Their own plan is marked, and offers only a change in how many locations it pays for.
  const starter = page.getByRole("region", { name: "Starter plan" });
  await expect(starter).toContainText("Your plan");
  await expect(starter.getByRole("button", { name: "Update locations on Starter" })).toBeDisabled();
  await starter.getByRole("button", { name: "One location more" }).click();
  await expect(starter).toContainText("$39 a month");
  await expect(starter.getByRole("button", { name: "Update locations on Starter" })).toBeEnabled();

  // Going free is cancelling, which is done at the payment provider.
  await expect(
    page
      .getByRole("region", { name: "Free plan" })
      .getByRole("button", { name: "Cancel subscription" }),
  ).toBeVisible();

  // Another plan says what is charged before anything is.
  const standard = page.getByRole("region", { name: "Standard plan" });
  await standard.getByRole("button", { name: "Switch to Standard" }).click();
  await expect(standard).toContainText(
    "Your card is charged $21.45 today for the rest of this period, tax included.",
  );
  await expect(standard).toContainText("a month before tax.");
  expect(asked).toEqual([]);
  await standard.getByRole("button", { name: "Back" }).click();
  await standard.getByRole("button", { name: "Switch to Standard" }).click();
  await standard.getByRole("button", { name: "Confirm and pay" }).click();

  await expect(page.getByText("Your new plan shows here in a moment.")).toBeVisible();
  expect(asked).toEqual([{ plan_key: "standard", locations: 3 }]);

  // A change waiting for the period to end is shown, with the way to call it off.
  billing.pending = {
    plan_key: "starter",
    locations: 1,
    stronger: [],
    monthly_cents: 2900,
    at: billing.renews_at,
  };
  await page.goto("/settings");
  await expect(page.getByText("Changes to Starter with 1 location on")).toBeVisible();
  await expect(page.getByRole("button", { name: "Keep my current plan" })).toBeVisible();
});
