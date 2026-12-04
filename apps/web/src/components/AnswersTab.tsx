import { isCounted, type LocationDetail, SURFACE_LABELS } from "@nearcited/shared";
import { nothingShownLine } from "../lib/matrix";
import { Quote } from "./Quote";

/** A location's Answers tab: what the latest scan's answers said, with what they cited. */
export function AnswersTab({ detail }: { detail: LocationDetail }) {
  const { location, queries, latest_scan: scan } = detail;
  const results = scan?.status === "succeeded" ? scan.results : [];
  // A search where Google showed nothing counts neither way, so it is said apart (ADR 0024).
  const nothingShown = results.filter((result) => !isCounted(result));
  const excerpts = results.filter((result) => result.answer_excerpt);
  const promptOf = (id: string) => queries.find((query) => query.id === id)?.text;

  return (
    <>
      <h2>What the answers said</h2>
      {excerpts.length + nothingShown.length > 0 ? (
        <>
          {excerpts.length > 0 && (
            <div className="quotes">
              {excerpts.map((result) => (
                <Quote
                  key={result.id}
                  assistant={SURFACE_LABELS[result.surface]}
                  prompt={promptOf(result.tracked_query_id)}
                  excerpt={result.answer_excerpt ?? ""}
                  name={location.name}
                  citedUrls={result.cited_urls}
                />
              ))}
            </div>
          )}
          {nothingShown.length > 0 && (
            <ul className="facts">
              {nothingShown.map((result) => (
                <li key={result.id}>
                  <span className="small muted">
                    {nothingShownLine(result, promptOf(result.tracked_query_id))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="lede">No answers yet. They appear here after the next scan.</p>
      )}
    </>
  );
}
