import type { Page } from "@playwright/test";

/**
 * The privacy center's exercise in the browser: the real server-rendered page over the in-memory
 * store. No deployment installs the center, so the local stack cannot
 * serve it.
 */
export async function privacyExercise(page: Page) {
  const { PrivacyStepSchema } = await import("../../../packages/shared/src/schemas");
  const { PrivacyCenter } = await import("../../api/src/privacy-center");
  const { askingKeys } = await import("../../api/src/actions/review-requests");
  const { createMemoryDb, memoryStore } = await import("../../api/test/memory-store");
  const keys = await askingKeys(btoa("a".repeat(32)));
  if (!keys) throw new Error("Missing synthetic signing key");
  const now = "2026-12-22T18:00:00.000Z";
  const db = createMemoryDb();
  db.now = now;
  const owner = "a0000000-0000-4000-8000-000000000001";
  const operator = "e0000000-0000-4000-8000-000000000005";
  db.testAccounts.add(owner);
  db.operators.add(operator);
  const store = memoryStore(db, owner);
  const organization = await store.createOrganization("Raleigh Pizza Group");
  /** A business with one invitation of Jane's waiting for tomorrow. */
  const business = async (name: string, website: string) => {
    const key = crypto.randomUUID();
    const location = await store.createLocation(organization.id, {
      name,
      website,
      address_line: null,
      city: "Raleigh",
      region: "NC",
      country_code: "US",
      google_place_id: null,
      primary_category: "Restaurant",
      time_zone: "America/New_York",
      phone: null,
      postal_code: null,
    });
    db.businessReviews.set(location.id, {
      facts: "",
      revision: "",
      key: "",
      businessKey: key,
      status: "verified",
      reviewed_at: now,
    });
    const token = crypto.randomUUID();
    const receipt = crypto.randomUUID();
    db.reviewChoices.set(receipt, {
      token,
      org: organization.id,
      business: key,
      fingerprint: await keys.fingerprint("jane@example.test"),
      cancelled: false,
    });
    db.reviewLinks.push({
      issued_at: now,
      approval: null,
      locationId: location.id,
      transactionId: crypto.randomUUID(),
      token,
      form: "https://g.page/r/example/review",
      zone: "America/New_York",
      day: "2026-12-22",
      reservation: { receipt, verified_at: now, scheduled_at: "2026-12-23T15:00:00.000Z" },
    });
    db.reviewConsents.set(token, {
      fingerprint: "e".repeat(64),
      record: {
        invitation: token,
        business_key: "b".repeat(64),
        location_id: location.id,
        transaction_id: crypto.randomUUID(),
        consent_at: now,
        consent_version: "2026-12-18",
        zone: "America/New_York",
        adult: true,
        nc_resident: true,
        verified_at: now,
        withdrawn_at: null,
        outcome: "sample_unsent",
        expires_at: "2029-12-22T18:00:00.000Z",
      },
    });
    return { key, receipt, link: await keys.choiceToken(receipt) };
  };
  const inbox: string[] = [];
  const center = new PrivacyCenter(
    () => Date.parse(now),
    (_, text) => inbox.push(text),
    memoryStore(db, null),
    keys,
  );
  await page.route("**/api/privacy-center*", async (route) => {
    const incoming = route.request();
    const result = await center.respond(
      new Request(incoming.url(), {
        method: incoming.method(),
        headers: {
          "CF-Connecting-IP": "192.0.2.15",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: incoming.postData(),
      }),
    );
    await route.fulfill({
      status: result.status,
      headers: Object.fromEntries(result.headers),
      body: await result.text(),
    });
  });
  await page.route("**/api/opt-out/**", (route) =>
    route.fulfill({ json: { marketing: "unavailable" } }),
  );

  /**
   * Answers the signed-in pages' privacy calls from the same store, whoever is signed in. The
   * routes themselves are tested in `apps/api/test/review-requests.test.ts`.
   */
  const serveSignedIn = async () => {
    const operating = memoryStore(db, operator);
    await page.route("**/api/operator/privacy-requests", async (route) =>
      route.fulfill({ json: { cases: await operating.privacyCases() } }),
    );
    await page.route("**/api/operator/privacy-requests/*", async (route) => {
      const id = new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
      const change = PrivacyStepSchema.parse(route.request().postDataJSON());
      const result = await operating.privacyStep(id, change);
      if (!result?.refused) return route.fulfill({ json: result });
      const error = { code: result.refused, message: `Refused: ${result.refused}` };
      return route.fulfill({ status: 409, json: { error } });
    });
    // The browser's organization is the local stack's, so the exercise's own stands in for it.
    await page.route("**/api/organizations/*/privacy-help", async (route) =>
      route.fulfill({ json: { requests: await store.privacyHelp(organization.id) } }),
    );
  };

  const code = () => inbox.at(-1)?.match(/\d{6}/)?.[0] ?? "";
  const verify = async (address: string) => {
    await page.getByLabel(/Sample email address/).fill(address);
    await page.getByRole("button", { name: "Email me a code" }).click();
    await page.getByLabel("Enter your code").fill(code());
    await page.getByRole("button", { name: "Verify code" }).click();
  };
  return { db, inbox, business, code, verify, serveSignedIn };
}
