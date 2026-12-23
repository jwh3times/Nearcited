import { readableText } from "@nearcited/shared";

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function formatDate(iso: string): string {
  return dateTime.format(new Date(iso));
}

/** The site name to show for a cited page, or null when the URL is not a web link. */
export function sourceLabel(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.hostname.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/** How often a location is scanned, in words. The organization's plan sets the pace. */
export function cadence(days: number): string {
  if (days === 1) return "daily";
  if (days === 7) return "weekly";
  return `every ${days} days`;
}

/** A site an answer cited, by its name, and each page of it the answer cited, in order. */
export interface CitedSite {
  label: string;
  pages: string[];
}

/** The sites among an answer's cited pages, each once, in the order the answer first cited it. */
export function citedSites(urls: readonly string[]): CitedSite[] {
  const sites = new Map<string, string[]>();
  for (const url of urls) {
    const label = sourceLabel(url);
    if (!label) continue;
    const pages = sites.get(label) ?? [];
    if (!pages.includes(url)) pages.push(url);
    sites.set(label, pages);
  }
  return [...sites].map(([label, pages]) => ({ label, pages }));
}

/** What AI Mode wrote around a highlighted phrase, left in excerpts stored before #453. */
const HIGHLIGHT_MARKER = / ?\[Highlight (?:start|end)\]/gi;
/**
 * A link an excerpt was cut inside at its end: in its address, then in its words. Like
 * `readableText`'s, each pattern can be matched in only one way, so none takes time in the square
 * of a text's length: link words hold no bracket, and an address is read up to its first `/?=&#`.
 */
const CUT_IN_ADDRESS = /\[([^\][\n]*)\]\([^\s)]*…$/;
const CUT_IN_WORDS = /\[([^\][\n]*…)$/;
/** A link an excerpt was cut inside at its start: in its words, then in its address. */
const STARTS_IN_WORDS = /^…[^\][\n]*\]\([^\s)]*\)+/;
const STARTS_IN_ADDRESS = /^…[^\s()[\]/?=&#]*[/?=&#][^\s()[\]]*\)+/;

/**
 * An assistant's answer as plain text: its Markdown emphasis marks dropped and its links shown as
 * their words (`readableText`). Excerpts stored before issue #453 kept their links and AI Mode's
 * highlight markers, and may be cut inside a link, whose remains are dropped too.
 */
export function plainText(text: string): string {
  return readableText(text)
    .replace(HIGHLIGHT_MARKER, "")
    .replace(CUT_IN_ADDRESS, "$1…")
    .replace(CUT_IN_WORDS, "$1")
    .replace(STARTS_IN_WORDS, "…")
    .replace(STARTS_IN_ADDRESS, "…")
    .replace(/\*\*|__/g, "");
}

/** "1 scan", "7 scans". */
export const scanCount = (count: number): string => `${count} ${count === 1 ? "scan" : "scans"}`;

/** "A", "A and B", "A, B and C". */
export function listOf(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** US dollars to the cent. An amount too small to show as a cent still shows as something. */
export function formatDollars(amount: number): string {
  return amount > 0 && amount < 0.005 ? "under $0.01" : dollars.format(amount);
}

const monthName = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** "1 request", "2 requests". */
export const count = (n: number, one: string, many = `${one}s`): string =>
  `${n} ${n === 1 ? one : many}`;

/** "October 2026" for "2026-10". */
export function formatMonth(month: string): string {
  return monthName.format(new Date(`${month}-01T00:00:00Z`));
}
