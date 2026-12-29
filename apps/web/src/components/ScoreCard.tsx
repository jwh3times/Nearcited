import { SURFACE_LABELS, type TierChange } from "@nearcited/shared";
import { type PointerEvent, type ReactNode, useState } from "react";
import { formatDate } from "../lib/format";
import { type Rate, scoreChange, signed } from "../lib/summary";
import { nearestScan, plotTrend, type TrendPoint } from "../lib/trend";

const WIDTH = 320;
const HEIGHT = 120;
const TICKS = [0, 50, 100];
/** The ring's radius and its length, which the score fills a share of. */
const RING = 62;
const AROUND = 2 * Math.PI * RING;

const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

/** What a change of tier means for the line: "ChatGPT on a stronger model from here". */
const tierNote = ({ surface, tier }: TierChange) =>
  tier === "stronger"
    ? `${SURFACE_LABELS[surface]} on a stronger model from here`
    : `${SURFACE_LABELS[surface]} back on the standard model from here`;

interface ScoreCardProps {
  /** The score after each scan, oldest first. Not empty. */
  trend: TrendPoint[];
  /** How often the business was named across the answers the score is counted over. */
  named: Rate;
  /** What the score is counted over: "Last 7 scans · ChatGPT, Claude, Google". */
  windowLabel: string;
}

/**
 * The visibility score at the top of the Overview, and how it has moved. Each point is the score
 * over the window of scans that scan closed, so the line is already a rolling figure, on a fixed
 * 0 to 100 axis.
 */
export function ScoreCard({ trend, named, windowLabel }: ScoreCardProps) {
  const [pickedId, pick] = useState<string | null>(null);
  const latest = trend[trend.length - 1];
  const first = trend[0];
  if (!latest || !first) return null;

  const change = scoreChange(trend);
  const points = plotTrend(trend, WIDTH, HEIGHT);
  const last = points[points.length - 1];
  const pickedIndex = points.findIndex((point) => point.id === pickedId);
  const index = pickedIndex < 0 ? points.length - 1 : pickedIndex;
  const selected = points[index];
  const describe = (point: TrendPoint) =>
    [formatDate(point.at), `${point.score} of 100`, ...point.changes.map(tierNote)].join(" · ");
  function selectAt(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const nearest = nearestScan(points, ((event.clientX - rect.left) / rect.width) * WIDTH);
    pick(points[nearest]?.id ?? null);
  }
  const line = points
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x},${point.y}`)
    .join(" ");
  // A stronger model can name the business more or less often, so where the model changed is
  // marked on the line: the score starts again there for that assistant.
  const marked = points.filter((point) => point.changes.length > 0);
  const direction = change && change.by > 0 ? "up" : change && change.by < 0 ? "down" : "level";

  return (
    <VisibilityHero
      score={latest.score}
      line={named.rate !== null && <NamedLine named={named} />}
      chips={
        <>
          {change && (
            <span className={`vis-chip vis-change ${direction}`}>
              {direction !== "level" && (
                <span aria-hidden="true">{direction === "up" ? "▲" : "▼"} </span>
              )}
              {signed(change.by)} in {change.scans} {change.scans === 1 ? "scan" : "scans"}
            </span>
          )}
          <span className="vis-chip">{windowLabel}</span>
        </>
      }
      chart={
        points.length > 1 && last && selected ? (
          <div className="vis-chart">
            <div className="chart-space" aria-hidden="true">
              {/* Reserve the tallest readout even when several model notes wrap. */}
              {points.map((point) => (
                <span key={point.id} className={point === selected ? "chart-readout" : undefined}>
                  {describe(point)}
                </span>
              ))}
            </div>
            <div
              className="chart-plot"
              role="slider"
              tabIndex={0}
              aria-label="Visibility by scan"
              aria-valuemin={1}
              aria-valuemax={points.length}
              aria-valuenow={index + 1}
              aria-valuetext={describe(selected)}
              onKeyDown={(event) => {
                const moves: Record<string, number> = {
                  ArrowLeft: index - 1,
                  ArrowDown: index - 1,
                  ArrowRight: index + 1,
                  ArrowUp: index + 1,
                  Home: 0,
                  End: points.length - 1,
                };
                const next = moves[event.key];
                if (next === undefined) return;
                event.preventDefault();
                const target = Math.max(0, Math.min(next, points.length - 1));
                pick(points[target]?.id ?? null);
              }}
              onBlur={() => pick(null)}
              onPointerMove={(event) => {
                if (event.pointerType !== "touch") selectAt(event);
              }}
              onPointerUp={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                selectAt(event);
              }}
              onPointerLeave={(event) => {
                if (event.pointerType !== "touch") pick(null);
              }}
            >
              {TICKS.map((tick) => (
                <span
                  key={tick}
                  aria-hidden="true"
                  className="chart-tick small muted"
                  style={{ bottom: `${tick}%` }}
                >
                  {tick}
                </span>
              ))}
              <svg
                className="chart"
                viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {TICKS.map((tick) => {
                  const y = HEIGHT - (tick / 100) * HEIGHT;
                  return <line key={tick} className="chart-grid" x1={0} x2={WIDTH} y1={y} y2={y} />;
                })}
                <path className="chart-area" d={`${line} L${last.x},${HEIGHT} L0,${HEIGHT} Z`} />
                {marked.map((point) => (
                  <line
                    key={point.id}
                    className="chart-mark"
                    x1={point.x}
                    x2={point.x}
                    y1={0}
                    y2={HEIGHT}
                  />
                ))}
                <path className="chart-line" d={line} />
              </svg>
              <span
                aria-hidden="true"
                className="chart-cursor"
                style={{ left: `${(selected.x / WIDTH) * 100}%` }}
              >
                <span style={{ top: `${(selected.y / HEIGHT) * 100}%` }} />
              </span>
            </div>
            <div className="chart-axis small muted">
              <span>{day.format(new Date(first.at))}</span>
              <span>{day.format(new Date(latest.at))}</span>
            </div>
            {marked.length > 0 && (
              <ul className="chart-notes small muted">
                {marked.map((point) => (
                  <li key={point.id}>
                    {day.format(new Date(point.at))}: {point.changes.map(tierNote).join("; ")}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p className="small muted">
            The chart of visibility over time starts with the second scan.
          </p>
        )
      }
      table={
        points.length > 1 && (
          <details className="as-table">
            <summary>Show as a table</summary>
            <table>
              <thead>
                <tr>
                  <th scope="col">Scan finished</th>
                  <th scope="col">Visibility, of 100</th>
                  <th scope="col">Model</th>
                </tr>
              </thead>
              <tbody>
                {[...trend].reverse().map((point) => (
                  <tr key={point.id}>
                    <td>{formatDate(point.at)}</td>
                    <td>{point.score}</td>
                    <td>{point.changes.map(tierNote).join("; ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )
      }
    />
  );
}

/** How often the window's answers named the business, with the share beside it. */
function NamedLine({ named }: { named: Rate }) {
  return (
    <p className="vis-line">
      Named in {named.mentions} of {named.checks} answers{" "}
      <span className="vis-share">{Math.round((named.rate ?? 0) * 100)}%</span>
    </p>
  );
}

/**
 * The hero's frame: the score in its ring, what it says, and the chart beside it. With no score,
 * the frame holds the reason there is none in place of the ring and the chart.
 */
export function VisibilityHero({
  score,
  line,
  chips,
  chart,
  table,
}: {
  score: number | null;
  line?: ReactNode;
  chips?: ReactNode;
  chart?: ReactNode;
  table?: ReactNode;
}) {
  return (
    <section className="card vis-hero" aria-labelledby="visibility-title">
      <div className="vis-top">
        {score !== null && (
          <svg
            className="vis-ring"
            viewBox="0 0 148 148"
            role="img"
            aria-label={`Visibility ${score} of 100`}
          >
            <circle className="vis-ring-track" cx={74} cy={74} r={RING} />
            <circle
              className="vis-ring-fill"
              cx={74}
              cy={74}
              r={RING}
              strokeDasharray={`${(Math.max(0, Math.min(100, score)) / 100) * AROUND} ${AROUND}`}
              transform="rotate(-90 74 74)"
            />
            <text className="vis-ring-score" x={74} y={80} textAnchor="middle">
              {score}
            </text>
            <text className="vis-ring-of" x={74} y={102} textAnchor="middle">
              / 100
            </text>
          </svg>
        )}
        <div className="vis-words">
          <h2 id="visibility-title" className="eyebrow">
            Visibility
          </h2>
          {line}
          {chips && <div className="vis-chips">{chips}</div>}
        </div>
        {chart}
      </div>
      {table}
    </section>
  );
}
