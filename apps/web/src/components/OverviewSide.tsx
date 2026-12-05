import type { Allowances, LocationActions, LocationDetail } from "@nearcited/shared";
import { useQuery } from "@tanstack/react-query";
import { fetchesQuery } from "../lib/fetches";
import { WAITING_WORDS, WEBSITE_WORDS, waitingCard, websiteFigures } from "../lib/overview";
import type { Tab } from "../lib/tabs";
import {
  formatCount as number,
  plansNeeded,
  plansQuery,
  visitsOffer,
  visitsQuery,
} from "../lib/visits";

/**
 * What waits for a member's yes at this location, each in its own words, and the way to the
 * Actions tab where it is answered. Left out where nothing was ever proposed here.
 */
export function WaitingCard({
  actions,
  onOpenTab,
}: {
  actions: LocationActions | undefined;
  onOpenTab: (tab: Tab) => void;
}) {
  const card = waitingCard(actions);
  if (!card) return null;
  const { waiting } = card;
  return (
    <section className="ov-waiting" aria-labelledby="waiting-title">
      <div className="ov-waiting-head">
        <h2 id="waiting-title" className="ov-side-title">
          {WAITING_WORDS.title}
        </h2>
        {waiting.length > 0 && <span className="ov-count">{waiting.length}</span>}
      </div>
      {waiting.length > 0 ? (
        <ul className="ov-waiting-list">
          {waiting.map((summary, at) => (
            // Two waiting actions may read the same.
            // biome-ignore lint/suspicious/noArrayIndexKey: the list is read, never reordered
            <li key={at}>{summary}</li>
          ))}
        </ul>
      ) : (
        <p>{WAITING_WORDS.none}</p>
      )}
      <button type="button" className="ov-waiting-open" onClick={() => onOpenTab("actions")}>
        {WAITING_WORDS.open}
      </button>
      <p className="small">{WAITING_WORDS.note}</p>
    </section>
  );
}

/**
 * What the business's own website shows, from the Overview: the visits the line counted, the
 * assistants' fetches and the website checks passed. The counts are read through the same queries
 * the Website tab reads, under the same plan rules, so the two never disagree. Google Analytics'
 * sessions are never added to the line's visits, and are not shown here.
 */
export function WebsiteCard({
  detail,
  allowances,
  onOpenTab,
}: {
  detail: LocationDetail;
  /** What the organization's plan includes. Undefined until the organization has loaded. */
  allowances: Allowances | undefined;
  onOpenTab: (tab: Tab) => void;
}) {
  const { location, site } = detail;
  const plans = useQuery({ ...plansQuery, enabled: plansNeeded(allowances) });
  const offer = allowances === undefined ? undefined : visitsOffer(allowances, plans.data);
  const counting = offer === "included" || offer === "on_another_plan";
  const visits = useQuery({ ...visitsQuery(location.id), enabled: counting });
  const fetches = useQuery(fetchesQuery(location.id));
  // A figure that pops in after the rest would move the card, so it waits for them all.
  if (fetches.isPending || (counting && visits.isPending)) return null;

  const figures = websiteFigures({ offer, visits: visits.data, fetches: fetches.data, site });
  if (!figures) return null;
  const { visits: lineVisits, fetches: fetched, checks } = figures;

  return (
    <section className="card ov-card" aria-labelledby="website-title">
      <h2 id="website-title" className="ov-side-title">
        {WEBSITE_WORDS.title}
      </h2>
      <div className="ov-tiles">
        {/* Each figure keeps the Website tab's qualifier, a zero too: no visit counted is not
            no visit made. */}
        {lineVisits && (
          <Tile
            before={WEBSITE_WORDS.atLeast}
            figure={number(lineVisits.count)}
            after={WEBSITE_WORDS.visits}
          />
        )}
        {fetched && (
          <Tile
            before={WEBSITE_WORDS.about}
            figure={number(fetched.count)}
            after={fetched.sample ? WEBSITE_WORDS.sampleFetches : WEBSITE_WORDS.fetches}
          />
        )}
        {checks && (
          <Tile
            before={WEBSITE_WORDS.checksTitle}
            figure={WEBSITE_WORDS.checks(checks.passed, checks.total)}
          />
        )}
      </div>
      {lineVisits?.kept && <p className="small muted">{WEBSITE_WORDS.visitsKept}</p>}
      {fetched?.kept && <p className="small muted">{WEBSITE_WORDS.fetchesKept}</p>}
      {fetched?.sample && <p className="small muted">{WEBSITE_WORDS.sample}</p>}
      <button type="button" className="go" onClick={() => onOpenTab("website")}>
        {WEBSITE_WORDS.open} <span aria-hidden="true">→</span>
      </button>
    </section>
  );
}

/** One figure of the From your website card, with its qualifier over it and its words under. */
function Tile({ before, figure, after }: { before: string; figure: string; after?: string }) {
  return (
    <p className="ov-tile">
      <span className="small">{before} </span>
      <span className="numeral ov-big">{figure}</span>
      {after && <span className="small muted"> {after}</span>}
    </p>
  );
}
