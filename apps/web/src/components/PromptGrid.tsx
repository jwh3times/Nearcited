import {
  type CheckOutcome,
  type QueryKind,
  type ScanResult,
  type ScanWindow,
  SURFACE_LABELS,
  type Surface,
  type TrackedQuery,
} from "@nearcited/shared";
import { buildMatrix, historyWords, type MatrixCell, readCell } from "../lib/matrix";
import { Labelled } from "./Labelled";
import { RateCell } from "./RateCell";

const GROUP_HEADINGS: Record<QueryKind, string> = {
  ai_prompt: "Asked of assistants",
  search_keyword: "Searched on Google",
};

const FIRST_COLUMN: Record<QueryKind, string> = {
  ai_prompt: "Prompt",
  search_keyword: "Keyword",
};

/** How to read a cell, over the scans the window actually holds. */
function legend({ scans, size }: ScanWindow): string | null {
  if (scans === 0) return null;
  if (scans === 1) {
    return `One scan so far. These become "named in x of y" as more come in, up to the last ${size}.`;
  }
  const building = scans < size ? `, building up to ${size}` : "";
  return `Each cell: named in x of the last ${scans} checks${building} · dots oldest to latest`;
}

interface Props {
  queries: TrackedQuery[];
  results: ScanResult[];
  window: ScanWindow;
  /** The surfaces a scan checks right now. */
  surfaces: readonly Surface[];
  /** Left out where the reader may not change anything, and the Retire buttons with it. */
  onRetire?: (queryId: string) => void;
}

/** One card per query kind: queries down the side, surfaces across the top. */
export function PromptGrid({ queries, results, window, surfaces, onRetire }: Props) {
  const cellLegend = legend(window);
  return buildMatrix(queries, results, window, surfaces).map((group) => {
    const columns = `minmax(13.75rem,1fr) ${
      group.surfaces.length > 0
        ? group.surfaces.map(() => "minmax(8.5rem,11rem)").join(" ")
        : "23.75rem"
    } 4rem`;
    const titleId = `prompts-${group.kind}`;
    return (
      <section key={group.kind} className="card prompts-card" aria-labelledby={titleId}>
        <div className="prompts-card-head">
          <h3 id={titleId}>{GROUP_HEADINGS[group.kind]}</h3>
          {cellLegend && <span className="small muted">{cellLegend}</span>}
        </div>
        <div className="gtable-scroll">
          <div
            className="gtable stacks"
            style={
              {
                "--cols": columns,
                "--min": group.surfaces.length > 2 ? "56rem" : "38.75rem",
              } as never
            }
          >
            <div className="gtable-head">
              <span>{FIRST_COLUMN[group.kind]}</span>
              {group.surfaces.map((surface) => (
                <span key={surface}>{SURFACE_LABELS[surface]}</span>
              ))}
              {group.surfaces.length === 0 && <span />}
              <span className="visually-hidden">Retire</span>
            </div>
            {group.rows.map((row) => (
              <div key={row.query.id} className="gtable-row">
                <span className="prompts-query">“{row.query.text}”</span>
                {row.cells.map((cell) => (
                  <Labelled key={cell.surface} label={SURFACE_LABELS[cell.surface]}>
                    <Cell cell={cell} />
                  </Labelled>
                ))}
                {row.cells.length === 0 && (
                  <span className="small muted">
                    {group.kind === "ai_prompt"
                      ? "No assistant is set up to check this"
                      : "Google results aren't checked yet"}
                  </span>
                )}
                {onRetire ? (
                  <button
                    type="button"
                    className="link"
                    aria-label={`Retire "${row.query.text}"`}
                    onClick={() => onRetire(row.query.id)}
                  >
                    Retire
                  </button>
                ) : (
                  <span />
                )}
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  });
}

/**
 * One answer is a sample, so a cell leads with how often the business was named over the recent
 * scans and puts the latest answer beside it. Everything is said in words and figures, so the
 * shade is never the only signal.
 */
function Cell({ cell }: { cell: MatrixCell }) {
  const reading = readCell(cell);
  if (reading.kind === "not_checked") return <span className="small muted">Not checked</span>;
  const { rate } = cell;

  return (
    <span className="acell">
      {reading.kind === "nothing_shown" ? (
        <span className="none">{reading.text}</span>
      ) : reading.mentions > 0 ? (
        <span className="top">
          <RateCell rate={reading.mentions / reading.checks} chip>
            {`${reading.mentions} of ${reading.checks}`}
          </RateCell>
          {reading.latest}
        </span>
      ) : (
        <span className="none">
          <span className="ring" aria-hidden="true" />0 of {reading.checks}
          {reading.latest_not_shown && ` · ${reading.latest}`}
        </span>
      )}
      {rate && rate.history.length > 1 && <History checks={rate.history} />}
    </span>
  );
}

const DOT_CLASSES: Record<CheckOutcome, string> = {
  named: "history-hit",
  not_named: "history-miss",
  not_shown: "history-none",
};

/**
 * How this prompt has moved on this surface: one dot per recent scan, oldest on the left. A
 * search where Google showed nothing is a dot of its own, so it is not read as a miss.
 */
function History({ checks }: { checks: CheckOutcome[] }) {
  return (
    <span className="history" role="img" aria-label={historyWords(checks)}>
      {checks.map((outcome, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: dots are positional and never reorder
        <span key={index} className={DOT_CLASSES[outcome]} />
      ))}
    </span>
  );
}
