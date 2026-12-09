import {
  type NameCount,
  namesMatch,
  type PublicAudit,
  SURFACES,
  type Surface,
  tallyNames,
} from "@nearcited/shared";

/** How long a report may sit unfinished before the page stops waiting for the rest of it. */
export const AUDIT_WAIT_MS = 20 * 60 * 1000;

/** The assistants the report covers, in the product's usual order. */
export function auditSurfaces(audit: PublicAudit): Surface[] {
  const seen = new Set(
    audit.prompts.flatMap((prompt) => (prompt.cells ?? []).map((cell) => cell.surface)),
  );
  return SURFACES.filter((surface) => seen.has(surface));
}

/** How many answers the report is built from so far. */
export function auditAnswers(audit: PublicAudit): number {
  return audit.prompts.reduce(
    (sum, prompt) => sum + (prompt.cells ?? []).reduce((inner, cell) => inner + cell.checks, 0),
    0,
  );
}

/** How many times each question was put to each assistant, for the report's opening line. */
export function auditTimesEach(samples: number): string {
  return samples === 1 ? "once each" : `${samples} times each`;
}

/** The line over the quoted answers: one of several, or the only one there was. */
export function auditQuotesIntro(samples: number): string {
  return samples === 1
    ? "What each assistant answered to each question."
    : `One answer of the ${samples} for each question and assistant.`;
}

/**
 * Who else was named across the whole report, most often first, spellings of one counted
 * together. A spelling of the business itself, which an older report may hold, is left out.
 */
export function auditCompetitors(audit: PublicAudit, limit = 8): NameCount[] {
  return tallyNames(
    audit.prompts
      .flatMap((prompt) => (prompt.cells ?? []).flatMap((cell) => cell.competitors))
      .filter(({ name }) => !namesMatch(name, audit.business_name)),
    limit,
  );
}

/**
 * Whether the page should keep asking for the rest of the report. A prompt whose checks failed
 * for good never reports, so the page gives up waiting after a while and shows what there is.
 */
export function auditPending(audit: PublicAudit, now: Date): boolean {
  return (
    audit.status === "queued" &&
    now.getTime() - new Date(audit.created_at).getTime() < AUDIT_WAIT_MS
  );
}
