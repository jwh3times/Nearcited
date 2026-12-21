import {
  type FoundMessage,
  FoundMessageSchema,
  type FoundOutcome,
  type ReviewChoice,
  readTap,
} from "@nearcited/shared";
import type { Context } from "hono";
import { Hono } from "hono";
import { askingKeys, type FoundLink } from "./actions/review-requests";
import type { AppEnv } from "./app";
import { escaped, PAGE_HEADERS, page, questionPage } from "./review-page";
import type { Store } from "./store/types";

/**
 * "How did you find us?" on the way from a review request to the review form (issue #148,
 * `docs/adr/0033-a-found-answer-is-counted-on-the-way-to-the-review-form.md`).
 *
 * The link in a request is `/r/<token>`, signed, carrying the request's action, the review form
 * and the business's name. Its route has no sign-in and reads nothing: it checks the signature,
 * makes the page from the link alone, queues the worker and sends every tap on to the review form.
 * Only the worker counts, and it counts the first answer for a request and no other.
 */

/** Direct invitations never post an answer or count a visit. */
export function reviewChoicePage({ form, expired }: ReviewChoice) {
  const question = "Would you like to leave a review?";
  return new Response(
    page(
      question,
      `<h1>${question}</h1>
<p>Honest feedback on Google, positive or negative, is optional and has no effect on your service.</p>
<div class="choices">
<a rel="noreferrer" href="${escaped(form)}">Leave a review now</a>
<button type="button" aria-describedby="availability" disabled>Email me a review link tomorrow</button>
</div>
<p id="availability">${expired ? "Email expired at local midnight." : "Email is unavailable."} You can still review on Google without sharing an email address with Nearcited.</p>`,
    ),
    { headers: PAGE_HEADERS },
  );
}

/** The page for a link this deployment did not sign, or that was cut short on its way. */
const NOT_WORKING = page(
  "This link is not working",
  `<h1>This link is not working</h1>
<p>Try the link in the email again. If it still does not open, the business can send you its review link.</p>`,
);

/** Queues the worker, and never stands between a customer and the form when that fails. */
async function queue(c: Context<AppEnv>, message: FoundMessage) {
  try {
    await c.env.SCAN_QUEUE.send(message);
  } catch (error) {
    console.error("Queueing a found answer failed", error);
  }
}

async function linkOf(c: Context<AppEnv>): Promise<FoundLink | null> {
  const keys = await askingKeys(c.env.CONNECTIONS_KEY);
  return keys ? keys.readFoundToken(c.req.param("token") ?? "") : null;
}

/** The question's routes, at `/r`: no sign-in, no store. */
export const foundRoutes = new Hono<AppEnv>();

// A customer is shown a page, not the API's error, whatever went wrong.
foundRoutes.onError((error, c) => {
  console.error(`${c.req.method} /r failed`, error);
  return c.body(NOT_WORKING, 500, PAGE_HEADERS);
});

foundRoutes.get("/:token", async (c) => {
  const link = await linkOf(c);
  if (!link) return c.body(NOT_WORKING, 404, PAGE_HEADERS);
  // A mail scanner opens links nobody reads, which only makes the share going on look lower.
  if (!link.sample_data) await queue(c, { found_opened: true });
  return c.body(questionPage(link), 200, PAGE_HEADERS);
});

foundRoutes.post("/:token", async (c) => {
  const link = await linkOf(c);
  if (!link) return c.body(NOT_WORKING, 404, PAGE_HEADERS);
  let tapped: unknown;
  try {
    tapped = (await c.req.parseBody()).answer;
  } catch {
    tapped = undefined;
  }
  await queue(c, {
    found: {
      action_id: link.action_id,
      ...(link.sample_data && { sample_data: true }),
      ...readTap(tapped),
    },
  });
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  return c.redirect(link.form, 303);
});

/** The message the question's route queued for `recordFound`, or null where the body is not one. */
export function readFoundMessage(body: unknown): FoundMessage | null {
  return FoundMessageSchema.safeParse(body).data ?? null;
}

/** Counts what the question's route was told and queued. */
export async function recordFound(
  message: FoundMessage,
  { store }: { store: Store },
): Promise<"opened" | FoundOutcome> {
  if ("found_opened" in message) {
    await store.recordFoundOpened();
    return "opened";
  }
  const { action_id, answer, assistant } = message.found;
  return store.recordFoundAnswer(
    action_id,
    { answer, assistant },
    { sample: message.found.sample_data === true },
  );
}
