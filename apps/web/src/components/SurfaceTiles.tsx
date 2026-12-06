import { isGoogle, type ScanWindow, SURFACE_LABELS, type Surface } from "@nearcited/shared";
import { positionRange, surfaceChange } from "../lib/prompt-tiles";
import { surfaceRates } from "../lib/summary";

/**
 * One tile per surface: how often it named the business over the window, how that moved since the
 * window the scan `earlier.scans_back` back closed, and on the map pack and organic results where
 * it usually placed the business.
 */
export function SurfaceTiles({ window, surfaces }: { window: ScanWindow; surfaces: Surface[] }) {
  return (
    <section aria-label="By surface">
      <dl className="prompts-tiles">
        {surfaceRates(window.cells, surfaces).map((rate) => {
          const { surface, checks, mentions } = rate;
          const notShown = window.cells
            .filter((cell) => cell.surface === surface)
            .reduce((sum, cell) => sum + cell.not_shown, 0);
          const change = surfaceChange(window.cells, window.earlier, surface);
          const direction = !change || change.by === 0 ? "level" : change.by > 0 ? "up" : "down";
          const range = positionRange(window.cells, surface);
          return (
            <div key={surface} className="prompts-tile">
              <dt>{SURFACE_LABELS[surface]}</dt>
              <dd className="prompts-big">
                {rate.rate === null ? "—" : `${Math.round(rate.rate * 100)}%`}
              </dd>
              {checks > 0 && (
                <dd>
                  {mentions} of {checks}
                </dd>
              )}
              {isGoogle(surface) && notShown > 0 && (
                <dd className="muted">
                  {notShown} {notShown === 1 ? "search" : "searches"} showed none
                </dd>
              )}
              {change && (
                <dd className={`change ${direction}`}>
                  {direction !== "level" && (
                    <span aria-hidden="true">{direction === "up" ? "▲" : "▼"} </span>
                  )}
                  {change.text}
                </dd>
              )}
              {range && <dd className="muted">{range}</dd>}
            </div>
          );
        })}
      </dl>
    </section>
  );
}
