import { citedSites } from "../lib/format";

const OUTSIDE = { target: "_blank", rel: "noopener noreferrer nofollow" } as const;

/**
 * The pages an answer cited. Providers' terms require these to be shown, visible and clickable,
 * wherever the answer is, so do not drop this list when changing how excerpts are displayed.
 * A site cited more than once is named once, with a numbered link to each of its pages.
 */
export function Sources({ urls }: { urls: string[] }) {
  const sites = citedSites(urls);
  if (sites.length === 0) return null;
  return (
    <p className="sources">
      Sources:{" "}
      {sites.map((site, index) => (
        <span key={site.label}>
          {index > 0 && ", "}
          {site.pages.length === 1 ? (
            <a href={site.pages[0]} {...OUTSIDE}>
              {site.label}
            </a>
          ) : (
            <>
              {site.label} (
              {site.pages.map((page, number) => (
                <span key={page}>
                  {number > 0 && ", "}
                  <a href={page} {...OUTSIDE} aria-label={`${site.label}, page ${number + 1}`}>
                    {number + 1}
                  </a>
                </span>
              ))}
              )
            </>
          )}
        </span>
      ))}
    </p>
  );
}
