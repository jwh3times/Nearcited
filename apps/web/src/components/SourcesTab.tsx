import type { LocationDetail } from "@nearcited/shared";
import { scanCount } from "../lib/format";
import { SourceTable } from "./SourceTable";

/** A location's Sources tab: the sites the assistants read before answering. */
export function SourcesTab({ scanWindow }: { scanWindow: LocationDetail["window"] }) {
  return (
    <>
      <h2>Where the answers come from</h2>
      {scanWindow.sources.length > 0 ? (
        <>
          <p className="intro">
            The sites the assistants read before answering, over the last{" "}
            {scanCount(scanWindow.scans)}. A site read often in answers that never name you is the
            first place to check your listing.
          </p>
          <SourceTable sources={scanWindow.sources} answers={scanWindow.answers} />
        </>
      ) : (
        <p className="lede">
          No sources yet. They appear once a scan's answers say which sites they read.
        </p>
      )}
    </>
  );
}
