import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  type Account,
  api,
  createAccount,
  grantRole,
  onPlan,
  scanFinished,
  signIn,
} from "../support/account";

const LINE = "Joe's Pizza in Raleigh: open every day. Call ahead for large orders.";
const SUMMARY = "Set the opening line of Sample listing: Riverside";

/**
 * An account with a location matched to a sample account, and the action the worker proposed
 * for it. Set up through the API, as the Connections test covers doing it by hand.
 */
async function withProposal(): Promise<{
  account: Account;
  organizationId: string;
  locationId: string;
}> {
  const account = await createAccount();
  const organization = await api<{ id: string }>(account, "POST", "/organizations", {
    name: "Raleigh Pizza Group",
  });
  const location = await api<{ id: string }>(
    account,
    "POST",
    `/organizations/${organization.id}/locations`,
    { name: "Joe's Pizza", city: "Raleigh" },
  );
  const connection = await api<{ id: string }>(
    account,
    "POST",
    `/organizations/${organization.id}/connections`,
    { kind: "sample" },
  );
  // The worker reads what the account reaches, which is what a location can be matched to.
  await expect
    .poll(
      async () =>
        (
          await api<{ connections: { last_synced_at: string | null }[] }>(
            account,
            "GET",
            `/organizations/${organization.id}/connections`,
          )
        ).connections[0]?.last_synced_at ?? null,
      { timeout: 30_000 },
    )
    .not.toBeNull();
  await api(account, "PUT", `/connections/${connection.id}/locations/${location.id}`, {
    external_id: "sample-listing-2",
  });
  // The match queues another read, and the worker proposes what it could do.
  await expect
    .poll(
      async () =>
        (await api<{ waiting: unknown[] }>(account, "GET", `/locations/${location.id}/actions`))
          .waiting.length,
      { timeout: 30_000 },
    )
    .toBe(1);
  return { account, organizationId: organization.id, locationId: location.id };
}

/**
 * Opens a step's dialog and backs out of it both ways. It shows the question and the sentence
 * under it, with Cancel focused, and Cancel and Escape each close it. Answers the dialog, for the
 * test to go ahead through it.
 */
async function backsOut(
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

const openActions = async (page: Page, account: Account, locationId: string) => {
  await signIn(page, account, `/locations/${locationId}?tab=actions`);
  await expect(page.getByRole("tab", { name: /Actions/ })).toHaveAttribute("aria-selected", "true");
};

test("names what waits for a yes on the Overview, and leads to the Actions tab", async ({
  page,
}) => {
  const { account, locationId } = await withProposal();
  // The Overview has its cards once the location has been scanned.
  await api(account, "POST", `/locations/${locationId}/queries`, {
    kind: "ai_prompt",
    text: "Who makes the best pizza in Raleigh?",
  });
  await api(account, "POST", `/locations/${locationId}/scans`);
  await scanFinished(account, locationId);

  await signIn(page, account, `/locations/${locationId}`);
  const waiting = page.getByRole("region", { name: "Waiting for your yes" });
  await expect(waiting.getByRole("listitem")).toHaveText([SUMMARY]);
  await expect(waiting).toContainText(
    "Nothing here is done until someone in your organization approves it.",
  );
  await waiting.getByRole("button", { name: "Open Actions" }).click();
  await expect(page.getByRole("tab", { name: /Actions/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("article", { name: SUMMARY })).toBeVisible();
});

test("shows what would be done, does it on a yes with the text changed, and keeps the record", async ({
  page,
}) => {
  const { account, locationId } = await withProposal();
  await openActions(page, account, locationId);
  // The tab counts what waits for a yes, so it is seen from any tab.
  await expect(
    page.getByRole("tab", { name: /Actions/ }).getByText("1", { exact: true }),
  ).toBeVisible();

  // The location switcher says where something is waiting.
  await page.getByRole("button", { name: /Joe's Pizza/ }).click();
  const listed = page.getByRole("navigation", { name: "Locations" });
  await expect(listed.getByRole("link", { name: /Joe's Pizza/ })).toContainText("1 waiting");
  await page.keyboard.press("Escape");
  await expect(listed).toHaveCount(0);
  const proposal = page.getByRole("article", { name: SUMMARY });
  await expect(proposal).toContainText("What is there now");
  await expect(proposal).toContainText("Nothing");
  await expect(proposal).toContainText("Composed by rule from this location's details");
  const text = proposal.getByRole("textbox");
  await expect(text).toHaveValue(LINE);
  await expect(proposal.getByRole("button", { name: "Approve", exact: true })).toBeVisible();

  // A member may change what it says first, and the button says that is what they approve.
  await text.fill("Joe's Pizza: open late on Fridays.");
  await proposal.getByRole("button", { name: "Approve as changed" }).click();

  // The worker carries it out without the page being reloaded.
  await expect(page.getByText("Nothing is waiting.")).toBeVisible();
  await expect(page.getByRole("tab", { name: /Actions/ })).toHaveText("Actions");
  const happened = page.getByRole("region", { name: "What happened" });
  await expect(happened).toContainText("Done on", { timeout: 30_000 });
  await expect(happened).toContainText(`Approved by ${account.email}, who changed the text.`);
  await expect(happened).toContainText("Joe's Pizza: open late on Fridays.");
  // The record keeps what it replaced beside what it wrote: here, nothing.
  await happened.getByText("What it replaced").click();
  await expect(happened.getByText("Nothing was there.")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /Joe's Pizza/ }).click();
  await expect(
    page.getByRole("navigation", { name: "Locations" }).getByRole("link", { name: /Joe's Pizza/ }),
  ).not.toContainText("waiting");
});

test("takes back what was done, after asking, and keeps both in the record", async ({ page }) => {
  const { account, locationId } = await withProposal();
  await openActions(page, account, locationId);
  await page
    .getByRole("article", { name: SUMMARY })
    .getByRole("button", { name: "Approve", exact: true })
    .click();
  const done = page.getByRole("article", { name: SUMMARY, exact: true });
  await expect(done).toContainText("Done on", { timeout: 30_000 });
  // Done, it may be taken back; only a failed one is tried again.
  await expect(done.getByRole("button", { name: "Try again" })).toHaveCount(0);
  // The record says what taking back does, while something may be.
  const says =
    "Nearcited will put back what was there before, as long as nobody has changed it since. Your organization's owners are told, as for anything else Nearcited does.";
  await expect(
    page.getByRole("region", { name: "What happened" }).getByText(says).filter({ visible: true }),
  ).toHaveCount(1);

  // Asked first; backing out does nothing.
  const takeBack = done.getByRole("button", { name: "Take it back" });
  const ask = await backsOut(page, takeBack, "Take this back?", says);
  expect((await actionsAt(account, locationId)).record).toHaveLength(1);
  await expect(page.getByRole("article", { name: `Take back: ${SUMMARY}` })).toHaveCount(0);

  // Its own button takes it back.
  await takeBack.click();
  await ask.getByRole("button", { name: "Take it back" }).click();
  await expect(ask).toBeHidden();
  const back = page.getByRole("article", { name: `Take back: ${SUMMARY}` });
  await expect(back).toContainText("Done on", { timeout: 30_000 });
  await expect(back).toContainText(`Asked for by ${account.email}.`);
  // What it took away was the line the first one wrote.
  await expect(back).toContainText(LINE);
  await expect(done).toContainText("Done on");
  // There is nothing left of it to take back.
  await expect(done.getByRole("button", { name: "Take it back" })).toHaveCount(0);
  // Taken back, the same line is not offered again: that was a no.
  await page.reload();
  await expect(page.getByText("Nothing is waiting.")).toBeVisible();
});

test("lets a member say no, with a reason that is kept, and does nothing", async ({ page }) => {
  const { account, locationId } = await withProposal();
  await openActions(page, account, locationId);

  const proposal = page.getByRole("article", { name: SUMMARY });
  await proposal.getByRole("button", { name: "Decline", exact: true }).click();
  // Going back loses nothing.
  await proposal.getByRole("button", { name: "Back" }).click();
  await proposal.getByRole("button", { name: "Decline", exact: true }).click();
  await proposal.getByRole("textbox").last().fill("We close on Mondays.");
  await proposal.getByRole("button", { name: "Decline it" }).click();

  await expect(page.getByText("Nothing is waiting.")).toBeVisible();
  await expect(page.getByRole("region", { name: "What happened" })).toContainText(
    `Declined by ${account.email}`,
  );
  await expect(page.getByRole("region", { name: "What happened" })).toContainText(
    "We close on Mondays.",
  );
  // Nothing here can be taken back, so the record says nothing of it.
  await expect(
    page
      .getByRole("region", { name: "What happened" })
      .getByText("as long as nobody has changed it since")
      .filter({ visible: true }),
  ).toHaveCount(0);
});

test("shows the operator a customer's actions with nothing to answer and nothing to take back", async ({
  page,
}) => {
  const { account, organizationId, locationId } = await withProposal();
  const [waiting] = (await actionsAt(account, locationId)).waiting;
  await api(account, "POST", `/actions/${waiting?.id}/approve`, {});
  await expect
    .poll(async () => (await actionsAt(account, locationId)).record[0]?.status, {
      timeout: 30_000,
    })
    .toBe("done");

  const operator = await createAccount();
  await api(operator, "POST", "/organizations", { name: "The operator's own" });
  await grantRole(operator, "operator");
  await signIn(page, operator, `/operator/o/${organizationId}/locations/${locationId}?tab=actions`);

  // The record is there to read, and nothing in it is offered to change.
  const happened = page.getByRole("region", { name: "What happened" });
  await expect(happened.getByRole("article", { name: SUMMARY })).toContainText("Done on");
  await expect(happened.getByRole("button")).toHaveCount(0);
  await expect(
    happened.getByText("as long as nobody has changed it since").filter({ visible: true }),
  ).toHaveCount(0);
});

/** A location's actions, as the API answers. */
const actionsAt = (account: Account, locationId: string) =>
  api<{
    waiting: { id: string }[];
    record: { status: string; summary: string }[];
    permissions: { kind: string; standing: unknown }[];
  }>(account, "GET", `/locations/${locationId}/actions`);

/** Whether standing permission for the sample kind stands, as the API answers. */
const sampleStands = async (account: Account, locationId: string) =>
  (await actionsAt(account, locationId)).permissions.some(
    (permission) => permission.kind === "sample" && permission.standing !== null,
  );

test("after three approvals, does the next one without a yes until it is switched off", async ({
  page,
}) => {
  const account = await createAccount();
  const organization = await api<{ id: string }>(account, "POST", "/organizations", {
    name: "Raleigh Pizza Group",
  });
  // A plan that includes standing permission, with room for three locations.
  await onPlan(organization.id, "pro");
  const connection = await api<{ id: string }>(
    account,
    "POST",
    `/organizations/${organization.id}/connections`,
    { kind: "sample" },
  );
  await expect
    .poll(
      async () =>
        (
          await api<{ connections: { last_synced_at: string | null }[] }>(
            account,
            "GET",
            `/organizations/${organization.id}/connections`,
          )
        ).connections[0]?.last_synced_at ?? null,
      { timeout: 30_000 },
    )
    .not.toBeNull();
  // Three locations, each matched to a sample listing, each with its opening line proposed and
  // approved as proposed.
  const locations: string[] = [];
  for (const [n, name] of ["Joe's Pizza", "Joe's Pizza Uptown", "Joe's Pizza Downtown"].entries()) {
    const location = await api<{ id: string }>(
      account,
      "POST",
      `/organizations/${organization.id}/locations`,
      { name, city: "Raleigh" },
    );
    locations.push(location.id);
    await api(account, "PUT", `/connections/${connection.id}/locations/${location.id}`, {
      external_id: `sample-listing-${n + 1}`,
    });
    await expect
      .poll(async () => (await actionsAt(account, location.id)).waiting.length, {
        timeout: 30_000,
      })
      .toBe(1);
    const [waiting] = (await actionsAt(account, location.id)).waiting;
    await api(account, "POST", `/actions/${waiting?.id}/approve`, {});
    await expect
      .poll(async () => (await actionsAt(account, location.id)).record[0]?.status, {
        timeout: 30_000,
      })
      .toBe("done");
  }
  const [first = ""] = locations;
  await signIn(page, account, `/locations/${first}?tab=actions`);

  // Offered, asked about first, and given for every location.
  const standing = page.getByRole("region", { name: "Standing permission" });
  await expect(standing).toContainText("Stop asking: set the opening line of a sample listing?");
  const give = standing.getByRole("button", { name: "Do these without asking" });
  const giving = await backsOut(
    page,
    give,
    "Let Nearcited set the opening line of a sample listing without waiting for a yes, at every location of your organization?",
    "Your organization's owners are told of each one afterwards, and an owner or admin can switch this off at any time.",
  );
  expect(await sampleStands(account, first)).toBe(false);
  await give.click();
  await giving.getByRole("button", { name: "Do these without asking" }).click();
  // Answered, the question closes, and no other opens in its place.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(standing).toContainText(
    "Done without asking: set the opening line of a sample listing",
  );
  await expect(standing).toContainText(`Given by ${account.email}`);

  // The location's details change, and its line is proposed again: done without a yes.
  await api(account, "PATCH", `/locations/${first}`, {
    name: "Joe's Pizza and Subs",
    city: "Raleigh",
  });
  await api(account, "DELETE", `/connections/${connection.id}/locations/${first}`);
  await api(account, "PUT", `/connections/${connection.id}/locations/${first}`, {
    external_id: "sample-listing-1",
  });
  // The worker does it on its own time, and nobody is asked.
  await expect
    .poll(
      async () =>
        (await actionsAt(account, first)).record.filter((action) => action.status === "done")
          .length,
      { timeout: 30_000 },
    )
    .toBe(2);
  await page.reload();
  const happened = page.getByRole("region", { name: "What happened" });
  await expect(happened).toContainText(
    `without waiting for a yes, under the standing permission ${account.email} gave on`,
  );
  await expect(happened).toContainText("Joe's Pizza and Subs in Raleigh");
  await expect(page.getByText("Nothing is waiting.")).toBeVisible();

  // Switched off, it is offered again: three still count.
  const end = standing.getByRole("button", { name: "Switch it off" });
  const ending = await backsOut(
    page,
    end,
    "Switch this off?",
    "Anything of this kind not yet carried out waits for a yes again.",
  );
  expect(await sampleStands(account, first)).toBe(true);
  await end.click();
  await ending.getByRole("button", { name: "Switch it off" }).click();
  await expect(standing).toContainText("Stop asking: set the opening line of a sample listing?");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
