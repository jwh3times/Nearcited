/**
 * Which version of a policy a reader is shown. A merge deploys, so wording waiting for counsel can
 * sit in the code without being published: it is served only once its approval is recorded with a
 * later day to take effect, and is announced from then until that day.
 */
export interface PolicyVersion {
  /** The day it takes effect, which is also its address. Null while it has none. */
  effective_on: string | null;
  /** The day counsel's approval was documented. The evidence itself is kept privately. */
  approved_on: string | null;
}

/** Versions from before this day were published before approvals were recorded here. */
const APPROVALS_SINCE = "2026-12-26";

/** Today where the operator is, as a policy's days are counted. */
export const legalDay = (now = new Date()) =>
  now.toLocaleDateString("sv-SE", { timeZone: "America/New_York" });

const isDay = (value: string | null): value is string =>
  value !== null &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  // A day that does not exist, such as February 30, reads back as another or as none.
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().startsWith(value);

/** A day as a policy writes it: December 17, 2026. */
export const writtenDay = (day: string) =>
  new Date(day).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" });

export type Published<V> = V & { effective_on: string };

function isPublished<V extends PolicyVersion>(version: V): version is Published<V> {
  const { effective_on, approved_on } = version;
  if (!isDay(effective_on)) return false;
  if (effective_on < APPROVALS_SINCE) return true;
  // The day between them is the notice.
  return isDay(approved_on) && approved_on < effective_on;
}

/** The version in force today, and the next one readers are told of. */
export function versionsOn<V extends PolicyVersion>(versions: readonly V[], today: string) {
  const published = versions
    .filter(isPublished)
    .sort((a, b) => a.effective_on.localeCompare(b.effective_on));
  return {
    published,
    current: published.findLast((version) => version.effective_on <= today),
    next: published.find((version) => version.effective_on > today),
  };
}
