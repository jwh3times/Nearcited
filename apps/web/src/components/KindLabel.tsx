import type { KindTag } from "../lib/tasks";

/**
 * The kind of a site, as a tag. A site of no known kind is not tagged: it reads in muted text, so
 * it isn't mistaken for a kind.
 */
export function KindLabel({ label, known }: KindTag) {
  return <span className={known ? "tag" : "kind-unknown"}>{label}</span>;
}
