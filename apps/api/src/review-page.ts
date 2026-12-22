import {
  FOUND_ANSWER_LABELS,
  FOUND_ANSWERS,
  FOUND_ASSISTANT_LABELS,
  FOUND_ASSISTANTS,
  tapValue,
} from "@nearcited/shared";
import type { FoundLink } from "./actions/review-requests";

/** No page is kept, indexed or framed, says where it came from, or runs anything. */
export const PAGE_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex",
  "Referrer-Policy": "no-referrer",
  // Inline style and nothing else; the form posts here and goes on to the review site.
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https:; base-uri 'none'; frame-ancestors 'none'",
} as const;

export const escaped = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const STYLE = `
body{margin:0;font:17px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;background:#fff;color:#1c1c1c}
main{max-width:30rem;margin:0 auto;padding:2rem 1rem}
h1{font-size:1.5rem;line-height:1.25;margin:0 0 1.25rem}
h2{font-size:1.15rem;margin:1.75rem 0 .5rem}li{margin:.5rem 0}form+form,li form{margin-top:.6rem}
details p{margin:.75rem 0}input:not([type=checkbox]),select{box-sizing:border-box;display:block;width:100%;font:inherit;padding:.65rem}label{display:block;padding:.7rem 0}form,.choices{display:grid;gap:.6rem}
button,.choices a,.choices summary{box-sizing:border-box;font:inherit;width:100%;padding:.8rem 1rem;border:1px solid #9a9a9a;border-radius:.5rem;background:#fff;color:inherit;text-align:left;cursor:pointer;text-decoration:none}
.choices button:disabled{cursor:not-allowed;opacity:1}
.which{display:flex;flex-wrap:wrap;gap:.4rem;margin:-.2rem 0 .3rem 1rem;align-items:center;font-size:.9rem}
.which button{width:auto;padding:.35rem .7rem;font-size:.9rem}
.note{margin-top:1.5rem;font-size:.85rem;color:#555}
@media (prefers-color-scheme:dark){body{background:#151515;color:#eee}button,.choices a,.choices summary{background:#151515;border-color:#777}a{color:#acd5ff}.note{color:#aaa}}
`;

export const page = (title: string, body: string) =>
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`;

const button = (value: string, label: string) =>
  `<button type="submit" name="answer" value="${escaped(value)}">${escaped(label)}</button>`;

/**
 * The question, in the business's name and nothing else's: five answers, which assistant for the
 * first, and the way past it with the same weight. Every button is a post that goes on to the form.
 */
export function questionPage(link: FoundLink): string {
  const heading = `How did you find ${escaped(link.business)}?`;
  const which = FOUND_ASSISTANTS.map((assistant) =>
    button(tapValue({ answer: "assistant", assistant }), FOUND_ASSISTANT_LABELS[assistant]),
  ).join("\n");
  // Every answer but the assistant one, which leads with its own line, and the way past.
  const others = FOUND_ANSWERS.filter((value) => value !== "assistant" && value !== "skipped")
    .map((value) => button(value, FOUND_ANSWER_LABELS[value]))
    .join("\n");
  return page(
    heading,
    `<h1>${heading}</h1>
<form method="post">
${button("assistant", FOUND_ANSWER_LABELS.assistant)}
<div class="which"><span>Which one?</span>
${which}
</div>
${others}
${button("skipped", "Skip to the review")}
</form>
<p class="note">Your answer is counted with others and not kept with your name.</p>`,
  );
}
