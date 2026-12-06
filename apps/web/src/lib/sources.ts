import { type SourceKind, type SourceSummary, sourceKind } from "@nearcited/shared";
import { KIND_LABELS } from "./tasks";

/**
 * What the Sources table's Kind column says about a cited site, worked out from its host by the
 * shared source-kind rule (#373). A site off the list is not known, and is shown muted, not tagged.
 */
export function kindCell(source: Pick<SourceSummary, "host" | "own">): {
  label: string;
  known: boolean;
} {
  if (source.own) return { label: "Your website", known: true };
  const kind = sourceKind(source.host);
  return { label: KIND_LABELS[kind], known: kind !== "unknown" };
}

/** What each kind means for the owner, in the words decided on #373. */
const KIND_MEANINGS: Record<SourceKind, string> = {
  reviews: "You may ask customers for reviews here. The task gives you the link and the words.",
  reviews_unasked:
    "The site forbids asking, so don't. Claim the listing, keep its details right and answer its reviews.",
  directory: "Check your listing shows your name, address, phone and hours.",
  editorial: "Someone else's page. A note to its author is the only lever.",
  unknown:
    "We don't know what kind of site this is. Open its page to see whether you can be listed.",
};

/**
 * The legend under the Sources table: one entry for each kind its rows show, and only those, in
 * the order of the labels. The business's own site is not a kind, so it adds none. The unknown
 * kind is muted here as in the table.
 */
export function kindLegend(
  sources: Pick<SourceSummary, "host" | "own">[],
): { label: string; known: boolean; meaning: string }[] {
  const present = new Set(
    sources.filter((source) => !source.own).map((source) => sourceKind(source.host)),
  );
  return (Object.keys(KIND_LABELS) as SourceKind[])
    .filter((kind) => present.has(kind))
    .map((kind) => ({
      label: KIND_LABELS[kind],
      known: kind !== "unknown",
      meaning: KIND_MEANINGS[kind],
    }));
}
