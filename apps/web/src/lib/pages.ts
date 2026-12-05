import { MIN_ANSWERS_SINCE, type PageTask, type PromptCount } from "@nearcited/shared";

const answers = (count: number) => (count === 1 ? "1 answer" : `${count} answers`);
const named = ({ named, answers: of }: PromptCount) => `Named in ${named} of ${answers(of)}`;

/** One tile of a page task's proof: what it counts, and what the scans saw. */
export interface ProofTile {
  label: string;
  value: string;
}

/**
 * What the scans saw of a page's prompt before its task was marked done on `day`, and since, as
 * the tiles that show it: how many answers to it named the business, and, once somebody said where
 * the page is, how many since cited it. Null until it is marked. Nothing here says the page caused
 * anything.
 */
export function pageProof(
  task: Pick<PageTask, "before" | "since">,
  day: string,
): { before: ProofTile; since: ProofTile; cited: ProofTile | null } | null {
  const { before, since } = task;
  if (!before || !since) return null;
  const early = since.answers < MIN_ANSWERS_SINCE;
  return {
    before: {
      label: "Before",
      value:
        before.answers === 0
          ? "No answer to this prompt in the scans before."
          : `${named(before)} to this prompt.`,
    },
    since: {
      label: `Since ${day}`,
      value: early
        ? `Too early to say. ${since.answers === 0 ? "No answer" : "Only 1 answer"} to it yet.`
        : `${named(since)}.`,
    },
    cited:
      since.cited === null || early
        ? null
        : {
            label: "Cited the page",
            value: `${since.cited} of the ${answers(since.answers)} since.`,
          },
  };
}
