import type { MerchantSetup } from "@nearcited/shared";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { CustomerPreviews } from "../src/components/CustomerPreviews";
import { LegalDrafts } from "../src/pages/legal/LegalDrafts";

const setup: MerchantSetup = {
  review_id: "10000000-0000-4000-8000-000000000001",
  version: "2026-12-17",
  step: "preview",
  business: "Joe's Pizza",
  zone: "America/New_York",
  reply_email: "reply@example.com",
  postal_address: "1 Example Road, Raleigh NC 27601",
  destination: "https://g.page/r/joes/review",
  accepted_at: "2026-12-18T15:02:00Z",
  tested_at: null,
};
const words = (html: string) => html.replaceAll("&#x27;", "'").replaceAll("&quot;", '"');

it("previews the words the consent page and both emails use", () => {
  const page = words(
    renderToStaticMarkup(
      createElement(CustomerPreviews, { setup, origin: "https://app.example.com" }),
    ),
  );
  for (const said of [
    // The consent page, as `review-verification.test.ts` finds it on the page itself.
    "Honest feedback on Google, positive or negative, is optional",
    "If Joe's Pizza approves your request",
    "unless we sent you one for it in the last twelve months",
    "check that you can read mail at this address",
    "stop all review requests from Joe's Pizza at every location",
    "for three years, or longer if it is disputed",
    "I agree to receive one review request from Joe's Pizza through Nearcited",
    "in the business’s local time (America/New_York)",
    "I am at least 18 years old and live in North Carolina.",
    // The email with the code.
    "Your Nearcited verification code is 482615",
    "Cancel this request or stop all review requests from Joe's Pizza at https://app.example.com/opt-out/",
    // The review email.
    "Would you review Joe's Pizza on Google?",
    "Reply to reply@example.com",
    "1 Example Road, Raleigh NC 27601",
  ])
    expect(page).toContain(said);
  expect(page).not.toContain("24 hours");
  // An owner who approves it today may be asked again.
  expect(page).toContain("If this wording changes, we’ll ask you to approve it again.");
});

it("shows the operator both drafts, marked as not in force", () => {
  const page = words(renderToStaticMarkup(createElement(LegalDrafts)));
  expect(page).toContain("Not approved and not in effect");
  expect(page).toContain("What a review email involves");
  expect(page).toContain("Merchant agreement");
  // What the agreement in force leaves out: who enters the address, and what outlasts it.
  expect(page).toContain("Only the customer enters their email address");
  expect(page).toContain("for three years");
});
