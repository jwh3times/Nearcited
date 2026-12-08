import { expect, type Page, test } from "@playwright/test";

// The local stack makes no audit, since an audit is read as a measurement and it serves sample
// data. So the report the page reads is served here, as the API would send it.
// The page writes dates in the browser's own locale and time zone; pin both so the date read back
// is the one the fixture gives, on any machine.
test.use({ locale: "en-US", timezoneId: "UTC" });

const TOKEN = "cd".repeat(32);
const CITED = [
  "https://www.yelp.com/biz/copperline-plumbing-tacoma",
  "https://www.angi.com/companylist/us/wa/tacoma/plumbing.htm",
  "https://www.reddit.com/r/Tacoma/comments/plumber",
] as const;

const cell = (
  surface: "chatgpt" | "claude",
  mentions: number,
  excerpt: string | null,
  cited: string[],
) => ({
  surface,
  checks: 5,
  mentions,
  positions: mentions > 0 ? [2] : [],
  weight: mentions,
  competitors: [{ name: "Rainier Rooter", count: 3 }],
  excerpt,
  cited_urls: cited,
  sources: [],
});

const REPORT = {
  business_name: "Copperline Plumbing",
  website: "https://copperline.example",
  city: "Tacoma",
  region: "WA",
  status: "ready",
  samples: 5,
  score: 18,
  prompts: [
    {
      text: "plumber near me in Tacoma",
      cells: [
        cell("chatgpt", 0, "Rainier Rooter answers around the clock.", [CITED[0], CITED[1]]),
        cell("claude", 2, "Locals recommend Copperline Plumbing for tankless installs.", [
          CITED[2],
        ]),
      ],
    },
  ],
  sources: [
    { host: "yelp.com", answers: 6, named: 0, own: false, urls: [CITED[0]] },
    { host: "reddit.com", answers: 3, named: 2, own: false, urls: [CITED[2]] },
  ],
  site: {
    url: "https://copperline.example/",
    status: 200,
    checks: [
      { id: "reachable", passed: true },
      { id: "names_city", passed: false },
    ],
    blocked_crawlers: [],
    words: 420,
  },
  action_plan: [
    {
      id: "get_listed",
      title: "Get onto yelp.com",
      summary: "yelp.com was cited in 6 answers and named you in none.",
      items: [{ label: "yelp.com", detail: "cited in 6", url: CITED[0] }],
    },
  ],
  created_at: "2026-11-30T15:00:00.000Z",
  expires_at: "2026-12-30T15:00:00.000Z",
};

async function openReport(page: Page, report = REPORT) {
  await page.route(`**/api/audits/${TOKEN}`, (route) => route.fulfill({ json: report }));
  await page.goto(`/audit/${TOKEN}`);
  await expect(
    page.getByRole("heading", {
      name: "Do AI assistants recommend Copperline Plumbing in Tacoma, WA?",
      level: 1,
    }),
  ).toBeVisible();
}

test("says the report can be watched over time, on a schedule, without promising every day", async ({
  page,
}) => {
  await openReport(page);
  await expect(page.getByRole("heading", { name: "Watch this change over time." })).toBeVisible();
  await expect(
    page.getByText(
      /^Nearcited asks these questions on a schedule and shows whether the answer is changing\. This report is available until .*30, 2026\.$/,
    ),
  ).toBeVisible();
  await expect(page.getByText("every day")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Track Copperline Plumbing" })).toBeVisible();
});

test("keeps every cited link, the intros and fixes, and the sources table's three columns", async ({
  page,
}) => {
  await openReport(page);

  // Every page an answer cited is a link the reader can see and follow, wherever it is shown: the
  // Yelp page from a step, a quote and the sources table, Reddit's from a quote and the table.
  const shown = { [CITED[0]]: 3, [CITED[1]]: 1, [CITED[2]]: 2 };
  for (const url of CITED) {
    const links = page.locator(`a[href="${url}"]`);
    await expect(links).toHaveCount(shown[url]);
    for (const link of await links.all()) await expect(link).toBeVisible();
  }

  // The intros that say what each part is, and what the website check found.
  await expect(
    page.getByText(/^We asked ChatGPT and Claude the questions a customer/),
  ).toBeVisible();
  await expect(page.getByText(/^Worked out from the answers and from a check/)).toBeVisible();
  await expect(page.getByText(/^The sites the assistants read before answering/)).toBeVisible();
  await expect(page.getByText(/^We read copperline\.example the way an assistant's/)).toBeVisible();
  await expect(
    page.getByText("One answer of the 5 for each question and assistant."),
  ).toBeVisible();
  await expect(
    page.getByText("yelp.com was cited in 6 answers and named you in none."),
  ).toBeVisible();

  // The score says what it means.
  await expect(
    page.getByText("0 means never named; 100 means named first every time.", { exact: false }),
  ).toBeVisible();

  // The sources table keeps its three columns, and no Kind column. Each row labels its own cells
  // too, for a phone, so the header is the first of each.
  const sources = page.getByRole("region", { name: "Where the answers came from" });
  for (const header of ["Site", "Cited in", "Named you"]) {
    await expect(sources.getByText(header, { exact: true }).first()).toBeVisible();
  }
  await expect(sources.getByText("Kind", { exact: true })).toHaveCount(0);
});

test("keeps a quoted answer with a long address inside its card on a phone @phone", async ({
  page,
}) => {
  // ChatGPT's answers carry addresses with no break in them (issue #454). At 390px, the width it
  // was seen at, the quote spills far enough past its card to widen the page.
  await page.setViewportSize({ width: 390, height: 844 });
  const address =
    "https://www.example.com/professionals/plumber-reviews/tacoma-wa-plumbers-ranked-by-locals?utm_source=openai";
  await openReport(page, {
    ...REPORT,
    prompts: [
      {
        text: "plumber near me in Tacoma",
        cells: [cell("chatgpt", 0, `Rainier Rooter answers around the clock (${address}).`, [])],
      },
    ],
  });
  const quote = page.locator(".quote-text").filter({ hasText: address });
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
