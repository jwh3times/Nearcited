import type { LocationDetail } from "@nearcited/shared";
import { scanCount } from "../lib/format";
import { kindLegend } from "../lib/sources";
import { KindLabel } from "./KindLabel";
import { SourceTable } from "./SourceTable";

/**
 * A location's Sources tab: the sites the assistants read before answering, each with its kind,
 * and beneath them what each kind in the table means for the business.
 */
export function SourcesTab({ scanWindow }: { scanWindow: LocationDetail["window"] }) {
  const { sources } = scanWindow;
  // With only the business's own site cited, there is no kind to explain.
  const legend = kindLegend(sources);
  return (
    <div className="sources-tab">
      <div className="sources-head">
        <h2>Where the answers come from</h2>
        <p className="sources-sub">
          {sources.length > 0
            ? `The sites the assistants read before answering, over the last ${scanCount(scanWindow.scans)}. A site read often in answers that never name you is the first place to check your listing.`
            : "No sources yet. They appear once a scan's answers say which sites they read."}
        </p>
      </div>
      {sources.length > 0 && (
        <>
          <div className="card sources-card">
            <SourceTable sources={sources} answers={scanWindow.answers} withKind />
          </div>
          {legend.length > 0 && (
            <dl className="sources-legend">
              {legend.map((kind) => (
                <div key={kind.label} className="sources-kind">
                  <dt>
                    <KindLabel label={kind.label} known={kind.known} />
                  </dt>
                  <dd>{kind.meaning}</dd>
                </div>
              ))}
            </dl>
          )}
        </>
      )}
    </div>
  );
}
