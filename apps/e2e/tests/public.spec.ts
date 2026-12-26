import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { BUILT_URL } from "../support/stack";

for (const [path, heading] of [
  ["/privacy", "Privacy policy"],
  ["/terms", "Terms of service"],
  ["/bot", "Our crawler"],
] as const) {
  test(`shows ${path} to someone who is not signed in`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
    await expect(page).toHaveTitle(`${heading} | Nearcited`);
    await expect(page.getByRole("link", { name: "Contact" })).toHaveAttribute(
      "href",
      /^mailto:support@/,
    );
  });
}

// Every section each policy has today, so a redraw cannot drop one.
for (const [path, sections] of [
  [
    "/privacy",
    [
      "Who this is from",
      "What we collect",
      "What we use it for",
      "Who else handles it",
      "Where it is kept, and for how long",
      "Your choices",
      "Security",
      "Children",
      "Changes",
    ],
  ],
  [
    "/terms",
    [
      "The agreement",
      "What the service does",
      "Your account",
      "What you may not do",
      "What you put in, and what comes out",
      "Reports about a business",
      "Plans and payment",
      "The software",
      "Ending it",
      "No warranty",
      "Limit of liability",
      "Law and disputes",
      "Changes to these terms",
      "Contact",
    ],
  ],
  ["/bot", ["What it is", "What it reads", "What it keeps", "How to stop it"]],
] as const) {
  test(`keeps every section of ${path}`, async ({ page }) => {
    await page.goto(path);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 2 })).toHaveText([...sections]);
  });
}

test("links the policies from the sign-in page", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "privacy policy" }).click();
  await expect(page.getByRole("heading", { name: "Privacy policy", level: 1 })).toBeVisible();
});

test("a visitor can check privacy choices and the previous policy", async ({ page }) => {
  await page.goto("/terms");
  await page.getByRole("contentinfo").getByRole("link", { name: "Privacy" }).click();
  await expect(page.getByRole("banner")).toContainText("December 17, 2026");
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "privacy@nearcited.com" })).toHaveAttribute(
    "href",
    "mailto:privacy@nearcited.com",
  );
  await expect(main).toContainText("rejects forwarded receipts");
  await expect(main).toContainText("does not send review requests");
  await expect(main).toContainText("export excludes customer contacts");
  await expect(main).toContainText("can match the same address");
  await expect(main).toContainText("Backups can outlast deletion");
  await main.getByRole("link", { name: "October 31, 2026" }).click();
  await expect(page.getByRole("banner")).toContainText("October 31, 2026");
  await expect(main).toContainText("everything under it is deleted within minutes");
  await expect(main).toContainText("This version has been replaced.");
  await page.getByRole("contentinfo").getByRole("link", { name: "Privacy" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
});

test("keeps the current privacy policy at its own date, and a draft at no address", async ({
  page,
}) => {
  await page.goto("/privacy/2026-12-17");
  await expect(page.getByRole("banner")).toContainText("Last updated December 17, 2026");
  await expect(page.getByRole("main")).toContainText("does not send review requests");
  for (const address of ["draft", "2026-12-26"]) {
    await page.goto(`/privacy/${address}`);
    const main = page.getByRole("main");
    await expect(main).toContainText("There is no version with that date.");
    await expect(main).not.toContainText("What a review email involves");
    await main.getByRole("link", { name: "current privacy policy" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(main).toContainText("rejects forwarded receipts");
    await expect(main).not.toContainText("What a review email involves");
  }
  // Signed out, the operator's page of drafts is the sign-in page.
  await page.goto("/operator/legal-drafts");
  await expect(page.getByLabel("Work email")).toBeVisible();
  await expect(page.getByText("Not approved and not in effect.")).toHaveCount(0);
});

test("says a report is gone when its link names none", async ({ page }) => {
  await page.goto(`/audit/${"ab".repeat(32)}`);
  await expect(
    page.getByRole("heading", { name: "This report is no longer available" }),
  ).toBeVisible();
});

test("shows the price list to a visitor, and takes them to sign in when they choose a plan", async ({
  page,
}) => {
  await page.goto("/pricing");
  await expect(page.getByRole("heading", { name: "Pricing", level: 1 })).toBeVisible();
  await expect(page).toHaveTitle("Pricing | Nearcited");
  for (const name of ["Free", "Starter", "Standard", "Pro", "Enterprise"]) {
    await expect(page.getByRole("region", { name: `${name} plan` })).toBeVisible();
  }
  await expect(page.getByRole("region", { name: "Free plan" })).toContainText("$0 a month");

  await page.getByRole("button", { name: "Choose Starter" }).click();
  await expect(page.getByLabel("Work email")).toBeVisible();
});

test("serves the licence of every package the app includes, beside the app", async ({
  request,
}) => {
  const response = await request.get(`${BUILT_URL}/third-party-licenses.md`);
  const text = await response.text();
  // An address with no file behind it is answered with the app's own page, so the file is
  // known by what it says. It is written when the web app is built.
  expect(text, "Build the web app: pnpm --filter @nearcited/web build").toMatch(/^# Licenses/);

  // Every package the web app depends on is in it, under its own name, with its licence.
  const { dependencies } = JSON.parse(
    readFileSync(join(import.meta.dirname, "../../web/package.json"), "utf8"),
  ) as { dependencies: Record<string, string> };
  const bundled = Object.keys(dependencies).filter((name) => !name.startsWith("@nearcited/"));
  expect(bundled.length).toBeGreaterThan(0);
  const headings = text.split("\n").filter((line) => line.startsWith("## "));
  for (const name of bundled) {
    expect(
      headings.filter((heading) => heading.startsWith(`## ${name} - `)),
      name,
    ).toHaveLength(1);
  }
  // Each heading names the licence, and the words of one are there to read.
  for (const heading of headings) expect(heading).toMatch(/ - \S+ \(.+\)$/);
  expect(text).toContain("Permission is hereby granted");

  // And the app's own page says where the file is.
  const page = await (await request.get(`${BUILT_URL}/`)).text();
  expect(page).toContain("/third-party-licenses.md");

  // The script the page loads still carries the short notices its packages' own code came with.
  const script = /<script[^>]+src="([^"]+\.js)"/.exec(page)?.[1];
  expect(script, "the built page loads a script").toBeTruthy();
  const code = await (await request.get(`${BUILT_URL}${script}`)).text();
  expect(code).toMatch(/@license React/);
  expect(code.match(/@license/g)?.length).toBeGreaterThan(5);
});

test("serves the line a business pastes into its site, as a script any site may load", async ({
  request,
}) => {
  const response = await request.get(`${BUILT_URL}/line.js`);
  expect(response.status()).toBe(200);
  // The script itself, not the app's own page, which is what an unknown address is answered with.
  expect(response.headers()["content-type"]).toMatch(/javascript/);
  const script = await response.text();
  expect(script).toContain("/api/visits");
  expect(script).toBe(readFileSync(join(import.meta.dirname, "../../web/public/line.js"), "utf8"));
  // Kept by a browser for an hour, and loadable by a site that asks its resources to say so.
  expect(response.headers()["cache-control"]).toBe("public, max-age=3600");
  expect(response.headers()["cross-origin-resource-policy"]).toBe("cross-origin");
});
