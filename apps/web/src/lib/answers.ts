import {
  isCounted,
  type ScanResult,
  SURFACE_LABELS,
  SURFACES,
  type Surface,
} from "@nearcited/shared";

/**
 * Which of the latest scan's answers the Answers tab shows (issue #390): one surface's, those
 * that named the business or those that didn't, or both at once. Null is no filter on that side.
 */
export interface AnswersFilter {
  surface: Surface | null;
  named: boolean | null;
}

export const NO_FILTER: AnswersFilter = { surface: null, named: null };

/** What the tab shows: the quoted answers, and the searches Google showed nothing for. */
export interface AnswersShown {
  quotes: ScanResult[];
  nothingShown: ScanResult[];
}

/**
 * The results the tab shows, filtered in the browser. A ranking (the map pack, organic results)
 * has no words to quote, so the tab leaves it out. A search Google showed nothing for counts
 * neither way (ADR 0024), so a Named or Not named filter leaves it out too.
 */
export function filterAnswers(results: readonly ScanResult[], filter: AnswersFilter): AnswersShown {
  const onSurface = results.filter(
    (result) => filter.surface === null || result.surface === filter.surface,
  );
  return {
    quotes: onSurface.filter(
      (result) =>
        isCounted(result) &&
        Boolean(result.answer_excerpt) &&
        (filter.named === null || result.mentioned === filter.named),
    ),
    nothingShown: filter.named === null ? onSurface.filter((result) => !isCounted(result)) : [],
  };
}

/** One filter chip: what it says, whether it is pressed, and the filter pressing it gives. */
export interface AnswerChip {
  label: string;
  pressed: boolean;
  next: AnswersFilter;
}

/**
 * The chips above the answers: All, one for each surface the tab shows, then Named and Not named.
 * A surface and a naming may be on together. Pressing a chip that is on turns it off, and All
 * turns both off.
 */
export function answerChips(results: readonly ScanResult[], filter: AnswersFilter): AnswerChip[] {
  const all = filterAnswers(results, NO_FILTER);
  const surfaces = new Set([...all.quotes, ...all.nothingShown].map((result) => result.surface));
  const naming = (named: boolean): AnswerChip => ({
    label: namedLabel(named),
    pressed: filter.named === named,
    next: { ...filter, named: filter.named === named ? null : named },
  });
  return [
    {
      label: "All",
      pressed: filter.surface === null && filter.named === null,
      next: NO_FILTER,
    },
    ...SURFACES.filter((surface) => surfaces.has(surface)).map((surface) => ({
      label: SURFACE_LABELS[surface],
      pressed: filter.surface === surface,
      next: { ...filter, surface: filter.surface === surface ? null : surface },
    })),
    naming(true),
    naming(false),
  ];
}

/** Whether an answer named the business, as its chip and its tag both say it. */
export const namedLabel = (named: boolean): string => (named ? "Named" : "Not named");

/** How many answers and nothing-shown searches the tab lists. */
export const shownCount = (shown: AnswersShown): number =>
  shown.quotes.length + shown.nothingShown.length;

/** What the tab says in place of answers: before the first scan, and when the chips leave none. */
export const ANSWERS_EMPTY = {
  none: "No answers yet. They appear here after the next scan.",
  noMatch: "No answer matches. Choose All to see every answer.",
};

/** The tab's intro, with the latest scan's date as the app writes dates. */
export const answersIntro = (date: string): string =>
  `The latest answer to each prompt and keyword on each surface, from the scan of ${date}. Your name is highlighted wherever it appears.`;
