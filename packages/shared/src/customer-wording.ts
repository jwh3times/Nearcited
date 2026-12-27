/**
 * What a customer reads when they ask for a review email: the consent page and the email with their
 * code. The review email itself is `reviewInvitation`. The owner's preview and the pages and emails
 * themselves are made from the same words here, so an owner approves what a customer sees.
 *
 * One edition covers all three. Changing any of them materially takes a new edition: a migration
 * that moves `customer_wording()` to it and retires the approvals of the one before, and the old
 * consent wording kept in `apps/api/src/review-verification.ts` for disputes. Everything said here
 * has to match what the code does, and counsel approves it before a real customer is asked. One
 * thing is true only in the simulation so far: the deployed Worker refuses all mail, so it has to
 * read a STOP reply before a real code email promises one.
 */
export const CUSTOMER_WORDING_VERSION = "2026-12-26";

/** What every invitation asks, and its two choices. */
export const REVIEW_CHOICE = {
  question: "Would you like to leave a review?",
  note: "Honest feedback on Google, positive or negative, is optional and has no effect on your service.",
  now: "Leave a review now",
  later: "Email me a review link tomorrow",
} as const;

/** The consent page's words for one business, as plain text. */
export function consentWording({ business, zone }: { business: string; zone: string }) {
  return {
    explained: [
      `Nearcited handles this email for ${business}. If ${business} approves your request, we send you one email with a link to its Google review form, unless we sent you one for it in the last twelve months. On the way there we ask how you found ${business}. You can skip the question.`,
      `First we email you a code, to check that you can read mail at this address. The code lasts ten minutes, until local midnight at the latest.`,
      `Until the review email is sent, you can cancel this request here once your address is verified, or from the link in the code email. That link and the one in the review email can also stop all review requests from ${business} at every location.`,
      `If you don’t verify your address, we delete it within 15 minutes of your last chance to enter the code, which is never later than midnight. If you do, we delete it when the request is sent, cancelled or expires.`,
      `We keep a record of your request, without your address, for three years, or longer if it is disputed. We also keep codes made from your address, to honor a stop and so that ${business} doesn’t ask you twice in twelve months. Our email provider and our backups keep their own copies for a time.`,
    ],
    consent: `I agree to receive one review request from ${business} through Nearcited tomorrow at about 10 a.m. in the business’s local time (${zone}). I can cancel before it is sent.`,
    eligible: "I am at least 18 years old and live in North Carolina.",
    privacy: "Privacy notice",
    request: "Request a verification code",
  };
}

/** The email with the code. It asks for no review. */
export function verificationEmail({
  business,
  code,
  stop,
  privacy,
}: {
  business: string;
  code: string;
  stop: string;
  privacy: string;
}) {
  return [
    `Your Nearcited verification code is ${code}. It expires in ten minutes or at local midnight, whichever comes first. If you didn't request it, ignore this message.`,
    `Cancel this request or stop all review requests from ${business} at ${stop}`,
    `You can also reply STOP to stop all review requests from this business.`,
    `Privacy: ${privacy}`,
  ].join("\n");
}
