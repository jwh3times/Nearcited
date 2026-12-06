import { type LocationDetail, SURFACE_LABELS } from "@nearcited/shared";
import { useState } from "react";
import {
  ANSWERS_EMPTY,
  answerChips,
  answersIntro,
  filterAnswers,
  NO_FILTER,
  shownCount,
} from "../lib/answers";
import { formatDate } from "../lib/format";
import { nothingShownLine } from "../lib/matrix";
import { Quote } from "./Quote";

/**
 * A location's Answers tab: what the latest scan's answers said, with what they cited, filtered
 * in the browser by surface and by whether they named the business (issue #390).
 */
export function AnswersTab({ detail }: { detail: LocationDetail }) {
  const { location, queries, latest_scan: scan } = detail;
  const [filter, setFilter] = useState(NO_FILTER);
  const results = scan?.status === "succeeded" ? scan.results : [];
  const hasAnswers = shownCount(filterAnswers(results, NO_FILTER)) > 0;
  const shown = filterAnswers(results, filter);
  const promptOf = (id: string) => queries.find((query) => query.id === id)?.text;

  return (
    <div className="answers">
      <div className="answers-head">
        <div className="answers-title">
          <h2>What the answers said</h2>
          <p className="answers-sub">
            {scan && hasAnswers
              ? answersIntro(formatDate(scan.finished_at ?? scan.created_at))
              : ANSWERS_EMPTY.none}
          </p>
        </div>
        {hasAnswers && (
          // biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a form's fieldset
          <div className="answers-chips" role="group" aria-label="Show">
            {answerChips(results, filter).map((chip) => (
              <button
                key={chip.label}
                type="button"
                className="answers-chip"
                aria-pressed={chip.pressed}
                onClick={() => setFilter(chip.next)}
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {shown.quotes.length > 0 && (
        <div className="answers-quotes">
          {shown.quotes.map((result) => (
            <Quote
              key={result.id}
              assistant={SURFACE_LABELS[result.surface]}
              prompt={promptOf(result.tracked_query_id)}
              excerpt={result.answer_excerpt ?? ""}
              name={location.name}
              citedUrls={result.cited_urls}
              named={result.mentioned}
            />
          ))}
        </div>
      )}
      {shown.nothingShown.length > 0 && (
        // A search where Google showed nothing counts neither way, so it is said apart (ADR 0024).
        <section className="answers-nothing" aria-labelledby="answers-nothing-title">
          <h3 id="answers-nothing-title" className="answers-nothing-title">
            Nothing shown
          </h3>
          <ul>
            {shown.nothingShown.map((result) => (
              <li key={result.id}>{nothingShownLine(result, promptOf(result.tracked_query_id))}</li>
            ))}
          </ul>
        </section>
      )}
      {hasAnswers && shownCount(shown) === 0 && (
        <p className="answers-sub">{ANSWERS_EMPTY.noMatch}</p>
      )}
    </div>
  );
}
