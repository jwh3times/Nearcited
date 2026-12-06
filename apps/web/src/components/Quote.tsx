import { namedLabel } from "../lib/answers";
import { plainText } from "../lib/format";
import { markName } from "../lib/matrix";
import { Sources } from "./Sources";

interface QuoteProps {
  /** The assistant that gave the answer. */
  assistant: string;
  prompt: string | undefined;
  excerpt: string;
  /** The business, highlighted wherever the answer names it. */
  name: string;
  citedUrls: string[];
  /** The audit sets its quotes a size up. */
  large?: boolean;
  /** Whether the answer named the business, tagged beside the caption. The audit leaves it out. */
  named?: boolean;
}

/** One quoted answer, with the pages it cited. The yellow mark is the business's own name. */
export function Quote({ assistant, prompt, excerpt, name, citedUrls, large, named }: QuoteProps) {
  const caption = (
    <>
      <strong>{assistant}</strong>
      {prompt && <> · “{prompt}”</>}
    </>
  );
  return (
    <figure className="card quote">
      {named === undefined ? (
        <figcaption>{caption}</figcaption>
      ) : (
        <figcaption className="quote-head">
          <span>{caption}</span>
          <span className={named ? "tag ok" : "tag danger"}>{namedLabel(named)}</span>
        </figcaption>
      )}
      <blockquote className={large ? "quote-text quote-lg" : "quote-text"}>
        {markName(plainText(excerpt), name).map((part, index) =>
          part.marked ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: parts are positional and never reorder
            <mark key={index}>{part.text}</mark>
          ) : (
            part.text
          ),
        )}
      </blockquote>
      <Sources urls={citedUrls} />
    </figure>
  );
}
