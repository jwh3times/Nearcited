import type { Location, OwnReviewSuspension, ReviewSuspension } from "@nearcited/shared";
import { CONTACT_EMAIL } from "./legal";

type Reason = ReviewSuspension["reason"];

/** The operator's own names for the reasons. */
export const REASONS: Record<Reason, string> = {
  consent: "Consent that wasn’t the customer’s own",
  manipulation: "Choosing, paying or steering customers",
  abuse: "Repeated breach of the terms",
  volume: "More invitations than customers explain",
  exclusions: "A pattern in who is left out",
  complaints: "Too many bounces or spam reports",
  opt_outs: "Marketing stops not carried out",
  incident: "Incident or suspected breach",
  recovery: "Database restored from a backup",
};

const WAIT = "There is nothing for you to correct. We’ll lift this once it’s safe.";
/** What an owner is told was wrong, and what puts it right. */
const EXPLAINED: Record<Reason, { why: string; fix: string }> = {
  consent: {
    why: "We found requests that a customer doesn’t seem to have asked for themselves.",
    fix: "Let each customer open the link and agree on their own device. Tell us how you do that now.",
  },
  manipulation: {
    why: "We found signs that customers were chosen, rewarded or steered toward good reviews.",
    fix: "Offer the link to every customer after a completed visit, with nothing in return. Tell us how you make sure of it.",
  },
  abuse: {
    why: "Review requests were used against our terms more than once.",
    fix: "Tell us what happened each time and what now stops it from happening again.",
  },
  volume: {
    why: "We found far more invitations than your completed visits seem to explain.",
    fix: "Make one link for each completed visit. Tell us where the extra ones came from.",
  },
  exclusions: {
    why: "The customers left out of review requests follow a pattern we can’t explain.",
    fix: "Leave a customer out only for one of the listed reasons, never for what they might say. Tell us how you decided.",
  },
  complaints: {
    why: "Too many requests bounced or were reported as spam.",
    fix: "Check that customers type their own address and expect the email. Tell us what you changed.",
  },
  opt_outs: {
    why: "Customers asked to stop your other marketing, and we couldn’t confirm that it stopped.",
    fix: "Carry out each stop in your own tools. Tell us when that was done.",
  },
  incident: { why: "We’re looking into a problem with review requests.", fix: WAIT },
  recovery: { why: "We restored our records and are checking them.", fix: WAIT },
};

const LIFTED: Record<NonNullable<OwnReviewSuspension["lift_reason"]>, string> = {
  corrected: "You corrected what was wrong.",
  in_error: "We suspended them in error.",
  resolved: "The problem behind this is resolved.",
};
/** Why an appeal was turned down, in words both sides read. */
export const TURNED_DOWN = {
  not_corrected: "The problem isn’t corrected yet",
  unsupported: "The evidence doesn’t show what changed",
} as const;
/** Why a suspension is lifted, as the operator chooses it. */
export const LIFTS = {
  corrected: "Corrected",
  in_error: "Suspended in error",
  resolved: "Problem resolved",
} as const;

const PLACES: Record<OwnReviewSuspension["scope"], string> = {
  location: "at this location",
  organization: "at all your locations",
  service: "for every business",
  business: "for this business",
};

/** One suspension in an owner's words: what stopped, why, and what puts it right. */
export function explained(s: OwnReviewSuspension): { title: string; why: string; fix: string } {
  if (s.lifted_at && s.lift_reason)
    return {
      title: `Review requests are reinstated ${PLACES[s.scope]}`,
      why: LIFTED[s.lift_reason],
      fix: "Nothing that was cancelled is sent. Make a new link after a customer’s next completed visit, and they choose again.",
    };
  const title = `Review requests are suspended ${PLACES[s.scope]}`;
  if (!s.reason)
    return {
      title,
      why: "This business was restricted under another account.",
      fix: `Write to ${CONTACT_EMAIL} about it. We can’t show another account’s details here.`,
    };
  return { title, ...EXPLAINED[s.reason] };
}

/** Whether anything still suspends a location. */
export const suspended = (all: readonly OwnReviewSuspension[]): boolean =>
  all.some((s) => s.lifted_at === null);

/** The suspensions in force that were made for a location, its organization or everyone. */
export const reaching = (
  all: readonly ReviewSuspension[],
  location: Pick<Location, "id" | "organization_id">,
): ReviewSuspension[] =>
  all.filter(
    (s) =>
      s.lifted_at === null &&
      (s.scope === "service" ||
        (s.scope === "organization" && s.organization_id === location.organization_id) ||
        s.location_id === location.id),
  );
