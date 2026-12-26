import type { PolicyText } from "./PolicyPage";
import { PrivacyDecember2026 } from "./PrivacyDecember2026";
import { PrivacyDraft } from "./PrivacyDraft";
import { PrivacyOctober2026 } from "./PrivacyOctober2026";

/**
 * Every version of the privacy policy that readers may be shown. Never edit the words of one here:
 * write the next version. Publishing one is `docs/architecture.md`, "Publishing a policy version".
 */
export const PRIVACY_VERSIONS: PolicyText[] = [
  {
    effective_on: "2026-10-31",
    approved_on: null,
    summary:
      "What Nearcited collects, why, who else handles it, and how to have it corrected or deleted. Nearcited is about businesses, not people, and collects little about either.",
    Body: PrivacyOctober2026,
  },
  {
    effective_on: "2026-12-17",
    approved_on: null,
    summary:
      "How Nearcited handles information about businesses, their customers and people visiting their websites.",
    Body: PrivacyDecember2026,
  },
];

/** The next version, waiting for counsel. Only the operator can open it (`LegalDrafts`). */
export const PRIVACY_DRAFT: PolicyText = {
  effective_on: null,
  approved_on: null,
  summary:
    "How Nearcited handles information about businesses, their customers and people visiting their websites.",
  Body: PrivacyDraft,
};
