import type { LocationDetail, Organization } from "@nearcited/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { hostedPagesKey, offersPages } from "../lib/hosted-pages";
import { FoundAnswers } from "./FoundAnswers";
import { HostedPages } from "./HostedPages";
import { PageTasks } from "./PageTasks";
import { SiteChecklist } from "./SiteChecklist";
import { SiteFetches } from "./SiteFetches";
import { VisitLine } from "./VisitLine";
import { WordPressConnect } from "./WordPressConnect";

interface WebsiteTabProps {
  detail: LocationDetail;
  organization: Organization | undefined;
  /** Where the account's pages are, for the links that lead back into it. */
  base: string;
  /** True while the operator is reading a customer's account, where nothing is changed. */
  readOnly: boolean;
  onChanged: () => unknown;
  /** Opens the location's details, where there is anyone to add them. */
  onOpenSettings: (() => void) | undefined;
  /** Opens the Actions tab, where a page Nearcited asks to publish is answered. */
  onOpenActions: () => void;
}

/**
 * A location's Website tab: the site's checks, the pages that answer its prompts, the two ways of
 * publishing side by side, the visits from assistants with each source in its own column, and the
 * customers' found answers beside the fetches. No two counts are added together.
 */
export function WebsiteTab({
  detail,
  organization,
  base,
  readOnly,
  onChanged,
  onOpenSettings,
  onOpenActions,
}: WebsiteTabProps) {
  const {
    location,
    site,
    page_tasks: pageTasks,
    connections,
    details_fix: detailsFix,
    drafts,
  } = detail;
  // Read with the card's own query, so the tasks say a page is offered only while it is.
  const hosted = useQuery({
    queryKey: hostedPagesKey(location.id),
    queryFn: () => api.hostedPages(location.id),
    enabled: connections.some((connection) => connection.kind === "hosted_pages"),
  });
  const failedChecks = site?.checks.filter((check) => !check.passed).length ?? 0;

  return (
    <div className="web">
      <section className="card web-card" aria-labelledby="web-checks-title">
        <div className="web-head">
          <h2 id="web-checks-title">Your website</h2>
          {site && site.checks.length > 0 && (
            <span className={failedChecks === 0 ? "tag ok" : "tag"}>
              {site.checks.length - failedChecks} of {site.checks.length} passed
            </span>
          )}
        </div>
        {site ? (
          <SiteChecklist
            site={site}
            location={location}
            onOpenSettings={onOpenSettings}
            fix={detailsFix}
            onMarked={readOnly ? undefined : onChanged}
          />
        ) : (
          <p className="web-sub">
            {location.website
              ? "The website has not been checked yet. It is read as part of the next scan."
              : "There is no website on file for this location. Add one under Settings and the next scan will read it."}
          </p>
        )}
      </section>
      {pageTasks.length > 0 && (
        <PageTasks
          tasks={pageTasks}
          location={location}
          drafts={drafts}
          onChanged={onChanged}
          readOnly={readOnly}
          onOpenActions={onOpenActions}
          publishesTo={
            connections.some((connection) => connection.kind === "wordpress")
              ? "wordpress"
              : offersPages(hosted.data?.subdomain)
                ? "hosted_pages"
                : null
          }
        />
      )}
      {/* The two ways of publishing, side by side. Once one is set up the other bows out, since a
          location's pages go to one place. */}
      <div className="web-pair">
        <WordPressConnect
          location={location}
          connections={connections}
          allowances={organization?.allowances}
          base={base}
          onOpenSettings={onOpenSettings}
          readOnly={readOnly}
          onChanged={onChanged}
        />
        <HostedPages
          location={location}
          allowances={organization?.allowances}
          base={base}
          onOpenSettings={onOpenSettings}
          readOnly={readOnly}
          onChanged={onChanged}
        />
      </div>
      <VisitLine
        location={location}
        allowances={organization?.allowances}
        onOpenSettings={onOpenSettings}
        readOnly={readOnly}
      />
      <div className="web-pair">
        <FoundAnswers locationId={location.id} allowances={organization?.allowances} />
        <SiteFetches location={location} base={base} />
      </div>
    </div>
  );
}
