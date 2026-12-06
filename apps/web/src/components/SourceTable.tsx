import type { SourceSummary } from "@nearcited/shared";
import { kindCell } from "../lib/sources";
import { KindLabel } from "./KindLabel";
import { Labelled } from "./Labelled";

interface SourceTableProps {
  sources: SourceSummary[];
  /** How many answers the counts are out of. */
  answers: number;
  /**
   * Draws the table as a location's Sources tab does: with the Kind column, the own site's mark
   * as a tag, and its bar in the ok colour beside the others' muted ones. The public audit leaves
   * it off and keeps its three columns and today's look (#373).
   */
  withKind?: boolean;
}

/**
 * The sites the answers were built from. The links are the pages the assistants cited, which the
 * providers' terms require to be shown wherever their answers are used.
 */
export function SourceTable({ sources, answers, withKind = false }: SourceTableProps) {
  const columns = withKind
    ? "minmax(10rem,1fr) 12.5rem minmax(11rem,1.2fr) 9.5rem"
    : "minmax(10rem,1fr) minmax(12.5rem,1.4fr) 9.5rem";
  return (
    <div className="gtable-scroll">
      <div
        className="gtable stacks"
        style={{ "--cols": columns, "--min": withKind ? "47rem" : "35rem" } as never}
      >
        <div className="gtable-head">
          <span>Site</span>
          {withKind && <span>Kind</span>}
          <span>Cited in</span>
          <span>Named you</span>
        </div>
        {sources.map((source) => (
          <div key={source.host} className="gtable-row">
            <span className="stack-tight">
              {source.urls[0] ? (
                <a
                  className="ellipsis"
                  href={source.urls[0]}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                >
                  {source.host}
                </a>
              ) : (
                <span className="ellipsis">{source.host}</span>
              )}
              {source.own &&
                (withKind ? (
                  <span className="tag ok">your site</span>
                ) : (
                  <span className="mono muted">your site</span>
                ))}
            </span>
            {withKind && (
              <Labelled label="Kind">
                <KindLabel {...kindCell(source)} />
              </Labelled>
            )}
            <Labelled label="Cited in" wide>
              <span className="cited">
                <span className={withKind ? (source.own ? "bar ok" : "bar") : "bar ink"}>
                  <i
                    style={{ width: `${answers === 0 ? 0 : (source.answers / answers) * 100}%` }}
                  />
                </span>
                <span className="mono">
                  {source.answers} of {answers}
                </span>
              </span>
            </Labelled>
            <Labelled label="Named you">
              {source.named > 0 ? (
                <span className="soft-ok">
                  In {source.named} of {source.answers}
                </span>
              ) : (
                <span className="none bad">
                  <span className="ring" aria-hidden="true" />
                  In none of {source.answers}
                </span>
              )}
            </Labelled>
          </div>
        ))}
      </div>
    </div>
  );
}
