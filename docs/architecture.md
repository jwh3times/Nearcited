# Architecture

## One Worker, four entry points

`apps/api/src/index.ts` exports a single Worker with four handlers. It is one of two Workers: the
other, the Pages Worker in `apps/pages`, serves hosted pages and nothing else (see "Hosted pages").
Everything below is the main one.

- **`fetch`**: the HTTP API, a Hono app mounted at `/api`, and beside it `/r/:token`, the question
  a review request's link opens on the way to the review form (`apps/api/src/found.ts`; see
  "Actions"). Only `/api/*` and `/r/*` reach the Worker (`runWorkerFirst`), and the Vite dev
  server proxies both to it. Every other path is served from the web app's build output, with unknown paths falling back to
  `index.html` so client-side routes work. That routing lives in `apps/api/cloudflare.config.ts` under `assets`.
  Vite takes the web build as its public directory. Each Worker uses `cf` with the Cloudflare
  Vite plugin. `scripts/check-worker.mjs` checks the generated config before deployment.
  The build output includes `third-party-licenses.md`, the licences of the packages the web app
  bundles, which is therefore public at `/third-party-licenses.md` with no sign-in. It is a static
  asset and no route, and a missing one would be answered with `index.html` like any unknown path
  (see the README's "License"). So is `line.js`, the script a business pastes into its own site,
  which `apps/web/public/_headers` gives a one-hour cache and `Cross-Origin-Resource-Policy:
  cross-origin`; a site that loads it does not run the Worker. The reports it sends come back to
  the Worker at `POST /api/visits` (see "Visits from assistants").
- **`scheduled`**: two Cron Triggers. Every run, five minutes apart, begins by deleting the addresses
  typed for a review request that are past their deadline, or whose business review no longer
  stands (`drop_review_addresses()`), in a
  transaction of its own, so nothing that fails after it holds a promised deletion back. It then
  looks for failed review request safeguards, even if the deletion failed (`watchReviewRequests`). Every
  15 minutes it deletes spent contacts, with the expired receipts, business holds, privacy requests
  and consent records no hold keeps (`drop_spent_contacts()`), and logs a warning while any privacy
  request is late or a suspected breach (`privacy_attention()`, counts alone). It fails scans that have been queued or
  running for more than 30 minutes, so an abandoned scan cannot block its location for long. It
  also fails audits still `queued` after 30 minutes (see "Shareable audits"), and queues again
  the removal of any connection asked for more than 15 minutes ago and not finished, the first
  sync of any connection made in the last day that still has none (see "Connections"), and any
  approved action nobody is carrying out that is due (`requeueStalledActions`; see "Actions"),
  checks ready contacts for expiry and proposes only simulated review requests (`proposeReviewRequests`; see
  "Actions"), and queues again any draft
  asked for that nobody is writing (`requeueStalledDrafts`; see "Drafts"), and checks again each
  answer subdomain still waiting for its record or its certificate that was last checked more than
  ten minutes ago (`requeueAnswerSubdomainChecks`; see "Connections"), and queues again any closing
  asked for more than 15 minutes ago and not finished (`requeueStalledClosings`; see "Closing an
  account"), and tells the owners of each
  answer subdomain just paused when its pages stop being served as they are and when it will be
  removed (`tellPausedAnswerSubdomains`), so they hear the day it happens.
  Once a day, at 09:00 UTC, it also asks Postgres which locations are due
  (`locations_due_for_scan`; see "How a scan runs"), creates a
  `scheduled` scan row for each, and puts the scan IDs on the queue. It also queues a sync for each
  connection that is due (`enqueueDueSyncs`). It also lapses the proposals that waited fourteen
  days (`lapse_actions()`), drops what an action replaced once it may be kept no longer
  (`drop_expired_seen()`), deletes the customer contacts held seven days with nobody confirming
  their sender (`drop_expired_held_contacts()`),
  and tells each organization's
  owners what was done and what is newly waiting (`sendActionNotices`; see "Actions"). It also starts the removal of each connection that
  has been paused for thirty days, an answer subdomain for 120 (`expirePausedConnections`) and reminds, once, the owners and
  admins of each they were told a week ago had broken and that still is
  (`remindBrokenConnections`), and tells those of any broken one nobody could be told of at the
  time (`tellBrokenConnections`; see "Connections"). It also starts the removal of each answer
  subdomain that has not gone live in thirty days, paused or not (`expireUnclaimedAnswerSubdomains`).
  It also calls `advancePriceChanges`, which queues the reminders a week before an
  announced price change and, from its day on, a move for each subscription not yet moved. It also
  calls `advanceLimitChanges`, which queues the reminders a week before an announced reduction in a
  plan's limits and, on its day, makes the reduction through `apply_limit_change()`. It also emails
  the operator what is open or deserves a look about review requests (`sendReviewDigest`; see
  "Tenancy"), and nothing on a day with neither. It also forgets
  the closings finished thirty days ago or more (`dropFinishedClosings`).
- **`queue`**: the consumer. For each scan ID it runs the scan and, for scheduled scans, emails
  the organization's owners a report, which opens with any alert they have not been told of (see
  "Alerts"). A message shaped `{ audit_id, prompt_index }` is one prompt of a
  shareable audit instead (see "Shareable audits"). A message shaped
  `{ price_change_id, organization_id, step }` is one step of a price change for one organization
  (see "Price changes"). A message shaped `{ limit_change_id, organization_id, step }` is one step of
  a reduction for one organization (see "Reductions in limits"). A message shaped
  `{ connection_id, step }` is one step for a connection, `remove` or `sync` (see "Connections");
  after a sync that read the account it also proposes actions. A message shaped
  `{ action_id, step }` carries out one approved action (see "Actions"). A message shaped
  `{ draft_id, step }` writes one draft a member asked for (see "Drafts"). A message shaped
  `{ closing_id, step }` closes one account (see "Closing an account"). A message shaped `{ fit_subscription: organization_id }` reprices one subscription without the stronger lines its plan no longer sells (`fitSubscription`, `apps/api/src/billing/fit.ts`; see "Tenancy"). A message shaped `{ opt_out: { organization_id, fingerprint } }` or `{ stopped: { fingerprint, reason } }` records an opt-out, or a hard bounce or a complaint, that a route checked (`recordDoNotAsk`; see "Actions"). A message shaped `{ found_opened: true }` or `{ found: { action_id, answer, assistant } }` counts an opening of the question on the way to a review form, or a customer's answer to it (`recordFound`, `apps/api/src/found.ts`; see "Actions"). The consumer is handed
  up to five messages at a time and works through them one after another. A lone message waits
  at most a second for others to join it (`maxBatchTimeout` in `apps/api/cloudflare.config.ts`), because
  somebody is usually watching the page for it; a message that lands in a batch behind scans
  still waits for those to finish.
- **`email`** rejects every forwarded message with `setReject` before reading headers or
  accessing the store. A receipt provides no evidence of customer consent. Only generated
  receipts enter the sample workflow.

## How a scan runs

```
POST /api/locations/:id/scans          cron
        |                                |
   insert scan (queued) ------------- insert scan (queued)
        |                                |
        +--------> SCAN_QUEUE <----------+
                       |
              queue consumer: runScan()
                       |
     the surfaces are the organization's plan's, with Google's only where its allowances
     include google_results; before the first Google check, the location's point is found
     (Mapbox) and kept, and again when its address changes. No point: no Google check.
     for each active query x each surface that kind is checked on:
        provider.observe()   -> Observation   (what the surface returned)
        analyzeObservation() -> Finding       (was the business named, where, who else, and the
                                                phone numbers the answer gave for it)
                       |
     fetchSite() + analyzeSite() -> SiteCheck  (home page, kept in scans.site_check;
                                                 skipped on sample data)
                       |
     citedPagesToRead() + fetchCitedPages() + analyzeCitedPage() -> CitedPage[]
                                               (the pages cited for open directory tasks, kept in
                                                scans.cited_pages; skipped on sample data, for a
                                                test organization and in audits)
                       |
     listRecentResults(): the last six successful scans of the same kind
                       |
     windowScore() + deriveRecommendations(), over this scan and those six
                       |
     listAlerts() + deriveAlerts(): the alerts that window ends, and the ones it raises
        listSeenBefore() first, only if hasNewcomers(): the latest scans hold something
        that might be a first sighting, so the record before the window is read
                       |
     complete_scan() in Postgres: results, score, last_scanned_at,
     recommendations and alerts, in one transaction
                       |
     recordUsage(): what the providers used, by surface and model (also on failure;
                    nothing on sample data)
                       |
     scheduled scans only, where the plan emails a report (not a test organization):
        listAlertsToTell() -> notify(): the report, with the alerts not yet told first
        markAlertsTold() only if the report went to someone
```

**The schedule takes a location once it is due.** `location_due_at()` says when: at once for a
location never scanned, otherwise once its last scan is the organization's `scan_every_days` less 4
hours old. It is null when no scheduled run would scan it: the location is paused by its plan, has
no active prompt or keyword, or its organization is closing. The daily run starts at 09:00 UTC, which
`daily_scan_time()` says too; a test in `packages/db` fails when it and the cron in
`apps/api/deployment.json` differ. That run takes, through `locations_due_for_scan`, each location
whose due time has passed and that has no scan queued or running from the last six hours, those
never scanned first and then the longest since their last scan, at most 100 (see "Limits to design
around").

Every read of a location carries `next_scan_at`, the moment of the first daily run still to come
that will take it, or null when `location_due_at()` is. From 09:00 UTC on, today's run counts as
past, by the clock and not by a record of the run, so a location due then reads tomorrow's run.
`next_scan_at()` works it out from the same rule when the row is read (the Supabase store names it
among the location's columns), so the run shown and the scan that runs agree. It is
`next_scan_after()` read at `now()`, which the database tests read at moments they choose. Nothing
stores it (see "Downloading everything"). The in-memory store in `apps/api/test` works it out the
same way. Only a scan that finishes moves `last_scanned_at` on, so while a location's scan is
queued or running it reads the next run as though that scan were not there (from 09:00,
tomorrow's), and after a run that failed it reads tomorrow's, the run that will take it again.
`next_scan_at` replaced `next_scan_on()`, a date (issue #382), which was dropped once no
deployed Worker selected it (issue #403). The web app reads it in two places on the Locations
page. Its Next scan tile (`nextScanTile`, `apps/web/src/lib/location-tiles.ts`) shows the earliest
of the locations' runs, named by its day in the viewer's own time zone, and how many of the
locations, paused ones counted, it takes. And a row whose location has none, and is not paused by
its plan, says "nothing to scan" before its last scan's date (`listStatus`,
`apps/web/src/lib/location.ts`, issue #456). The location page does not read it: its header and
Overview say the location is not being scanned when none of its prompts and keywords is active
(`scheduleLine` in the same file, `notScannedNotice` in `apps/web/src/lib/overview.ts`).

A provider only fetches. Whether the business was named is decided by `analyzeObservation` in
`packages/shared`, so every surface is judged by the same rules and those rules are tested without
network access. A results list or a written answer's list of businesses names it when an entry is
a spelling of its name (`namesMatch`, below), and a written answer also when its text writes the
name as a run of whole words, however spaced or with whatever legal ending (`textNames`), or when
it cites the business's own site (the term is in `GLOSSARY.md`). The same goes for which phone
numbers a written answer gave for the business. A result keeps only an excerpt of an answer, 280
characters centred where the text names the business, so those numbers are read while the
whole answer is in hand and kept with the result as `scan_results.phones` (see "Alerts"). Whether
the text names the business, the excerpt and the numbers are read from it as a reader reads it
(`readableText`): ChatGPT writes the pages it cited into its answer as Markdown links, and each
link becomes its words, so no excerpt quotes a link's address and no digits in one are taken for
the business's phone. The cited pages are listed beside the quote instead. A
provider also reports what each call it is charged for used (`onUsage`); the scan and audit
runners add those up and store them in `provider_usage`, and so does the worker that writes a
draft (see "Drafts"), whose rows name the draft and no surface. A failure to store them is logged
and does not change the outcome. What a row cost is `usageCost` in `packages/shared`,
from the tuning's `rates`: one entry per model, which a public clone leaves empty, so a model
without an entry has no cost and is never priced as another.

The operator's spend figures (`GET /api/operator/spend`) are the only reader. The database adds
the rows up by calendar month in UTC (`usage_by_month()`, which runs as the caller, so it counts
everything for the operator and nothing for a member), and `buildSpend` prices the sums when they
are read: per organization, audits on their own line, and what deleted organizations had spent. A
draft's use is in its organization's line, since its rows carry the organization and the sum is by
month, organization and model. A rate corrected later therefore corrects past months too. A test organization is never counted, and
usage on a model with no rate is named and left out of the total, not guessed at. Only dollars
leave the server; the rates do not.

## Tuning

Prompt wording, score weights, how Google results are checked (`google`: the radius around the
point, the map's zoom and how deep the organic and map results are read) and what writes a draft
(its model, effort, length and the instructions for each kind of draft) are values, defined by
`TuningSchema` in
`packages/shared/src/tuning.ts` with placeholder defaults. The values a deployment really uses
live in the private companion repository as `private/tuning.json`
([ADR 0001](adr/0001-private-tuning-as-data.md)).

```
private/tuning.json (maintainers and the deploy workflow only)
        |
scripts/prepare-tuning.mjs      run before cf dev and each Vite build, including deploys and dry runs
        |
apps/api/.tuning/tuning.json    gitignored: { source: "private", tuning } or { source: "default" }
        |
apps/api/src/tuning.ts          resolveTuning() at startup; an invalid private file throws
        |
queue consumer -> runScan({ weights, unavailable })
                  writeDraft({ writer })           (the writer holds the draft settings)
fetch handler  -> Deployment.draft_kinds            (what the draft route refuses on, and what a task is offered)
```

`runScan` and the scoring functions take the tuning as arguments, so they are tested without the
bundled file. Only `apps/api/src/index.ts` imports the resolved tuning.

Each assistant's settings (`chatgpt`, `claude`) may carry an optional `stronger` block with the same fields. `strongerAssistants()` lists the assistants that have one, which are the only ones a stronger model is sold on, and `strongerTuning()` puts those settings in place of the standard ones. The Worker builds `createStrongerProviders()` beside the standard providers, and the scan runner asks an assistant on Stronger with them, recording the tier.

The draft settings, `drafts`, are optional: a private file from before drafts existed still loads,
and a build whose file has none writes no draft on real data. `liveDraftKinds`
(`apps/api/src/drafts/claude.ts`) is the kinds of draft a build can write there: those the private
file has instructions for, and none on the default tuning, whose `drafts` is a placeholder that
lets the code run and is never used on real data, for the reason live scans refuse the default
tuning. A kind with no instructions is not written, and nothing falls back to a placeholder.

## Live providers

A live scan checks each surface whose key is set and skips the rest (`createLiveProviders`). The
Google surfaces are set up when `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` and `MAPBOX_TOKEN` are
all set (`liveSurfaces`), and a scan checks them only for an organization whose allowances include
`google_results` (`coveredSurfaces`, `packages/shared/src/google.ts`), whatever its `surfaces`
say. Sample data covers them all.

**ChatGPT** (`apps/api/src/providers/chatgpt.ts`) calls OpenAI's Responses API with the
`web_search` tool, told to search as someone in the location's city, and asks for the answer and
the businesses it named as JSON. Cited URLs come from the answer's citation annotations. This is
ChatGPT through the API with web search, not the consumer app: same models and search, but no
consumer system prompt and no user memory.

OpenAI requires citations to be visible and clickable wherever information from web results is
shown, so the location page lists each answer's sources under its excerpt. Keep that list when
changing how results are displayed.

**What a ChatGPT check is billed for.** OpenAI bills the pages a search reads as input tokens at
the model's rate, and each search at a flat rate that is the same on every model. So what a check
costs follows the model's rate and how much its searches read, with a fee for each search on top.
OpenAI's published rates for `gpt-6.1-sol`, the default model, were $2 per million input tokens,
$10 per million output and reasoning tokens and $10 per 1,000 searches on 2026-10-06. The model
and how hard it reasons are tuning values (`chatgpt.model`, `chatgpt.effort`). The provider
reports each call's usage as it makes it, and the runner stores it in `provider_usage` (see "How
a scan runs"), so what a deployment's checks cost can be read from that table.

**Claude** (`apps/api/src/providers/claude.ts`) calls Anthropic's Messages API through its SDK
with the `web_search` tool, located in the location's city, and asks for the answer, the
businesses it named and the pages it relied on as JSON. Three things about it are deliberate:

- **Sources come from the answer, checked against the search.** With a JSON output format Claude
  attaches no citations to its text, so the provider asks for the URLs it relied on and keeps
  only those the search really returned.
- **Searches are called directly and capped.** The tool's default filters results through code
  execution, which a trial showed takes more time and tokens for a similar answer. The cap is a
  tuning value and is the main cost control.
- **Claude requests Anthropic's default fallback** (`fallbacks: "default"`). The provider
  records usage and which model answered. A final refusal still fails the check.

**What a Claude check is billed for.** Anthropic bills search results as input tokens, with a
flat fee for each search on top, and on a turn with several searches the earlier results are read
again each time. So each further search costs more than the one before it, which is why the cap
is the main cost control. Anthropic's published rates for `claude-sonnet-5-5`, the default model,
were $2 per million input tokens, $10 per million output and thinking tokens and $10 per 1,000
searches on 2026-10-06. The model, the effort and the cap are tuning values (`claude.model`,
`claude.effort`, `claude.max_searches`). The provider reports each call's usage the same way,
including a call whose answer was then refused or unusable.

**What a check was measured to cost is not recorded here.** A provider's published rates are
public and this section may quote them. What a call really used and what it came to, and how
models and settings compared on cost, is the owner's research and is kept in the private
companion with the pricing (see "Private companion" in `AGENTS.md`). The rates a deployment
turns recorded usage into spend with are the tuning's `rates`.

**Google** (`apps/api/src/providers/dataforseo.ts`) is bought from DataForSEO's live SERP
interface, because Google has no interface for its results
([ADR 0023](adr/0023-google-results-are-bought-and-checked-from-one-point.md)). One Google
keyword is three calls on four surfaces: Google's results page, read for the organic results and,
asked to load the AI Overview in full, for the AI Overview too (one call serves both surfaces);
Local Finder, read as the map pack; and AI Mode. Each call is made from the location's point, a
radius and zoom from the tuning's `google` block, and a call that fails fails the scan. A
provider only fetches here too: `analyzeObservation` decides whether the business was named.
AI Mode, like the AI Overview, lists the sites it cites. The markers AI Mode writes around a
phrase it highlights (`[Highlight start]`, `[Highlight end]`) are not part of the answer, and the
provider drops them from its text.

The point comes from Mapbox's forward geocoding with permanent results
(`apps/api/src/providers/mapbox.ts`), the kind whose terms allow keeping it. The scan runner
looks the location's address up before its first Google check and again when the address
changes (`needsPoint`, `pointQuery`), falls back to the middle of its city, and keeps what was
looked up even when nothing was found, so it is not looked up again until the address changes.
It is written by `setLocationPoint`, a Store method only the worker calls, and the database
keeps `latitude`, `longitude`, `point_source` and `geocoded_from` as they were for any write by
a signed-in caller (`guard_location_point`). A location that cannot be placed at all is not
checked on Google in that scan, and the scan checks the rest; it is looked up again at the next
scan. A scan with nothing but Google keywords for such a location fails, saying why.

**What a Google check is billed for.** DataForSEO bills each call by the request. Its published
rates on 2026-10-17 were: Google's results page live $0.002 a request, with $0.002 more for
loading the AI Overview, refunded when none appears; Local Finder live $0.002 for each 10 results
returned; AI Mode live $0.004 a request. The organic results cost more for each 10 deeper they
are read (`organic_depth`). Mapbox's permanent geocoding was $5 per 1,000 lookups. The provider
records each call as searches under a name for it
(`dataforseo/organic`, `dataforseo/ai-overview`, recorded only when an overview came back,
`dataforseo/local-finder` and `dataforseo/ai-mode`), and the geocoding as
`mapbox/geocode-permanent` with no surface. A name with no entry in the tuning's `rates` has no
cost. What a Google check is measured to cost is kept in the private pricing notes, with the
rest.

**Gemini is not built on Google's API, on purpose.** Google's terms for Grounding with Google
Search do not allow grounded results to be stored, analysed or collected into a database, and a
scan does all three. One trial call on 2026-10-06 worked; the result was not kept. Gemini results
would have to come from a data vendor.

## Rates over a window of scans

An assistant can name different businesses for the same prompt an hour apart, so one answer is a
sample. The product reports and scores over a window instead (`SCAN_WINDOW`, seven scans):

- **A cell is one prompt on one surface at one tier** (`cellKey`, `packages/shared/src/scoring.ts`, which alerts use too). Moving an assistant between Standard and Stronger starts a new cell rather than mixing two models' answers; the location page and score history mark the change. The grid shows "x of y": how many of the cell's
  shown checks in the window named the business. A Google check that showed nothing is not in y
  (see the next point). The latest answer is shown beneath.
- **A Google check where Google showed nothing is kept and counted nowhere**
  (`docs/adr/0024-a-search-that-showed-nothing-is-kept-and-not-counted.md`). When a search returns no
  AI Overview, no AI Mode answer, or no map or organic results, `analyzeObservation` (which takes the
  surface as a required third argument) sets `scan_results.shown` to false. `isCounted` and
  `isCountedAnswer` (`packages/shared/src/scoring.ts`) are the one place that says so, and the
  score, the rates, the recommendations and the alerts all pass such a check over. A cell's `checks`
  are its shown checks and `not_shown` counts the rest.
- **The score averages each cell over its own shown checks, then averages the cells.** A cell with no
  shown check is left out, and when nothing is left the score is null. A prompt added
  yesterday counts as much as one tracked all week.
- **The newest scan decides which cells exist.** An inactive prompt (retired by its owner or set aside by the plan), or a surface no longer
  checked, drops out of the rate at once. A scan that asked only inactive prompts adds nothing,
  and the number of scans the page reports (`scansCounted`) leaves it out.
- **Prompts are retired, never deleted.** Deleting one would delete every result recorded for
  it. Scans skip inactive prompts. Restoring one brings its earlier results back into the
  window where they still fall inside it. Members have no delete permission on the table.
- **The window counts scans, not days.** It works unchanged whatever the organization's cadence.
- **Sample scans and real scans never share a window.** Each scan records `sample_data` when the
  worker starts it (the deployment is in mock mode, or the organization is a test one), and a
  window holds scans of one kind only.
- **A scan's `visibility_score` is the score over the window that scan closed**, so the history
  of scores is already a rolling figure.

A new location has one scan in its window and reads "named" or "not named" until more arrive.

Each cell also carries its `history`, what each check in the window found (`named`, `not_named` or
`not_shown`, oldest first), which the grid draws as a strip of dots, a dashed one for a search that
showed nothing. The chart of the score over time on the location page plots
each successful scan's `visibility_score` from `GET /api/locations/:id/scans`, on a fixed 0 to
100 axis, and only for scans of the same kind as the latest one. It sits in the score card at the
head of the Overview (`apps/web/src/components/ScoreCard.tsx`), beside how many of the window's
answers named the business (`windowRate`) and what the score was counted over: the window's scans
and the surfaces its cells checked, in the usual order with Google's named once ("Last 7 scans ·
ChatGPT, Claude, Google", or "Latest scan"; `windowChip`, `apps/web/src/lib/overview.ts`).
The scale sits beside the grid. The readout starts at the latest scan. Point or tap to pick
the nearest scan by finish time, or use the arrow keys, Home and End to move between scans.
The readout includes model changes. The same figures remain available as a table.

A cell also carries its `positions`: where each counted check that named the business placed it
(see "Position" in `GLOSSARY.md`), oldest first. The Prompts tab opens with a tile per surface a
scan checks now (`SurfaceTiles`, `apps/web/src/lib/prompt-tiles.ts`): its rate over the window,
"x of y", on Google how many searches showed nothing, how far the rate moved, and on the map pack
and organic results where it typically placed the business, the middle half of the cells'
positions (an assistant's place in its answer is not a ranking, so its tile gives none). An "In
short" line above the tiles names the surface that named the business most often in each group,
from the same counts. The move is measured against `window.earlier` (`earlierWindow`,
`packages/shared/src/scoring.ts`): the window the scan `SCAN_WINDOW` back closed, or the oldest
scan's when there are fewer, counted per surface over the cells that window's own newest scan
made, as each point of the score history is. A surface whose models differ between the two
windows' newest scans is left out, since the move would mostly measure the model. So the location
route reads two windows of results, `2 × SCAN_WINDOW` scans, and counts everything else over the
newest seven.

Who else the checks named is counted over the same pool, once, in the API. The location route
tallies the businesses named in every check of the window that showed something (`isCounted`),
Google's included: a check counts once for each competitor, however many ways it wrote it, and
spellings of one competitor are added up under the shortest (`tallyNamedInstead` and `tallyNames`, `packages/shared/src/action-plan.ts`).
Two names are one competitor when they share a `competitorKey` (`packages/shared/src/analysis.ts`):
the normalised name with its dots dropped, less a legal ending written out or not, with its spaces
run together, so "North Star Realty" and "Northstar Realty Co" are one. A name contained in
another, or one that differs by a word such as Group, stays apart (the term is in `GLOSSARY.md`).

Whether a name is a spelling of the business itself is `namesMatch`, which is broader: the same
normalised name, the same `competitorKey`, or one name inside the other as a run of whole words,
however either is spaced ("North Star Realty" inside "Northstar Realty Group"), but never inside a
word ("Star Realty" is not in "Northstar Realty") and never a single short word ("Art" is not "Art
of Shaving"). `textNames` and `placesNamed` find the name in free text by the same key: a run of
whole words that, written together, is its `competitorKey`, read in time that grows with the text.
A spelling of the business is never a competitor: `analyzeObservation` leaves every one out of a
result's `competitors` (`othersThan`), and since a result kept before a spelling was known may
still list one, every tally of stored competitors drops them as it reads (`tallyNamedInstead`
takes the location's name, as do the action plan's tally, `mostNamed` and `auditCompetitors`).
Stored results are not rewritten. An alert's subject still goes by `normalizeName`.

The six named most go in `window.competitors`,
which the location page's "Named instead" card shows beside how often the business itself was
named, both out of the cells' checks (`namedInsteadCard`, `apps/web/src/lib/summary.ts`). The
action plan's `competitors` step takes its three from the same tally, so the card and the plan
give one business one number. The same tally names the businesses in an `absent:<surface>` task's
"Named instead" (over that surface's checks), and the public audit page's list of who was named
instead (`auditCompetitors`, `apps/web/src/lib/audit.ts`) and an audit's plan add up their
cells' counts with `tallyNames`.

**One scan in flight per location.** A partial unique index on `scans (location_id)` for the
`queued` and `running` statuses makes a second insert fail, whoever makes it: two requests
arriving together, or the scheduler racing a manual scan. The API reports it as
`scan_in_progress`; the scheduler skips the location. A redelivered message for a scan that
already failed is skipped when a newer scan for the same location is in flight.

Failure handling in `runScan`:

- **Nothing to check, or no provider configured**: the scan is marked failed and the message is
  acknowledged. Retrying would not help.
- **Live mode on the default tuning**: every scan is marked failed with a reason, before any
  provider is called. A build without the private file must not store placeholder results as
  measurements.
- **A provider throws**: the scan is marked failed with the error, and the error is rethrown so
  the queue redelivers. A redelivered scan re-runs from scratch and replaces any earlier results.
  After `maxRetries` the message goes to the dead-letter queue.
- **One failed check fails the whole scan.** Scoring a partial scan would move the number for
  reasons unrelated to the business. Revisit this once real providers show how flaky they are.
- **A failed scan changes no alert.** Alerts are written only by `complete_scan()`, with the
  results (see "Alerts"), so a failed scan neither raises nor clears one. Failing to read the
  alerts, or the record a first sighting is checked against, fails the scan like any other error.
- **A report that is not sent does not fail the scan, and leaves its alerts untold.** The report
  comes after `complete_scan()`. Failing to send it is logged and the scan stands as succeeded.
  `notify` answers whether the report went to anyone, and it answers false when the organization
  has no owner with an address. Failing to read what is still to tell is logged too, and the
  report goes without its alerts. In each case the alerts stay untold and lead the next report. If the report went and keeping that it went fails, that is
  logged too, and the next report says the same alerts again (see "Alerts").

## Where the answers come from

Every stored result of an assistant check carries the pages that answer cited. `summarizeSources`
(`packages/shared/src/sources.ts`) turns a set of answers into one row per site: how many answers
cited it, how many of those answers named the business, whether it is the business's own site,
and its most cited pages. A site counts once per answer. The location route computes it over the
same pool the rates use and returns it in `window.sources`; an audit stores it per cell and
`toPublicAudit` adds the cells together.

It is a statement about answers, not about pages. "Named in 0 of 6" means none of the six answers
that cited the site named the business. Nothing fetches the site to see whether the business is
on it.

The location page's Sources tab (`SourcesTab`, `apps/web/src/components/SourcesTab.tsx`) shows
`window.sources` as a table (`SourceTable` with `withKind`) of each site, its kind, how many answers
cited it and how many of those named the business. The kind is worked out in the browser from the
host, by the same `sourceKind` the tasks are worded by (see "Tasks"); no route sends it. Its words
are `KIND_LABELS` (`apps/web/src/lib/tasks.ts`), which a task's tag uses too, so a review site says
whether it lets a business ask ("Review site · may ask", "Review site · forbids asking"). The
business's own site reads "Your website", and an `unknown` site "Kind not known", muted and with no
tag (`kindCell`, `apps/web/src/lib/sources.ts`; `kindTag`, beside `KIND_LABELS`). Under the table
a card for each kind the table shows, in the order of `KIND_LABELS`, says what it means for the
owner (`kindLegend`); the business's own site adds none. The public audit page shows the same
table without the Kind column.

Two recommendation rules read it (`packages/shared/src/recommendations.ts`), and a third, `page:<prompt>`, is described under "Tasks":

- `source:<host>`: a site other than the business's own, cited in at least two answers, where no
  answer that cited it named the business, and that does not look like a competitor's own site (see
  "The action plan"). At most three, most cited first. The action plan's `get_listed` step chooses
  its sites with the same code (`unnamedSources`), so the two never disagree.
- `own_site_uncited`: the location has a website and none of at least four answers cited it.

The rule for adding a rule, settled in issue #14: none ships without a stated way to tell from a
later scan that acting on it worked, and that condition must be the same one that stops the rule
firing, because `complete_scan()` resolves a recommendation whose rule no longer fires. Neither
rule claims that an action causes an assistant to name a business.

## The on-page check

A scan, and the first prompt of an audit, also read the business's own home page. The split is the
same as for providers: `fetchSite` (`apps/api/src/site/fetch.ts`) only fetches and returns a
`SiteSnapshot`; `analyzeSite` (`packages/shared/src/site.ts`) decides what it means and returns a
`SiteCheck`, a fixed list of pass or fail checks.

| Check | Passes when |
| --- | --- |
| `reachable` | The home page answers 200 with HTML. When it does not, no other check is reported, and this one fails only if the address leads nowhere (404, 410, or a 200 that is not HTML). No answer, 401, 403, 429, a 5xx or a refused redirect makes no claim at all: the `SiteCheck` has no checks, because one failed fetch does not show the site is down or that an assistant cannot read it. |
| `crawlers_allowed` | `robots.txt` does not shut the assistants' search crawlers (`ANSWER_CRAWLERS`) out of the whole site. Crawlers that gather training data are not checked, and neither are the fetchers that act for one user and may ignore `robots.txt` (`ChatGPT-User`, `Perplexity-User`). When `robots.txt` shuts NearcitedBot out by name, this is the only check reported (see below). |
| `indexable` | No `noindex` in a robots meta tag or the `X-Robots-Tag` header. |
| `text_content` | The page has at least `MIN_PAGE_WORDS` words with scripts, styles and tags removed. Nothing is rendered, because the crawlers mostly do not run scripts. |
| `names_business` | The title or text names the business, by the test an answer's text is read with (`textNames`): its words in a row, however spaced or with whatever legal ending. |
| `names_city` | The title or text contains the city as a run of whole words after normalising. Left out when the location has none. |
| `structured_data` | A JSON-LD block has a `name` that is this business's, matched the way answers are matched, and an `address`. A block for somebody else on the page, such as the agency that built the site, does not count. What else the block says is not compared with what is on file. The name is the location's, or the audit's business name. |

Each failed check becomes a `site:<check>` recommendation, which clears when a later scan's fetch
passes it. A site that will not load never fails the scan. One that leads nowhere is the finding;
one that merely failed to answer is shown as tried and not checked, and an earlier
`site:reachable` recommendation clears. With no
`inspectSite` given to the runner (a deployment on sample data, or a test), no claim is made
about the site and no site rule fires. A scan keeps its whole `SiteCheck` in
`scans.site_check` (see "The action plan"), and an audit keeps it in its first prompt's part; both
pages show it as a checklist.

A page that fails `structured_data` is offered the block that would pass it. `buildBusinessBlock`
(`packages/shared/src/structured-details.ts`) composes it by rule from the location's own details
and nothing else: the name, the website, the phone number and the address, as schema.org JSON-LD
inside a script element ready to paste. It is always typed `LocalBusiness`, because a location's
category is typed freely and a narrower type guessed from it would state something nobody said. A
detail not on file is left out, never filled in, and the block says which of street address, postal
code and phone number are missing so the page can lead to Settings. Every `<` in a detail is
written as `\u003c`, so no detail can close the script element. No model writes any of it.

The block itself is not stored. The web app builds it from the location it already holds, so it
always says what the details say now, and there is no route or table for it.
`needsBusinessBlock` decides when it is offered: the page was read and `structured_data` failed,
and not when the page could not be loaded, since nothing is known about it then. The Website tab
shows it under the failed check and the action plan shows it on its website step. An operator
reading through an account sees it without the link to Settings, and a shareable audit's checklist
offers none, because an audit has no location to build it from. It promises nothing: whether it
changes what an assistant answers is not known, and the card says so.

**Marking it as pasted.** The card lets a member say the block is on the page. That is the
`site:structured_data` recommendation (`DETAILS_RULE`) marked the way a task is:
`PATCH /api/recommendations/:id` with `{ "acted": true }` sets `acted_at` and `false` clears it
(see "Tasks"), so there is no new route, column or table. Any member of the organization may; the
operator reading through sees the mark and the counts and has no button. `buildDetailsFix` turns
that recommendation into `details_fix` on `GET /api/locations/:id`. It is null while the check has
never found the details missing, and when the recommendation was dismissed. The mark stays once the
page passes the check: the recommendation clears, `acted_at` does not, and the Website tab keeps
the line and the counts under the passed check.

- **The next scan confirms it, or not.** `checked_since` is true once a successful scan has been
  made since the mark. Until then the card says the next scan will look for it, and claims nothing
  about the page. After that it says whether the scan since found the details on the page or did
  not, from the latest on-page check.
- **The answers before the mark are set beside those since.** The route reads them the way it does
  for a task (`Store.listResultsAround`: the `SCAN_WINDOW` scans before the mark, every scan since up
  to `MAX_SCANS_SINCE`), and `citedCount` counts, over each side, how many written answers
  (`CITING_SURFACES`) cited the business's own website, matched as sources are everywhere else. Both
  counts are null until it is marked. With fewer than `MIN_ANSWERS_SINCE` answers since, the card
  says it is too early to say. The counts are set side by side, as for a task, and nothing says
  the block caused a change.

The address is typed by a user, so the fetch treats it as hostile: `http` and `https` on default
ports only, no IP addresses or internal names, every redirect checked the same way before it is
followed (at most four), an eight second timeout, and the body cut off at 600 kB. It sends
`User-Agent: NearcitedBot/1.0 (+https://nearcited.com/bot)`. It asks for the home page a second time when the first try got no
answer or a 429 or 5xx. Every request is counted by one budget in a shared `Reader`
(`apps/api/src/site/fetch.ts`), so the check makes at most fifteen requests in all, `robots.txt`
and redirects included.

**NearcitedBot obeys `robots.txt`** (`docs/adr/0027-nearcitedbot-obeys-robots-txt-and-reads-only-pages-an-answer-cited.md`;
the reading is `packages/shared/src/robots.ts`). The `Reader` asks for a host's `robots.txt` before
anything else on it, once, and again for each new host a redirect reaches. A 2xx is its rules, a 4xx
other than 429 is no rules, and a 5xx, a 429, a timeout or no answer takes everything as shut
(RFC 9309). The longest matching rule wins and an Allow wins a tie. On the business's own site,
which its owner asked to have checked, only groups that name `NearcitedBot` apply; a `*` group does
not stop it, since `crawlers_allowed` is what reports that the assistants' crawlers are shut out.
An audit is asked for by anyone, so it reads the site as anyone else's (`fetchSite`'s `ownSite:
false`) and a `*` group stops it too. When the rules shut out the page, the `SiteCheck` has
`not_read: "shut_out"` and only `crawlers_allowed` is reported. When `robots.txt` cannot be read it has
`not_read: "robots_unreadable"` and no checks. Neither says the site is down.

## The cited-page check

During a live scan, after the recommendations are derived, the worker reads the pages the answers
cited for the owner's directory tasks and compares what they show with the location's details
(`docs/adr/0027-nearcitedbot-obeys-robots-txt-and-reads-only-pages-an-answer-cited.md`). It does
not run on sample data, for a test organization or in an audit. The split is the usual one:

- **Which pages.** `citedPagesToRead` (`packages/shared/src/cited-pages.ts`) takes the open
  `source:<host>` recommendations of directory sites that no member dismissed, most cited first,
  at most `CITED_PAGES_READ` (3), each at the page of the site the window cites most, the one its
  task links to.
- **Fetching.** `fetchCitedPages` (`apps/api/src/site/fetch.ts`) reads them one after another
  within one budget of `CITED_PAGE_REQUESTS` (30) requests, `robots.txt` first at each host. On
  these sites the `*` group is obeyed as well as NearcitedBot's. A redirect is followed only within
  the task's site (its host or a subdomain), and a page is asked for once, with no retry. A page
  not read comes back with why: `shut_out`, `robots_unreadable`, `unreachable`, `not_html`,
  `left_site` or `over_budget`.
- **Deciding.** `analyzeCitedPage` returns a `CitedPage`: `names_business`, then `phone`
  (`matches`, `differs` with the page's number quoted, `not_found`, `none_on_file`) and `address`
  (`matches`, `not_found`, `none_on_file`). Nothing else is compared on a page that does not name
  the business, by the test an answer's text is read with (`textNames`). Structured details
  (JSON-LD) are read first. Failing them, text is attributed by nearest name: the names in the
  page's JSON-LD, the headings at the level of the heading that names the business, and every
  place the page writes the business's name, however it spells or spaces it ("Joe’s", "&",
  `placesNamed`), within 400 characters. An address is matched on its street number and
  postal code and is never reported as differing, because it is not read reliably enough to call
  it wrong.
- **Keeping it.** The result is kept in `scans.cited_pages` (jsonb, null when the scan did not
  look), written by the worker as it completes the scan, as `site_check` is. A member's insert of a
  scan refuses it. The page itself is not kept. A failure to read never fails the scan.
- **Showing it.** `Store.getCitedPages(locationId)` reads the pages of the latest succeeded scan
  that looked (an empty list when none did) and `GET /api/locations/:id` attaches each to its directory task as
  `Task.cited_page`, null for every other task. The task shows it under "What the cited page
  shows" (`TaskCitedPage`) in sentences from `citedPageLines`, composed by rule.

## The action plan

`buildActionPlan` (`packages/shared/src/action-plan.ts`) turns the evidence into an ordered list of
at most four steps. The location route calls it over the scan window and `toPublicAudit` calls it
over an audit's samples, so both pages show the same plan from the same code.

| Step | Shown when | Evidence it carries |
| --- | --- | --- |
| `fix_website` | The on-page check failed something, at any answer count; or every check passed (or none was made, or the page could not be loaded) and no answer cited the site, of at least four. | The failed checks, as the reasons, each with its fix. |
| `get_listed` | A site was cited in at least two answers and none of them named the business. | Up to three such sites, the ones the `source:<host>` rule chooses, with the page that was read. |
| `keep_listings` | A site was cited in answers that did name the business. | Up to five, most often first. |
| `competitors` | The checks that showed something named other businesses, Google's results included where Google was checked. An audit asks only the assistants, so its step does not mention Google. | The three named most, each "Named in x of y checks" from the tally in "Rates over a window of scans", linked to their own site when it was one of the pages read. Among businesses named equally often, one with such a link comes first. |

Steps are composed by rule, never by a model, and each states the observation it rests on. For
`fix_website` on a site no answer cited, the title and summary depend on whether a failed check
blocks reading (`BLOCKS_READING`: `reachable`, `crawlers_allowed`, `text_content`).
A site whose address contains the name run together of a business any check named (Google's
results included) is treated as that competitor's own, so nobody is told to get listed on a
rival's website; that match is a guess and is used for nothing else. The same match keeps such a site out of the `source:<host>` rule. A name
is also matched with "&" or "and" dropped.

A location's on-page check is kept in `scans.site_check`, written by the worker just before it
completes the scan, so the page can show the whole checklist and the plan can give reasons. The
recommendations a scan stores are unchanged; the location page leaves the ones the plan already
covers (`source:*`, `site:*`, `own_site_uncited`) out of its list, and `page:*` too, which the Website tab shows as page tasks (see "Tasks").

The block from "The on-page check" is shown on the `fix_website` step while `structured_data`
fails, with its mark done. The location page puts it there; `buildActionPlan` does not carry it,
and an audit's plan shows none.

## Tasks

A task is a `source:<host>` recommendation put as work for the owner to do and mark done
(`buildTasks`, `packages/shared/src/tasks.ts`; the vocabulary is in
`docs/adr/0011-the-product-does-the-work-and-the-owner-approves.md`). The location route returns
them as `tasks`, and the Overview tab shows them under "Your tasks". Everything is composed by rule
from counts the product holds; nothing a model wrote is in one.

- **Wording follows the source kind.** `sourceKind` (`packages/shared/src/source-kinds.ts`) looks
  the host up in a public list of well-known sites by kind; a subdomain takes its parent's kind,
  and a site not listed is `unknown`. Only a site on the `reviews` list is told to ask customers
  for reviews. A site whose rules forbid asking (`reviews_unasked`) is told to claim and complete
  the listing, and an `unknown` site is told to see whether it can be listed at all. A site goes
  on the `reviews` list only when its rules are known to allow asking.
- **Marking one done** sets `recommendations.acted_at` through `PATCH /api/recommendations/:id`
  with `{ "acted": true }`, or clears it with `false`. A member may update that one column
  (a column grant); a trigger replaces whatever time is sent with `now()`. `complete_scan()` never
  writes it, so no scan moves or clears the mark. A recommendation whose rule has stopped firing
  is resolved by `complete_scan()` as before; the task stays in view if it was marked (the three
  most recently marked), worded as no longer among the sites read most.
- **An action that did the work marks it instead.** `finish_action()` sets `acted_at` and
  `acted_by_action` when it records `done` for an action that points at the task
  (`recommendation_id`), in place of a member's own mark if they had made one, and leaves a mark an
  earlier action made. The trigger then refuses a member's change to that time (`NC013`), so
  `PATCH /api/recommendations/:id` with `acted` answers 409 `limit_reached`, and the task says
  "Done by Nearcited" and offers no Undo. A member's own mark is unchanged: they can clear it.
- **Showing whether it worked.** For a marked task the route counts, for the site, how many answers
  cited it and how many of those named the business, over the seven scans before the mark
  (`SCAN_WINDOW`) and over every scan since, at most `MAX_SCANS_SINCE` (60). These are read by
  `Store.listResultsAround`, separately from the rate window, because that window moves on and the
  mark does not. With fewer than `MIN_ANSWERS_SINCE` (2) answers since, the page says it is too
  early to compare. The two counts are set side by side; nothing says the work caused the change.
  The mark on the structured details uses the same read (see "The on-page check").
- **A page task is a `page:<tracked_query_id>` recommendation** (`packages/shared/src/pages.ts`),
  raised by `deriveRecommendations` through `promptsLeftOut`: an active assistant prompt (not a
  Google one) with at least `MIN_ANSWERS_FOR_PAGE` (4) assistant answers in the scan window, none of
  which named the business, for a location with a website to put the page on. The runner passes it
  the location's queries. It clears, as any recommendation does, when an answer to that prompt names
  the business. It is not a task about a source, so `buildTasks` does not carry it and the Overview
  list leaves it out. `buildPageTasks` makes it `page_tasks` on `GET /api/locations/:id`
  (`PageTaskSchema`), which the Website tab shows as "Pages that answer your prompts": the prompt, the
  count of answers and how many named the business, a mark done (the same `PATCH
  /api/recommendations/:id`) and its draft. A task marked done is kept in view while its prompt has
  since been named, as the other tasks are. An inactive prompt, retired by its owner or set
  aside by the plan, is not scanned, so nothing clears its task until a scan finishes, and a location
  with nothing to scan never has one (issue #455): `buildPageTasks` leaves the task out while it is
  still to do, so the tab offers neither it nor a draft, `currentDraftSubjects` leaves it out too,
  so asking for a draft is a 404, and `pagesToOffer` proposes no page for it (see "Actions").
  Restoring the prompt brings it back. One already marked published stays, with its page and
  counts, and says the prompt is retired or set aside, so the scans no longer ask it. For a marked task it sets side by side how many answers to
  the prompt named the business over the scans before the mark and over those since (`before` and
  `since`, a `PromptCount`, read by `Store.listResultsAround`); nothing says the page caused the
  change. Once a member says where the page is, `since.cited` also counts the answers that cited it
  (`citesPage`, which ignores `www.`, case, a trailing slash and anything after `?` or `#`).
- **Where the page is.** `PUT` and `DELETE /api/locations/:locationId/tasks/:taskId/page`
  (`apps/api/src/routes/pages.ts`) keep or take away the address in `prompt_pages`, one row for a task
  (`recommendation_id` is unique). Only the form is checked, by `readPageAddress`: https, on the
  location's own website or a subdomain of it, not its home page, at most `PAGE_URL_MAX` (500)
  characters, without the part after `#`; a failure is 422. Nothing opens the address. Only a
  member writes it, through `set_prompt_page()` and `remove_prompt_page()`, which are security-definer
  functions that answer a member of the location's organization and only for a `page:` task: to
  anyone else, the operator included, and for any other task, the route answers 404.
  `prompt_pages` has a `select` policy for whoever can read the location and one for the operator, and
  no write grant for any API role. It is deleted with its task and with its location.
- A dismissed recommendation has no task. Ticks on action-plan steps are still kept in the browser
  only. The operator's read-only view hides the buttons.
- A task about a page somebody wrote (`editorial`) can have a draft, the note to its author, and
  so can one about a directory or a review site that does not let a business ask for reviews
  (`directory`, `reviews_unasked`), whose draft is the description its listing asks for. One about
  asking customers for reviews (`reviews`) or about a site nobody knows (`unknown`) has none (the
  request to send and the code to print such a task hands over are not drafts; see below). The
  route returns `draft_kind` for a task that is still to do and whose draft can be written here, and
  `draft` once one has been asked for (see "Drafts"). The task's own wording is unchanged, and still
  composed by rule.
- **A task about asking for reviews carries the business's listing.** Such a task hands over the page
  an assistant read, which is often a list or somebody else's page, and sending a customer to where a
  review is written takes the business's own page on the site. A member gives its address once
  (`PUT /api/locations/:locationId/listings/:site`, and `DELETE` takes it away) and it is kept for the
  location and the site, not for the task (`listings`, one row for each; the term is in
  `GLOSSARY.md`), so a task that comes back finds it, and a task marked done still carries it.
  `listingSite` (`packages/shared/src/listings.ts`) names the sites that have one: those on the
  `reviews` list, Google included. What Google is asked for is not the address of a page but the
  review link Google gives a business (`asksForReviewLink`, true for google.com only; the term is
  in `GLOSSARY.md`), which its owner copies from the business's Google profile. It is kept in
  `listings` as any other is, and nothing is made from it or from the place ID a location holds. A
  site that forbids asking, a directory, a page somebody wrote or a site nobody knows has none, and
  the route answers 404 for it. `taskListing` puts `{ site, url, review_url }` on a task as
  `listing`, with `url` null until a member gives it, and null for every other task.
  `GET /api/locations/:id` reads the location's listings for it. `currentTasks`, which a draft is asked for and written
  against, carries none: a draft is written from nothing a listing holds.
- **Only the form of an address is checked, and nothing is opened.** `readListing` takes it as a
  browser would: `http://` becomes https, an address pasted without its start is given one, and what
  follows `#` is dropped. It refuses an address that is not on the site (the site or a subdomain of
  it), the site's front page, an address with a user name or password in it, and one longer than 500
  characters; the route answers 422 `validation_failed` with the sentence it returns. For google.com
  it takes an address on `g.page` or on `google.com` (or a subdomain of either) and refuses one on
  any other name, a front page, a Google search address (the path `/search`, which is what an owner
  managing a profile has in the address bar) and anything on `business.google.com` (pages only the
  owner can open), with one sentence that says where the link is. Google's help does not show what
  the link looks like, so `g.page` is taken because every account of it that could be found puts it
  there. The table holds to the same form (https, 500 characters, a site name in lower case) and to at most 50
  listings for a location (`NC015`, a `limit` error, so 409 `limit_reached`), since the site is
  whatever the caller names. The product never looks for a listing, so a member who gives a wrong
  address can still save it. For Google, `isGoogleReviewForm` narrows what the task can
  turn into a request, permanent code or transaction invitation to the two direct form
  formats listed in the README. It cannot verify which business a form belongs to.
- **Who reads and writes.** `listings` has a `select` policy for whoever can read the location and
  one for the operator, and no write grant for any API role. A request writes only through
  `set_listing()` and `remove_listing()`, security-definer functions that answer a member of the
  location's organization and no one else, the operator and the worker included (no row for a
  set, false for a removal). Setting one a second time replaces the first, keeping the row.
- **A link straight to the review form, only where the site showed its address.** `reviewForm`
  (`packages/shared/src/listings.ts`) makes the address of a site's review form from a listing's
  address, and the task carries it as `review_url`. `REVIEW_FORMS` has an entry for a site only
  when its own pages showed the address, with what was read and the day: a guessed address would
  send a business's customers to a page that is not there. Today that is bbb.org (a profile's
  address with `/leave-a-review` after it) and trustpilot.com (`/evaluate/<name>` for the company
  at `/review/<name>`), both read on 2026-10-13. A listing whose address is not of the shape that
  was read gets none, and so does every other site: the task then gives the listing, from which a
  customer finds the form. google.com is left out on purpose: what a member gives there is already
  the link to the form, so there is nothing to make. Nor is one built from a place ID. The address
  in common use for its form answered by asking for a sign-in, and no page of Google's that could be
  read says it is the form's address.
- **The task asks for the listing and shows the link.** `TaskListing`
  (`apps/web/src/components/TaskListing.tsx`) puts a field on a task that has a `listing` with no
  `url`, and checks what is pasted with `readListing` before anything is sent. Once one is kept it
  shows the link to send customers, to copy: `review_url` where there is one, with the listing it
  was made from beside it, and the listing where there is not. The listing can be changed or
  removed. The operator, reading a customer's account, is shown a listing that is kept and asked
  for none (`listingView`).
- **The task says where an owner finds Google's link.** The wording is in `askWords` and
  `keptWords` (`apps/web/src/lib/listings.ts`). An owner is assumed not to know the link exists. For
  Google the field is "Your review link from Google" and the button "Save the link", and above it
  are three numbered steps taken from Google's own help (support.google.com/business/answer/16816815,
  read on 2026-10-13): go to business.google.com signed in as the account that manages the
  business; on the Business Profile choose Read Reviews, then Get more reviews; choose Copy and
  paste it. A link to that page goes with them. Once the link is kept it is shown as Google's
  review link, with no listing beside it, since it was made from none. For every other site the field
  is still "Your listing on" and the site's name, and its hint says how to get the address: find the
  business on the site, open its page and copy the address from the top of the browser.
- **A task with a usable link also hands over a request to send.** `TaskAsking`
  (`apps/web/src/components/TaskAsking.tsx`) shows, under the link, a short message with a "Copy the
  request" button, which the owner sends to their customers themselves, by text or by email, from
  their own address or phone (the term is in `GLOSSARY.md`). `requestToSend`
  (`packages/shared/src/asking.ts`) composes it by rule from three things: the location's `name`,
  the site's name (`siteName`) and the link the task already shows (`sentLink`,
  `apps/web/src/lib/listings.ts`: the review form where its address is known, else the listing, and
  on Google the review link the owner pasted). No model writes it. It reads "Thank you for choosing
  <business>. Would you leave a review on <site>? Say what you honestly thought, good or bad: it
  helps other people decide." and then the link on a line of its own, so whatever it is sent with
  makes it one to tap. The business's name is tidied (the spaces round it and between its words) and
  the sentence is closed with a full stop unless the name brought its own. It asks every customer
  alike for what they honestly thought and never for a good review, and offers nothing in return.
  Beside it the owner is told the same of how to send it: to every customer and not only the happy
  ones, and with nothing offered in return, which is what a site that lets a business ask lets it
  ask for. `siteName` gives the name a customer knows each of the ten sites on the `reviews` list by
  (Google, BBB, Trustpilot and so on), and a site with no name on that table goes by its address;
  `sitesOfKind` (`packages/shared/src/source-kinds.ts`) lists the sites of a kind, and a test holds
  the name table to the `reviews` list.
- **The request is shown only where a link is kept, and is not a draft.** `asking`
  (`apps/web/src/lib/asking.ts`) makes nothing until the task's `listing` has a link to send, so
  there is none on a task for a site that forbids asking or whose kind is not known (those carry no
  `listing`), and none until a member gives the listing; taking the listing away takes the request
  with it. The operator, reading a customer's account, sees it too, beside a listing it cannot
  change. Nothing is sent from the page and nothing is stored: no route, no wire type and no table
  carry the request, it is worked out again from the task and the location each time the page is
  drawn, and copying it does not mark the task done. It is not a draft (see "Drafts"): no worker
  writes it, no allowance is taken from, nothing is recorded for it, and a task about asking
  customers for reviews still has no `draft_kind`.
- **A transaction invitation has its own code.** For a direct Google review form,
  `TaskAsking` also lets staff create an invitation above the request. Its QR code opens
  the public choice page. Retrying keeps the transaction ID. “Next transaction” clears the
  link and generates a new ID. The operator's read-only view omits this control.
- **The same task hands over a code to print.** `TaskAsking` shows, in a block under the
  request, the link the task shows (`sentLink`) as a QR code, with "Print a card" and "Download the
  code" (the term is "code to print" in `GLOSSARY.md`; the screen says "QR code"). `ReviewCode` and
  `DownloadCode` (`apps/web/src/components/ReviewCode.tsx`) draw it in the browser with
  `qrcode.react` (ISC, which bundles Project Nayuki's QR Code generator, MIT): `ReviewCode` is an
  SVG, for the screen and the card, and `DownloadCode` keeps a 1,024-pixel canvas out of sight and
  saves it as a PNG, named by `codeFileName` from the business and the site, such as
  `joes-pizza-google-review-code.png`. The code holds the site's own address, the same link the task
  shows, and nothing of the product's: no forwarding address, nothing counted, nothing stored,
  nothing sent. It opens that address for as long as that page is there, so a card printed before a
  link was changed opens the old one. How it is drawn is one set of values, `CODE`
  (`apps/web/src/lib/asking.ts`): error correction level M (about a seventh of the code can be lost
  to a crease or a smudge and still read), four squares of clear space round it, and black on white
  whatever the theme, since a reader may not manage a light code on a dark ground.
- **The card is a page of the web app, not a route of the API.** `ReviewCard`
  (`apps/web/src/pages/ReviewCard.tsx`) is at `locations/:id/review-card/:site`, and under
  `/operator/o/:organizationId/` for the operator (`cardPath` builds the address inside whichever
  account is being shown). It reads the location the location page already loads
  (`GET /api/locations/:id`) and finds the task for the site (`cardFor`), so it has nothing of its
  own to fetch, keep or send. It shows a card four inches by six, sized in inches and points so that
  the size on the screen is the size on paper, and shrunk to fit a screen narrower than that: the
  business's name, "How did we do? Leave a review on Google." (the site's own name where the task is
  for another), the code, and "Point your phone's camera at the code." (`cardWords`,
  `packages/shared/src/asking.ts`, which like the request asks every customer alike and offers
  nothing), inside a dashed line to cut along. Beside it, or above it on a screen too narrow for
  both, the owner is told to print the card, cut it out, hand one to every customer or leave it
  where they pay, and to offer nothing in return for a review. "Print the card" calls
  `window.print()`, and the print stylesheet (the `@media print` block of `apps/web/src/styles.css`)
  leaves only the card on the sheet. "Download the code" is here too. For a site with no link kept,
  or one no task asks for a listing on, `cardFor` finds nothing, so the page says there is no card to
  print and shows none.
- **The code is offered where the request is, and marks nothing.** `asking` makes nothing until the
  task's `listing` has a link, so there is no code for a site that forbids asking or whose kind is
  not known. The operator, reading a customer's account, sees the code and the card. Neither
  printing nor saving marks the task done. As with the request, no route, wire type or table carries
  the code or the card, and it is not a draft: no worker writes it, no allowance is taken from and
  nothing is recorded for it.
- Not built: a review-form link on any site but those two (Google's is the link its owner pastes,
  and none is made from a place ID), and anything the product does outside itself for real beyond
  the business details on a WordPress home page and a page task's copy published to a WordPress
  site. Approvals and actions exist (see "Actions"); the real kinds add those details to the home
  page of a connected WordPress site and publish a page there, and a sample kind stands in where the data is generated.

## Alerts

An alert says that something measured has changed at a location in a way its owner would want to
know (`alerts`; the term is in `GLOSSARY.md`, the decision in
`docs/adr/0015-an-alert-is-kept-not-worked-out-again.md`). There are four kinds: a drop, a
business named for the first time (`competitor`) and a site read for the first time (`site`), the
last two being first sightings, and a phone number the answers give for the business that is not
the one on file (`phone`). The rule, the sentences and the grouping are in
`packages/shared/src/alerts.ts` (`deriveAlerts`, `hasNewcomers`, `alertTitle`, `alertDetail`,
`groupAlerts`). Everything is composed by rule from counts the product holds, says what was seen
and never what to do, and no model writes one.

- **A drop is a prompt on one surface that named the business and has stopped.** It is raised when
  the latest `DROP_MISSES` (3) checks of the cell did not name the business and at least
  `DROP_NAMED_BEFORE` (3) of the `DROP_CHECKS_BEFORE` (4) before them did. It needs the cell's
  window to be full (seven checks, a full `SCAN_WINDOW`), so a new location or a new prompt is quiet
  until its seventh scan, and, among those checks, three misses with three named before them. A
  check where Google showed nothing is passed over: it neither misses nor names, so a window with
  too few shown checks raises nothing. The thresholds are public constants, not tuning. The row keeps the counts it
  rests on (`facts`: the prompt as asked, how many checks in a row missed, how many came before
  and how many of those named the business) and when the run of misses began (`since`). A drop
  that could not be raised at its third miss (the cell's window was not yet full, or alerts did
  not exist yet) counts the whole run it can see, up to four.
- **A first sighting is a business, or a site, the written answers have begun to name or cite.**
  It is raised when the written answers of the latest `FIRST_SEEN_SCANS` (3) scans name the
  business, or cite the site, in at least `FIRST_SEEN_ANSWERS` (3) answers across at least
  `FIRST_SEEN_IN_SCANS` (2) of those scans, and no written answer of any earlier scan on record
  did. Written answers are those of `CITING_SURFACES`, the assistants and AI Overview. A results
  list (the map pack, organic lists) names ten businesses every time and its tail changes daily,
  so it is not counted. A site counts once per answer, however many of its pages the answer cited.
  Names are matched with `namesMatch` and sites with `hostsMatch`, as a mention is, so a longer
  name that contains a known one, or one spaced differently, is the same business (a new branch of
  a known business is not said) and a subdomain is the same site. A spelling of the business
  itself is never gathered as a newcomer, and a business already raised and not cleared, dismissed
  or not, is not raised again under another spelling, though that spelling's subject would differ. A site that looks like a named competitor's own
  (`belongsTo`) is not said as a site: naming the competitor says it. The business's own website
  counts, and is worded apart (`facts.own`). Nothing is raised until the location has
  `FIRST_SEEN_BASELINE` scans, a full `SCAN_WINDOW`, because its first scans name everyone for the
  first time. The thresholds are public constants, not tuning. The row keeps what it rests on
  (`facts`: the business as the answers most often wrote it, or the site's host; how many answers
  and how many of the latest scans it was counted over; for a business, the first three prompts it
  was named for with their surfaces and how many prompts in all; for a site, how many of its
  answers named the business, whether it is the business's own, and the page cited most) and when
  the oldest of those scans asked (`since`). It is about no one prompt, so `tracked_query_id` and
  `surface` are null.
- **A phone number is one the written answers give for the business that is not the one on
  file.** `analyzeObservation` reads the numbers (`phonesGivenFor`, in
  `packages/shared/src/analysis.ts`), in international form and in the location's country, which
  is how a number written without its country is read. An answer goes through the businesses it
  names one after another with each one's details after its name, so a number is the business's
  when the name written nearest before it in the answer is the business's, and one written before
  any name is nobody's. The business's own name is found wherever the answer writes it, however
  spaced (`placesNamed`); the other names the answer listed are looked for as it wrote them, and
  one that is a spelling of the business's (`namesMatch`) counts as the business's too. That reads where a number stands and not what the sentence
  says, so it can be wrong about a number that follows the business's name and belongs to
  something the answer did not name. That is why one scan is not enough: it takes the same number
  in at least `PHONE_IN_SCANS` (2) scans of the window. A results list gives no numbers, and at
  most five are kept for an answer. Nothing is raised for a location with no phone on file, as
  there is nothing to differ from. There is no baseline to wait for, so it can be raised at a
  location's second scan. The threshold is a public constant, not tuning. A scan keeps 280
  characters of an answer and discards the rest, so the numbers are kept with the result
  (`scan_results.phones`), and the rule counts them over the window like anything else. A result
  sent without them, as the Worker deployed before the migration sends it, is kept with none, and
  so are the results made before numbers were read. The row keeps what it rests on (`facts`: the number and the one on file, and the country both are written out in; how
  many answers and how many scans of the window it was counted over; the first three prompts it
  was given for with their surfaces, and how many prompts in all) and when the oldest of those
  scans asked (`since`). It is about no one prompt, so `tracked_query_id` and `surface` are null.
  The address an answer gives is not read (see the end of this section).
- **"For the first time" is said of the whole record, not of the window.** Seven scans cannot say
  "first". The rest of the window is in hand and rules out nearly every candidate, the businesses
  and sites the answers name week after week. `hasNewcomers` is what is left, and only when
  something is does `runScan` call `listSeenBefore(location, sampleData, FIRST_SEEN_SCANS - 1)`,
  which calls `seen_before()` in Postgres. That returns every business as it was written and every
  cited page's address up to its path, from the written answers of the location's finished scans
  of that kind other than the newest two (the scan that just ran is not yet finished, so those two
  and it are the latest three). It decides nothing: `deriveAlerts` compares the names and sites
  itself, by the rules above. `seen_before()` is granted to the service role alone, so only the
  worker reads it. Where it was not read (`seen` is null) no first sighting is raised. It covers
  every result the location has on those surfaces, so it costs more as the history grows, which
  the window in hand keeps rare.
- **What raises one and what clears one are different conditions.** After seven scans that did not
  name the business the window holds nothing that says it ever was, so a rule that looked only
  there would stop firing and clear an alert that had not ended. `runScan` gives `deriveAlerts`
  the window and the location's alerts that are not cleared (`listAlerts`). A drop is cleared as
  `named_again` when a check from a scan after the one that raised it names the business (any
  scan in the window, once the one that raised it has left), and as `not_tracked` when the newest
  scan has no cell for it: its prompt is retired or set aside, or its surface is no longer checked. A drop is
  never cleared by age. A phone number is cleared as `no_longer_given` when no answer in the
  window gives it (one answer is enough to keep it, though two scans were needed to raise it), as
  `now_on_file` when it has become the number on file, and as `not_tracked` when the location has
  no number on file any more.
- **A first sighting is news, not a state.** Nothing ends it, so it is cleared as `old_news` when
  the scan that raised it has left the window, seven scans on. It is said once for a business or a
  site: afterwards the record holds it, so it is not raised again.
- **A dismissed alert is still current.** Dismissing takes it off the page and nothing else. The
  rule can go on firing, and a unique index allows one alert that is not cleared for a location,
  kind, subject (for a drop the prompt and surface, for a business its name as normalised, for a
  site its host, for a phone number the number) and kind of data, so the same thing is not raised
  again until the worker has cleared it and it begins afresh. A dismissed first sighting stays
  current until it is old news. A dismissed phone number stays current for good: dismissing it
  says the number is the business's own, so nothing clears it and it is never raised again,
  whatever the answers give or the number on file becomes. `complete_scan()` raises with
  `on conflict do nothing`, so running a scan twice raises nothing twice.
- **They are written with the scan.** `runScan` passes `alerts` (`{ clear, raise }`) to
  `completeScan`, and `complete_scan()` clears and raises them in the same transaction as the
  results, for manual and scheduled scans alike. A clear names an alert by its ID and touches only
  the scan's own location. The alerts are an optional fifth argument, so the Worker deployed
  before the migration, which passes four, goes on working and changes none.
- **Sample and real alerts are kept apart.** `alerts.sample_data` records whether the scan that
  raised it ran on generated data, and `listAlerts` and the location page take only the kind the
  page is showing, as the window does (see "Rates over a window of scans").
- **Who reads and writes.** `alerts` has a `select` policy for whoever can read the location
  (`can_access_location`) and one for the operator, and no write grant for any API role. Only the
  worker raises or clears one, through `complete_scan()`, and only the worker keeps that its owners
  were told (`markAlertsTold`, an update the secret key alone may make).
  `POST /api/alerts/:alertId/dismiss` calls `dismiss_alert()`, a security-definer function that
  returns a row only to a member of the location's organization, so the route answers 404 to
  anyone else, the operator included. It keeps who dismissed (the address they had then) and when,
  and changes nothing about an alert already dismissed or cleared. `subject`, `told_at` and
  `cleared_told_at` are the worker's bookkeeping, and no route sends them. An alert is deleted
  with its location.
- **What the page shows.** `GET /api/locations/:id` returns `alerts`: those not cleared, not
  dismissed and, for a drop, not about a prompt retired or set aside since the last scan, newest first. The next
  scan clears a drop on an inactive prompt. One on a surface that is no longer checked shows until
  it does. The Overview tab lists them under "Alerts", above "What to do next". The drops one scan
  raised on one surface are one card (`groupAlerts`), because a surface that stops naming the
  business does so for every prompt at once; a first sighting and a phone number each stand alone.
  Each is headed by its kind, "Dropped", "First sighting" (a business or a site) or "Phone number"
  (`ALERT_KINDS`, `apps/web/src/lib/overview.ts`). Each says what was counted and since when,
  links to where its evidence is (a drop to the Prompts
  tab, a business or a phone number to the Answers tab, a site to the Sources tab, and a site also
  to the page that was cited), and has a Dismiss that dismisses the whole card. On a phone number
  the button reads "This number is ours", since that is what dismissing it says. The locations
  table shows the count beside the location. The operator reading through an account sees alerts
  and has no Dismiss.
- **The owners are told in the scan report, once.** A scheduled scan's report already goes to the
  organization's owners where the deployment has a Resend key, the plan emails a report
  (`emails_report`) and the organization is not a test one, so an alert goes in that report and
  has no message of its own. Before sending, `runScan` asks `listAlertsToTell` what is still to
  say, for the kind of data the scan ran on (`AlertsToTell`, in `packages/shared/src/alerts.ts`):
  `raised`, the alerts not cleared, not dismissed and not yet told (`told_at` is null), and
  `named_again`, the drops the owners were told of that ended as `named_again`, were not
  dismissed, and whose ending is not yet told (`cleared_told_at` is null). They go on the report
  as `alerts`. `buildScanReportEmail` puts new alerts first, in the subject and at the head of the
  message. One group of them gives the subject `<location>: <the group's title>`: `No longer named
  for "<prompt>" on <surface>`, or `No longer named for N prompts on <surface>` when a group of
  drops is several (keywords on a Google surface); `<business> is named for the first time`;
  `<host> is read for the first time`, or `Your website is read for the first time` for the
  business's own; `The answers give a different phone number: <the number>`, written as the
  location's country writes one. Several groups give `<location>: N new alerts`, N counting
  alerts. Then comes one line for each drop that ended (`alertEnded`), then the report as it was.
  With nothing new, the subject and the message are what they were.
- **An alert is marked told only when the report went to someone.** `notify` answers whether it
  did (false, when the organization has no owner with an address), and only then does `runScan` call
  `markAlertsTold`, which sets `told_at` for the new alerts and `cleared_told_at` for the endings.
  A report that fails, or goes to nobody, leaves them untold for the next one (see "How a scan
  runs"). A manual scan sends no report, so what it raised goes in the next scheduled one if it is
  still open. An organization whose plan sends no report, or a deployment with no Resend key, tells
  no one of an alert, and the alerts still open go in its first report once it can send one.
- **What is not told.** An alert a member dismissed before it was sent. That a dismissed alert
  ended, even one the owners had been told of. That a drop ended because its prompt was retired or set aside
  or its surface is no longer checked (`not_tracked`), that a first sighting is old news
  (`old_news`), or that a phone number is no longer given or is now the one on file
  (`no_longer_given`, `now_on_file`, `not_tracked`). A drop that began and ended between two
  reports. Anything for a test organization. Telling changes nothing the page shows.
- Not built, and not planned: an alert about the address an answer gives. An answer gives part of
  an address, abbreviated differently each time, and no comparison of that is reliable enough to
  tell an owner theirs is wrong
  ([ADR 0015](adr/0015-an-alert-is-kept-not-worked-out-again.md)).

## Shareable audits

An audit is a one-off report for a business with no account (`packages/shared/src/audit.ts`). It
exists so a prospect can be shown a measurement without waiting for a window of scheduled scans to
fill.

```
npm run audit:create (owner, secret key)
        |
insert audits row (queued) ; one message per prompt: { audit_id, prompt_index }
        |
     SCAN_QUEUE  (the same queue as scans)
        |
queue consumer: runAuditPart()
        |
   the prompt, asked `samples` times on each configured assistant
        |
   buildAuditCell() per assistant -> record_audit_part()
        |
   ready once every prompt has reported
```

- **One message per prompt.** Each answer is a subrequest and a whole audit can be dozens, so one
  prompt per invocation stays inside what a Worker may do. A prompt asked again replaces its
  earlier result, so redelivery is safe.
- **Each prompt is asked `samples` times (up to 5) on each assistant.** A cell keeps the number of
  checks and mentions, the positions, the competitors, one excerpt and the cited pages. The
  providers and `analyzeObservation` are the ones scans use.
- **It refuses what a scan refuses.** On sample data, or on the default tuning in live mode, the
  audit is marked failed with a reason and the message is acknowledged. Any other error is
  recorded on the audit and rethrown so the queue redelivers; a later success clears it.
- **An audit that never finishes is failed.** A prompt that exhausts its retries never reports, and
  a later prompt's success sets the audit back to `queued`. `failStaleAudits` marks an audit still
  `queued` 30 minutes after creation as failed ("Some prompts could not be checked."). The prompts
  that finished stay and the page keeps showing them; if the missing prompt reports later, the
  audit becomes ready as before.
- **A revoked audit is skipped.**
- **No public endpoint creates an audit.** One would let anyone spend the provider budget, and
  a customer's would have to decide whose budget it was. The operator makes one with
  `POST /api/operator/audits` (see "The operator makes an audit the same way" below), or with the
  secret key from `scripts/create-audit.mjs`.

**Access is by token through a function, not by row-level security.** An audit belongs to no
organization, so there is no membership for a policy to test, and the reader has no account. The
table is closed to `anon`, and to `authenticated` except for the operator (row-level security on;
`authenticated` has `select` and one policy that answers only `is_operator()`; writes are granted to
`service_role` alone). `get_audit(token)` is `SECURITY DEFINER` and callable by `anon`: it
returns the one audit whose 64-character token matches while it is neither revoked nor past
`expires_at` (30 days), and only the fields the page shows. Otherwise it returns null, which
`GET /api/audits/:token` reports as 404 without saying which case it was. The route is registered
before the sign-in middleware, builds its client from the publishable key (`createAnonClient`),
never the admin client, and sets `Cache-Control: private, no-store` and
`X-Robots-Tag: noindex, nofollow`, because the link is the secret. `record_audit_part()` is
callable by `service_role` only.

The web pages at `/audit/:token`, `/opt-out/:token`, `/privacy`, `/privacy/<day>`, `/terms`, `/terms/2026-10-31`, `/terms/2026-12-17`, `/bot`, `/closed` and `/pricing` are rendered before the sign-in gate. The audit page polls while the
audit is queued.

## Visits from assistants

An owner can paste one line into their own site so that the site reports the visits that arrive
from an AI assistant (`visit_lines`, `visits`; the terms are in `GLOSSARY.md`, the decision in
`docs/adr/0017-a-visit-is-counted-for-whoever-holds-the-site-key.md`). What exists is the line,
the route that receives what it sends, the database function that counts it, the function and
route that read the counts added up, and a card on a location's page that shows the last thirty
days of them, hands the line to its owner, lets them check that it answers from their site and
lets an owner or admin replace its key.

```
a visitor lands on the business's own site
        |
line.js, in the visitor's browser: did this arrive from a listed assistant?
        |  no: nothing is sent
        |  yes: POST /api/visits { key, referrer, tag, path }, with the site as Origin
        v
Worker: readVisit(), assistantOf() -> Store.recordVisit()    (publishable key, no sign-in)
        |
record_visit() in Postgres: the key's location, counts_visits(), the day's ceilings
        |
visits: one more for that location, day (UTC), assistant and page
        |
204 with no body, whatever became of the visit
```

- **The line decides in the visitor's browser, and sends nothing for any other visit.**
  `apps/web/public/line.js` reports a visit when the browser names a listed assistant's site as
  where the visitor came from (a subdomain counts), or, where it names no site at all, when the
  address carries an assistant's own `utm_source` tag, which is how a visit out of an assistant's
  app arrives. A tag is not believed over a site: a tagged link somebody posted elsewhere arrives
  from elsewhere. It sends the key from its tag's `data-site`, the host the visitor came from (or
  the tag, when that decided), and the page's path, never the address the visitor came from, which
  can hold what they asked, nor what follows a question mark. It sets no cookie and keeps nothing
  in the browser. It sends the post with `credentials: "omit"` and `referrerPolicy: "origin"`, so
  the request names the site and no page of it. It does nothing for a reload or a step back to the
  page, inside a frame, a second time on a page, or without a key.
- **The assistants are listed in several places.** `VISIT_ASSISTANTS`
  (`packages/shared/src/schemas.ts`) names them and `ASSISTANT_REFERRERS`
  (`packages/shared/src/visits.ts`) holds the hosts and tags each carries. `line.js` has its own
  copy, since it is a plain script, and `apps/web/test/line.test.ts` holds it to the shared one.
  The database names them too, four times: the checks on `visits.assistant` and
  `analytics_visits.assistant`, and `record_visit()`'s and `record_analytics_visits()`'s own lists, and
  the tests in `packages/db` hold them to `VISIT_ASSISTANTS`. The assistants a customer may name for
  "How did you find us?" are the same, with `other` beside them: `FOUND_ASSISTANTS`
  (`packages/shared/src/schemas.ts`) and the check on `found_answers.assistant`, which a test in
  `packages/db` holds to it (see "Actions"). An assistant is listed only
  when its visits can be told from a search: Google's AI Overviews and AI Mode arrive from
  google.com as a search does, and Copilot's answers inside Bing from bing.com, so neither is
  counted.
- **The route** is registered before the sign-in middleware and builds its store from the
  publishable key, as `GET /api/audits/:token` does (`publicStore`). It ignores a body longer than
  4,096 characters (`LONGEST_VISIT`; one whose `Content-Length` says so is not read at all),
  checks what is left against `VisitSentSchema` (a visit, or a check), and takes the site from the
  `Origin` header, never from the body. It works out the assistant itself with `assistantOf`,
  where the site named decides and a tag counts only where none is named, and the line does not
  send it. It answers 204 with no body for a visit counted, one that was not, a body that is not
  what the line sends and a request with no `Origin`, so asking tells nobody whether a key is
  somebody's.
- **`record_visit()` trusts nothing it is told**, because the key is in the site's source and
  anyone can read it. It is a security-definer function granted to `anon`, `authenticated` and
  `service_role`, and returns whether it counted. It finds the location by its key and locks the
  line's row, so a location's visits are counted one at a time. `counts_visits()` then asks
  whether the location is not `paused_by_plan`, its organization's allowances include `visits`,
  and the host the post came from is the host of the location's `website` or a subdomain of it,
  compared in lower case without `www.` (`site_host()`), so a line copied onto somebody else's site
  counts nothing. The assistant must be one of the five. The page is cut at `?` and `#` and at 200
  characters (`LONGEST_PATH`) and must start with a slash. The day is the function's own clock in
  UTC, never the caller's. A location counts at most 1,000 visits a day (`MOST_VISITS_A_DAY`), and
  once 50 pages (`MOST_PAGES_A_DAY`) have been counted that day the visits to a page not among them
  are counted together under an empty path. The shared package holds the same numbers; the tests
  hold the function to them.
- **A check is not a visit.** When the address ends in `#nearcited-check` (`LINE_CHECK`) the line
  sends `{ key, check: true }` and no visit, even if the visit arrived from an assistant.
  `check_visit_line()` sets `visit_lines.checked_on` to today (UTC) when `counts_visits()` accepts
  the key and host, and counts nothing. The card on the location's page reads `checked_on` (see
  "The line is handed out by two signed-in routes") and says the day the line last answered.
- **What is kept is a count.** `visits` has one row for a location, a day (UTC), an assistant and a
  path, with how many. No row is a visit, and there is no time of day and nothing about the
  visitor. `visit_lines` has one row for a location, made by a trigger when the location is (the
  migration gave one to each location that existed): the `key`, 32 characters of hex from
  `gen_random_uuid()`, when it was made (`key_made_at`: with the location, or when an owner or
  admin last replaced it) and `checked_on`.
- **Who reads and writes.** Both tables have a `select` policy for whoever can read the location
  (`can_access_location`) and one for the operator, and no write grant for any API role. A caller
  who is not signed in has no grant on either. Only `record_visit()`, `check_visit_line()` and
  `replace_site_key()` write. The first two answer anyone holding a key; `replace_site_key()`
  answers only an owner or an admin of the location's organization (`has_org_role`), and gives a
  plain member, the operator and the worker no row and changes nothing. `anon` and `authenticated`
  can call none of `new_site_key()`, `site_host()`, `counts_visits()` and
  `give_location_a_line()`, and `anon` cannot call `replace_site_key()`. Apart from the payment
  webhook, which is signed, counting a visit or noting a check is the one write a caller who is
  not signed in can cause, and no route uses the admin client. Both tables go with their location,
  and the counts already kept stay readable when a plan stops including visits.
- **The line is handed out by two signed-in routes** (`apps/api/src/routes/visits.ts`), both
  through the caller's own store, so row-level security decides who sees a location.
  `GET /api/locations/:locationId/line` answers anyone who can read the location, the operator
  included, with `{ line, html, can_replace }`: the `visit_lines` row, the line to paste, and
  whether the caller may replace the key (`managesConnections`: an owner or an admin). The line
  to paste is built from `APP_URL` and the key (`lineToPaste`), so it loads the script from where
  the product is served. `POST /api/locations/:locationId/line/key` calls `replace_site_key()`
  and answers the new line with `can_replace` true; to anyone but an owner or an admin of the
  location's organization it is a 404, a plain member and the operator included. A new key has
  `key_made_at` set to now and `checked_on` cleared, since it has answered no check. The old key
  then belongs to nobody: the line still on the site counts nothing, and its checks note nothing,
  until the new line is pasted in its place. What was counted stays, since a count is kept for the
  location and not for the key.
- **The counts are read added up, by `location_visits(location, over_days)`.** It is a plain SQL
  function that runs as the caller, not a security-definer one, granted to `authenticated` and
  `service_role` and not to `anon`, so row-level security decides what is added up: a member's own
  location, or everything for the operator. For anyone else it returns the same shape with nothing
  in it. It counts back from today (UTC, today included) over `over_days` days, at least 1 and at
  most 366, and returns JSON: `since`, the first day added up; `days`, the count for each day and
  assistant that had any, oldest first; `pages`, the ten paths with the most (`PAGES_SHOWN`),
  equal counts in the order of their names; and `other_pages`, the visits kept under the empty
  path, which are the visits to pages past the fiftieth of their day. It adds up in the database
  because a location can hold up to 255 rows a day (five assistants, each on fifty pages, and the
  rest counted together), which over thirty days is past the 1,000 rows the database's API answers
  a request with and would be cut without an error (see "Limits to design around"). A location's
  `visits` are read this way and never row by row.
- **The counts are served by a third signed-in route**, `GET /api/locations/:locationId/visits`
  (`apps/api/src/routes/visits.ts`), through the caller's own store. `Store.getLocationVisits`
  calls the function for the last thirty days (`VISITS_SHOWN_DAYS`) and parses the answer with
  `LocationVisitsSchema`, which does not hold an assistant to the list, so a build that does not
  know one yet still shows it. It answers anyone who can read the location, the operator
  included; to anyone else the location reads as missing, a 404. Nothing is generated: on sample
  data and for a test organization the route returns what the site really reported, so the card
  has nothing to show there until a line really reports a visit.
- **The card shows the counts first.** `apps/web/src/components/VisitCounts.tsx` heads the card,
  above the line. It begins with the total over the last thirty days as a big figure with the words
  under it ("7 visits in the last 30 days", `lineHeadline`), or, with none, the sentence "Your site
  has reported no visit from an assistant in the last 30 days.". Where there are visits it then
  shows three native tables: by assistant, and folded under it, behind "By day · By page landed
  on", by day and by page. By assistant, the one with the most first. By day, newest first, with which assistants a
  day's visits came from, and a note on a day that reached 1,000 (`MOST_VISITS_A_DAY`), the most
  counted in a day, which may therefore have had more. By page landed on, the ten with the most,
  and an "Other pages" row for the visits to pages past the fiftieth of their day. Under them it
  always makes two statements. The first is what the count leaves out, so that it is read as at
  least this many: Google's AI Overviews and AI Mode, and Copilot inside Bing, arrive as a search
  does; an assistant's app may say nothing of where a visitor came from; and a browser may block
  the line. The second is that anyone who reads the key can send made-up visits, so nothing else
  is worked out from the count, and that a day is a day in UTC. The adding-up for the page and its
  wording are in `apps/web/src/lib/visits.ts` (`visitsShown`, `lineHeadline`, `COUNT_WORDS`,
  `assistantName`).
- **The card is `apps/web/src/components/VisitLine.tsx`**, titled "Visits from assistants", on
  the location page's Website tab. It is shown where the organization's allowances include
  `visits` (`visitsOffer`, `apps/web/src/lib/visits.ts`). Where they do not, it says "Your plan
  does not count visits from assistants." only if some plan on sale includes visits, which it
  reads from `GET /api/plans`, and gives the owner a link to the plans; where no plan does, it
  shows nothing. Every paid plan includes visits, so the sentence is what an organization on the
  free plan, or one moved down to it, sees. Such a card shows no line and counts nothing more. It
  still shows the last thirty days of what was counted while a plan counted it, and where nothing
  was counted it says nothing of counts, so nobody is told that a site reported no visit when
  nothing was listening. A test organization has the allowance and so sees the card with the
  line. Under the counts the card says what the line collects and what it does not, offers "Copy
  the line" and the line itself, says in plain words that it goes in the site's header code, and
  says where that is in WordPress, Wix, Squarespace and Shopify (`BUILDERS`). "Check the line"
  opens the website on file with `#nearcited-check` on the end (`checkAddress`) in a new tab; from
  then the page asks the route every three seconds (`LOOKING_MS`) for up to two minutes
  (`LOOKING_FOR_MS`) whether the line has answered, stops when it has, and says the day, in UTC, it
  last did. For an owner or admin there is also "Replace the key", which asks first in the page's
  dialog ("Replace the key?", `REPLACE_KEY_ASK`, through `Asking`) and says the line on the site
  stops counting until the new one is pasted. A location with no website on file
  is asked for it first, because a visit counts only on that website, and a location paused by its
  plan is told its visits are not counted. The operator reading a customer's account sees the counts, the line and
  the check, and no way to replace the key. The counts come through `VisitSources`, which gives
  the line and Google Analytics a column each, side by side, where there is one to show (see
  "Sessions from assistants, read from Google Analytics"), and otherwise shows the line's alone.
- **The Overview gives the totals too.** Its "From your website" card (`WebsiteCard`,
  `apps/web/src/components/OverviewSide.tsx`) says at least how many visits the line counted, about
  how many times the assistants' fetchers read the site (see "Fetches of a business's own site";
  the search engines' crawlers are left out) and how many of the website checks passed. Each
  figure is there only where the Website tab shows it, under the same plan rules
  (`websiteFigures`, `apps/web/src/lib/overview.ts`, which goes by `visitsWorthShowing` and
  `fetchesInView`), and the card is left out where it would have none. It never adds Google
  Analytics' sessions. The Overview and the Website tab read the counts through one query each
  (`visitsQuery` in `apps/web/src/lib/visits.ts`, `fetchesQuery` in `apps/web/src/lib/fetches.ts`), kept as read for
  five minutes (`COUNTS_FRESH_MS`), so opening one after the other asks each route once.
- **`visits` is an allowance that is included or not.** It is in `allowance_kinds` (not counted)
  and `ALLOWANCE_KINDS`, and `VISITS_ALLOWANCE` is its key. Every paid plan includes it and the
  free plan does not (see "Tenancy"). Counting a visit takes nothing from a month.
- **Nothing rests on the count.** Anyone who reads the key can post made-up visits from a client
  that names the site, so the count can be padded, and the ceilings only bound how much one key
  can write. No score, alert, task or bill is worked out from it, and the card says so beside the
  counts ([ADR 0017](adr/0017-a-visit-is-counted-for-whoever-holds-the-site-key.md)).
- **The privacy policy says what the line collects**
  (`apps/web/src/pages/legal/privacy-versions.ts`).

## Connections

A connection is an organization's standing sign-in to an outside account (`connections`; the term
is in `GLOSSARY.md`, the decision in `docs/adr/0013-a-sign-in-is-sealed-by-the-worker.md`). What
exists is making one, listing them, reading what one reaches, saying which of those is each
location's, breaking one that stops working, pausing one the plan stops including, and removing
one. There are six kinds, `sample`, `wordpress` (see "A WordPress site" below), `hosted_pages`
(see "An answer subdomain" below), `cloudflare` (see "Fetches of a business's own site"),
`google_analytics` (see "Sessions from assistants, read from Google Analytics") and
`review_requests` (see "Review requests" below). Nothing reads
anything from an account beyond what it reaches, but for a Cloudflare zone's request counts and a
Google Analytics property's sessions from assistants, and nothing is done through either kind (see
"Actions" for the rest). The `sample` kind never fails and needs no allowance, so only the other
five can break or pause in practice.

- **Only an owner or admin connects or removes.** `create_connection()` and
  `request_connection_removal()` are security-definer functions that return no row to anyone else,
  so `POST /api/organizations/:organizationId/connections` and `DELETE /api/connections/:connectionId`
  answer 404 as they do for a stranger. Members read their organization's connections through a
  `select` policy, the operator reads all of them, and no API role writes the table directly.
  `GET /api/organizations/:organizationId/connections` also says whether the caller may change
  them (`can_manage`, from `has_org_role`), which is false for a plain member and for the operator
  reading through the account.
- **The sign-in is sealed by the Worker and kept apart.** `apps/api/src/connections/seal.ts` seals
  it with AES-256-GCM under `CONNECTIONS_KEY`, a Worker secret of 32 random bytes in base64. Each
  sealing uses a fresh nonce and authenticates the connection's ID, so sealed text moved to
  another connection's row does not open. It is stored in `connection_secrets`, which has
  row-level security on, no policy and no grant to any API role, the operator included. Only the
  Worker's secret key reaches it, and `getConnectionSecret` is the only read. `connections`
  has no column for it, and no route or wire type carries a sign-in, sealed or not. A request
  writes a sign-in and never reads one: the Worker chooses the connection's ID, seals the
  sign-in to it and hands the sealed text to `create_connection()`, which stores both rows in one
  transaction.
- **Removal is two steps.** `DELETE /api/connections/:connectionId` calls
  `request_connection_removal()`, which marks the connection `removing` and records who asked (as
  the address they had then) and when. The route then queues `{ connection_id, step: "remove" }`,
  and the queue consumer runs `removeConnection`: it opens the sign-in, takes back the access at the outside
  service, then calls `finish_connection_removal()`, which only the worker may call. That marks
  the connection `removed`, clears what it reached, deletes the sign-in and the matches, and keeps
  the row as a record of who connected it and who removed it. Asking twice changes nothing
  recorded, and running the step twice is safe: `finish_connection_removal()` answers false when
  none is waiting. A sign-in the Worker cannot
  open (another key, or none) is deleted all the same, without taking the access back. The
  `sample` kind has none to take back, and nor do review requests, whose removal lets the receipt
  address go (below). A `wordpress` one deletes its application password at the
  site (below), and a `google_analytics` one posts its refresh token to Google's revoke endpoint.
- **A lost message is asked for again.** If the send fails, the request still succeeds and logs it.
  If a step throws, the queue redelivers it, and after `maxRetries` it goes to the dead-letter
  queue. Either way the connection stays `removing`, and every 15 minutes the schedule queues again
  (`requeueStalledRemovals`) each removal asked for more than 15 minutes ago.
- **A sync reads what the sign-in reaches.** Connecting queues `{ connection_id, step: "sync" }`;
  if the send fails the request still succeeds and logs it. The queue consumer runs
  `syncConnection`: it opens the sign-in, reads the list of things the account reaches (a profile,
  a site, a property: each an `id` and a `label`) and hands it to `record_connection_sync()`, which
  only the worker may call. That keeps the list in `connections.choices` and sets `last_synced_at`;
  only the worker writes either. Nothing else is read from the account. The `sample` kind reaches
  three sample listings and asks nobody anything. A `working` connection is read, and so is a broken
  one that only kept failing (below); any other is left as it is. So is one whose sign-in the
  Worker cannot open (another key, or none): that is reported `unreadable` and acknowledged, since
  trying again would not help, and it does not count as a failed read. Running a sync twice is
  safe. There is no "sync now".
- **The schedule keeps it fresh.** The daily run queues a sync for every working connection, and
  every broken one that only kept failing, never synced or last synced more than 20 hours ago
  (`enqueueDueSyncs`, through `connections_due_for_sync()`, longest-waiting first, at most 100 a
  run in one `sendBatch`). Every 15 minutes the schedule also queues again the first sync of a connection made in the
  last day, and more than 15 minutes ago, that still has none (`requeueFirstSyncs`), so a lost
  message does not leave the owner waiting for the daily run.
- **A connection breaks when it cannot be read.** `syncConnection` keeps a failed read through
  `record_connection_failure()`, which only the worker may call. A read that throws `SignInRefused`
  (the outside service refused the sign-in: the password changed, or the access was taken away
  there) breaks the connection at once, with `broken_reason` `refused`. Any other failure counts one
  for that day (UTC; `failed_days`, `last_failed_on`) however often it was tried, and the third day
  in a row breaks it, with `broken_reason` `failing`. The function answers nothing for a connection
  that is neither working nor broken, and says whether this failure is what broke it. The queue
  message is acknowledged either way; the daily run tries again.
- **One that only kept failing mends itself; one that was refused waits.** A `failing` connection is
  still synced once a day, and a read that works (`record_connection_sync()`) makes it `working`
  again and starts its count over. A `refused` one is not read at all. Its owner removes it and
  connects the account again: signing in again without removing it is not built.
- **Its owners and admins are told.** When a failure is what broke the connection, `syncConnection`
  emails the organization's owners and admins (`listManagerEmails`; the wording is
  `apps/api/src/email/connection-broken.ts`) and keeps when (`broken_told_at`). The daily run
  reminds them once, a week after they were told, if it is still broken
  (`remindBrokenConnections`; `broken_reminded_at`). If the email could not be sent when it broke,
  the daily run sends it (`tellBrokenConnections`), and the reminder is a week after that. No
  email goes for a test organization, nor where `RESEND_API_KEY` is not set. A send that fails is
  logged and does not undo what was recorded. Mending clears all of it, so a connection that
  breaks again is told again.
- **A plan that stops including a kind of connection pauses it.** `connection_kind_allowances` says
  which allowance a kind needs, and a kind not listed needs none: `sample` needs none,
  `wordpress` needs the `wordpress` allowance, `hosted_pages` the `hosted_pages` one,
  `cloudflare` the `fetches` one and `google_analytics` the `visits` one. `CONNECTION_KIND_ALLOWANCES` (`packages/shared/src/schemas.ts`) is the same list, and a test
  in `packages/db` holds the two equal. The table has row-level security on, no policy and no grant
  to any API role. `create_connection()` refuses a kind the organization's allowances do not include
  (`NC012`), and `availableConnectionKinds` leaves it out. `fit_connections_to_plan()`, which
  `apply_plan()` and `operator_set_limits()` call, pauses the organization's working or broken
  connections of a kind its allowances no longer include (`paused_at`), and brings back the paused
  ones they include again, broken if it was broken. A paused connection is not read, and matching
  refuses it, with the reason. Its sign-in is kept, so going back to the plan restores it without
  signing in again.
- **After thirty days paused it is removed.** The daily run calls `expire_paused_connections()`
  (`expirePausedConnections`), which only the worker may call. It marks each connection paused for
  thirty days `removing` (an answer subdomain 120 days, once its pages have sent visitors on for
  ninety; see "Hosted pages"), with `removal_reason` `plan`, and queues the `remove` step for each, which
  the worker finishes like any removal and keeps the row as the record. A removal someone asked for
  records `removal_reason` `asked`.
- **Matching says which of those is a location's, and only an owner or admin can.**
  `PUT /api/connections/:connectionId/locations/:locationId` calls `match_connection_location()`
  and `DELETE` on the same path calls `unmatch_connection_location()`. Both are security-definer
  functions that return nothing to anyone but an owner or admin of the connection's organization,
  and nothing for a location of another organization, so the routes answer 404. Matching refuses,
  with the reason (error code `NC012`, a `limit`, so 409 `limit_reached`), a choice the account
  does not reach, one that is already another location's, a location that already has an account
  of the same kind (two would leave no saying which acts), and a connection that is not `working`
  (a broken one, a paused one and one being removed each say why).
  Matching again replaces the earlier match. A match keeps its choice through later syncs and takes
  the name the choice has then. A match also queues a sync, so the worker can propose actions for
  the location without waiting for the daily run; if the send fails, the request still succeeds and
  logs it.
- **Matches are read with the location.** `connection_locations` has a `select` policy for whoever
  can read the location (`can_access_location`) and one for the operator, and no API role writes
  it. `GET /api/organizations/:organizationId/connections` carries each connection's `choices` and
  `matches`, and `GET /api/locations/:id` the `connections` it is matched to.
- **The sample kind is offered only where the data is generated.** `availableConnectionKinds`
  returns `sample` for a deployment in mock mode, or for a test organization in any deployment,
  and leaves out a kind the organization's allowances do not include. It makes up a sign-in and
  calls the account "Sample account", so the path runs with no outside account. On live data it
  offers `wordpress` and `cloudflare`, and `google_analytics` where the deployment has its project
  at Google, to an organization that is not a test one and whose allowances include each. It never
  offers `hosted_pages` here, which is set up from a location (below). The page leaves `wordpress`
  and `hosted_pages` out of its connect buttons, gives `cloudflare` a form of its own and
  `google_analytics` a button that starts Google's sign-in.
- **A Cloudflare account is connected with a token, and matched by the worker.** The generic
  route takes `{ kind: "cloudflare", token }` (`CloudflareTokenSchema`), labels the connection
  "Cloudflare token", seals the token as the sign-in and queues the first sync; it never tries the
  token, so one Cloudflare refuses breaks the connection moments later. The match routes, and
  `match_connection_location()`, refuse a Cloudflare connection (`not_matched_by_hand`): its zones
  are matched to locations by the worker (see "Fetches of a business's own site"). It proposes no
  action (`proposeAfterSync`). Removing one deletes the token here and nothing at Cloudflare, since
  a token cannot delete itself; the remove screen tells the owner to delete it there.
- **A WordPress site is connected from its location.** The generic
  `POST /api/organizations/:organizationId/connections` refuses the kind with 422
  `connect_from_location`. `apps/api/src/routes/wordpress.ts` has two routes for an owner or an
  admin of the location's organization (404 to anyone else, the operator included).
  `POST /api/locations/:locationId/wordpress/check` asks the location's website, with no sign-in,
  whether it is a WordPress whose REST index advertises an application-passwords authorization
  endpoint, and answers `ready`, `not_wordpress`, `passwords_off`, `unreachable` or `no_website`.
  The browser then sends the owner to that endpoint on their own site, with the app name
  Nearcited, a fixed app id and return addresses at `/wordpress/return`. WordPress hands back the
  site, a user name and a new application password on that address. `main.tsx` takes them off the
  address with `history.replaceState` before the app draws, believes them only with the state the
  tab kept in `sessionStorage`, and posts them once; `apps/web/public/_headers` gives that path
  `Referrer-Policy: no-referrer`. `POST /api/locations/:locationId/wordpress` signs in with them,
  checks the site is the location's website and the account has `publish_pages`, reads the
  password's uuid, seals `{ site, api, user, password, uuid }`, creates the connection through
  `create_connection()` with `from_location`, and queues the first sync. It never returns the
  password. It answers 422 `not_this_site`, `refused` or `cannot_publish`, 502 `unreachable`, 409
  `already_connected`, 503 `connections_unavailable` and 422 `connection_unavailable`.
- **A WordPress request is held to the site.** `apps/api/src/connections/wordpress.ts` finds the
  REST root from the home page's `Link: rel="https://api.w.org/"` header, or `/wp-json/` beside it,
  or `?rest_route=` on a site without pretty links. Every request without a sign-in goes through
  `safeSiteUrl` and each redirect is checked again. A signed request (`signedIn`) goes only over
  https to the site's own host (`www.` ignored) and never follows a redirect, so the password
  cannot be sent anywhere else. `WORDPRESS_LOCAL_ORIGIN` lets one origin on a developer's machine
  be reached over http and is never set on a deployment. A 401 or 403 throws `WordPressRefused`,
  which breaks the connection as `refused`. A sync reads the one site as the one choice, its home
  address with the label "name (host)". Removal deletes the application password by its uuid; if
  the site cannot be asked, the connection is still removed and the product's copy is deleted, and
  the failure is logged.
- **The first sync matches the location it was made from.** `connections.for_location` holds the
  location a connection was made from. `record_connection_sync()` matches it on the first sync
  when the account reaches exactly one thing, that location has no account of that kind and the
  thing is no other location's, then clears `for_location` either way. `create_connection()`
  takes `from_location` and returns no row when it is not a location of the same organization.
  The `wordpress` allowance is included or not, with no number. Pro and Enterprise include it,
  the migration `20261014110000_wordpress_connections.sql` put it on them and on each
  organization already on them except a test organization, and the Website tab's card appears only
  where the plan includes it.
- **An answer subdomain is set up from its location, and has no sign-in.**
  `POST /api/locations/:locationId/hosted-pages` (`apps/api/src/routes/hosted-pages.ts`) is for an
  owner or admin and answers 404 to anyone else; `GET` on the same path is for anyone who can read
  the location. The generic connect route refuses the kind with 422 `connect_from_location`, and
  `create_connection()` refuses it too. `create_answer_subdomain()` makes the connection, its match
  to the location and its `answer_subdomains` row in one step: the name is the owner's one word in
  front of the website's domain (`website_domain()`; `answerHostname` in the shared package works
  out the same), and the connection gets a random target of its own, `<12 characters>.pages.nearcited.com`.
  It refuses a test organization, a plan without the `hosted_pages` allowance, a location without a
  website, and a location that already publishes somewhere (an answer subdomain or a WordPress
  connection, each of which refuses the other: `hosted_pages_connected` on the WordPress routes,
  `wordpress_connected` here). The route also refuses a name that already resolves to anything
  (`in_use`), so a subdomain in use is not broken, and a name another live connection holds (`taken`;
  a unique index holds a hostname to one connection until its removal finishes). A deployment with no
  `CLOUDFLARE_HOSTNAMES_TOKEN` and `CLOUDFLARE_ZONE_ID` offers none, except on sample data
  (`hosted_pages_unavailable`; `barred` says why on the `GET`). The match routes refuse an answer
  subdomain (`not_matched_by_hand`), since it belongs to the location it was made for, and deleting
  the location removes it.
- **A name is registered only once its record points at the connection's own target.** The first
  check is queued when it is made; `syncConnection` runs `checkAnswerSubdomain`
  (`apps/api/src/connections/index.ts`) for the kind. The worker looks the name up over
  DNS-over-HTTPS (`cloudflare-dns.com`) and records what it found: `missing`, `ours`, `proxied` (a
  Cloudflare proxy hides where it points) or `elsewhere`. Only `ours`, a CNAME to this connection's
  target, has it registered at Cloudflare as a custom hostname (`registered_at`). That is what stops
  an account that made the subdomain first from putting its pages on someone else's domain. Once
  Cloudflare reports the hostname and its certificate active, the name is `live_at`; the worker
  then reads the business's home page for a link to it (`home_links`) and, once, emails the
  owners and admins that it works (`live_told_at`, set only when the email went). A check that
  throws counts as a failed sync of any connection. On sample data, or where nothing is
  configured, nothing is looked up or registered, and the check only records that it ran. A live
  name is served by the Pages Worker (see "Hosted pages").
- **The schedule keeps waiting names moving.** Every 15 minutes it queues a check of each
  answer subdomain still working, not yet live and connected in the last thirty days, that has not
  been checked for ten minutes (`answer_subdomains_to_check()`, at most 100 a run), so an owner who has just added the record
  sees it work within minutes. The daily run calls `expire_unclaimed_answer_subdomains()`
  (`expireUnclaimedAnswerSubdomains`, worker only), which starts the removal of each not live
  thirty days after it was made (`RECORD_WAIT_DAYS`: its record never pointed at its target, or its
  certificate was never issued) with `removal_reason` `unclaimed`, and queues its removal. A
  location's deletion starts the removal of its answer subdomain (`removal_reason` `location`),
  which the sweep of stalled removals finishes within half an hour.
- **Removing one deletes the custom hostname and tells the owners.** `removeConnection` takes the
  hostname off Cloudflare where it was registered, calls `finish_connection_removal()`, which lets
  the name go, and emails the owners to delete their record, saying why (asked, plan, unclaimed or
  location). The card then says which name was removed and why, until another is set up.
- **A name is checked before it is taken.** The request refuses a name that already resolves, so
  nothing using it breaks, unless it is a CNAME to one of Nearcited's own targets, left from an
  attempt that was let go. A website at a site builder's own address (`BUILDER_DOMAINS`, such as
  `wixsite.com`) has no domain of its owner's, so the card offers nothing there
  (`no_own_domain`). The card warns when the website has moved to another registered domain
  (`underWebsite`); a move within the same one, such as to `shop.`, still matches.
- **Hosted pages are an allowance, included or not.** `hosted_pages` has no number. Migration
  `20261016100000_hosted_pages_kind.sql` added the kind of connection and
  `20261016110000_answer_subdomains.sql` the table, the functions, the allowance's entry in
  `connection_kind_allowances` and its turning on for Pro and Enterprise (see "Tenancy"). The
  members of the organization and the operator read an answer subdomain, but not `cloudflare_id` or
  `live_told_at`; no API role writes the table.
- **Review request setup is limited to sample data.** Real organizations on a live deployment
  see `barred: "disabled"`, direct sites and no receipt settings. Setup and address replacement
  return 422 for managers even with an allowance. The following setup applies to simulations.
  Issue #290, part of
  #146 (`docs/adr/0011-the-product-does-the-work-and-the-owner-approves.md`,
  `docs/adr/0031-a-customer-contact-is-read-only-by-the-worker.md`).
  `POST /api/locations/:locationId/review-requests` (`apps/api/src/routes/review-requests.ts`) is
  for an owner or admin: a plain member and the operator get 403 `owners_and_admins_only`, and a
  stranger 404. `GET` on the same path is for anyone who can read the location, and says why they
  cannot be turned on (`barred`), the sites they may ask for and, while they are on, their settings.
  The generic connect route does not take the kind and `create_connection()` refuses it.
  `turn_on_review_requests()` makes the connection, its match to the location and its
  `review_request_settings` row in one step, with a new receipt address: 32 hex characters from
  `gen_random_uuid()` (`new_receipt_address()`, which no API role may call), written out as a
  subaddress of the receipts mailbox, `receipts+<name>@nearcited.com` (`receiptAddress`,
  `packages/shared/src/review-requests.ts`, and `export_organization()`). It
  refuses a plan without the `review_requests` allowance, a location that has them on already, one
  with no time zone (a request would be sent at a time of the location's day), one whose
  `primary_category` names a kind of business whose list of customers is confidential
  (`is_confidential_category()`, by a whole word or phrase of a list of medical, dental, mental
  health, legal and financial-advice words, in any case and as a plural, erring toward refusing;
  `CONFIDENTIAL_KINDS` and `isConfidentialCategory` in the shared package hold the same list, and a
  test in `packages/db` holds the two together), a call without `confirmed` (the owner's word that
  the list is not confidential and the customers expect to hear from them), a site where the
  location has no listing with a review form, and a reply address that is not one. The route checks
  the same first, so it can say which (409 `already_connected`; 422 `connection_unavailable`,
  `no_time_zone`, `confidential`, `no_site` or `not_a_site`). The sites are `qualifyingSites`: the
  review sites where the location's listing gives a review form, which today is Google's review
  link, a BBB profile and a Trustpilot page, each with the link a customer would be sent and how
  many answers in the scan window cited it, the one cited most first, which the card chooses to
  start with. Generated and real results never share the window. With `no_site`, a member can
  add a listing here without a task. The card uses the same listing route and checks that the
  address gives a direct review link before saving it. Turning them on approves the
  wording, which is composed by rule (`reviewRequestEmail`): the request to send (see "Tasks"), then
  a line saying Nearcited sends it for the business and a reply goes to the business, then a line to
  opt out with. It is not kept, and nobody edits it. Who turned them on, and when, is the
  connection's. `replace_receipt_address()` (`POST /api/locations/:locationId/review-requests/address`,
  the same callers) gives a new address; the old one belongs to nobody from then on. They are turned
  off with `DELETE /api/connections/:connectionId`: `removeConnection` has nothing outside to take
  back, and `finish_connection_removal()` sets `released_at`, letting the address go. Deleting the
  location starts their removal (a trigger, `removal_reason` `location`), which the sweep of stalled
  removals finishes. Turned off, paused or removed, they delete every contact of the location at
  once (below). A sync reads nothing and only records that it ran, but for a test organization
  and on sample data, where it makes up the day's receipts (below); no action is proposed after
  one, and the match routes refuse them (`not_matched_by_hand`). A location has them on once at a
  time, and they can be turned on again, with a new address, once the removal has finished. The
  "Review requests" card is on the location's Settings tab, shown only where the organization's
  allowances include the kind. A ready contact becomes a review request, an action of its own kind
  that takes from the allowance, which is counted and on no plan (see "Actions" and "Tenancy").
- **Receipt processing is simulated.** The Worker refuses inbound mail. Tests use
  `apps/api/test/legacy-receipts.ts` to exercise historical records and signed links.
  The legacy parser and database procedures remain available for those scenarios.
  `receive_receipt()` keeps the sender in `receipt_senders`, the first time as
  `waiting`, and the customer's address and the day of the job in `customer_contacts`, once for a
  location, an address and a day. A contact from a confirmed sender is `ready`; one from a waiting
  sender is `held`. `confirm_receipt_sender()` makes what that sender sent `ready`, and
  `decline_receipt_sender()` deletes what it held, and from then on what it sends is dropped. Both
  answer an owner or admin of the organization and no one else, the operator included, and only
  for a sender still waiting (`POST /api/receipt-senders/:senderId/confirm` and `/decline`, which
  answer 404 to anyone else). The daily run deletes a contact held seven days
  (`drop_expired_held_contacts()`), and the daily notice to the owners names each waiting sender
  once for each receipt it held since it was last named (`receipt_senders.untold`; see "Actions").
  Nothing readable about a customer outlives its use (issue #294, part of #146). A trigger on
  `actions` (`forget_asked_contact`) deletes a contact as its review request is done, declined or
  lapses. A failed one is kept while a member can still ask for it again. Every 15 minutes
  the worker calls `drop_spent_contacts()`, which deletes that one, and a ready contact nobody was asked about, once
  the week after the job is over. The request stays, with `contact_id` cleared, and a trigger on
  `customer_contacts` (`forget_masked_contact`) writes "a customer" over the masked address in its
  summary, so the history and the owner's download keep no copy. A stop is kept by fingerprint
  alone and a contact holds none, so a waiting request's contact goes when the worker next reads the
  stop, at the latest as it would have been sent, and not as the customer opts out.
  When a location's review requests stop, turned off by an owner or admin, paused by
  `fit_connections_to_plan()` because the plan no longer includes them, or removed with the
  location, a trigger on `connections` (`stop_review_requests`) deletes every contact of the
  location at once, held ones included, and lapses its requests still waiting (see "Actions"). It
  ends the location's simulated invitations and deletes their addresses too. The
  fingerprints asked, opted out and stopped are kept, so turning them on again asks nobody twice.
  `receive_receipt()`, `record_receipt_drop()`, `drop_expired_held_contacts()` and
  `drop_spent_contacts()` are the worker's alone. `customer_contacts.address` is granted to no API role: members and the operator read the
  contact through `masked` (`j•••@gmail.com`, a generated column that writes what `maskAddress`
  does) and the day, the Supabase store selects contacts by named columns, and no route or wire
  type carries the address. `GET /api/locations/:locationId/receipts`, for anyone who can read the
  location, answers the senders and the latest 200 contacts (`RECEIPTS_LISTED`), newest first, and
  the receipts dropped in the last 30 days by reason (`RECEIPT_DROPS_DAYS`), with `can_manage`.
  The "Review requests" card shows them on the location's Settings tab, with Confirm and Decline
  for an owner or admin. For a test organization and on sample data, each sync of the review
  requests makes up one to three receipts for the day before, from the waiting sender
  `receipts@example.com` to customers at `example.com` (`sampleReceipts`,
  `receiveSampleReceipts`), kept as `sample_data`; the same day makes the same ones, so a second
  sync keeps nothing more.
- **Without the key nothing can be connected.** With no `CONNECTIONS_KEY`, `available` is empty and
  `POST` answers 503 `connections_unavailable`. A kind that is not offered answers 422
  `connection_unavailable`. A value that is not base64, or not 32 bytes, throws instead of
  sealing weakly. Changing the key makes every sign-in already kept unreadable (see "Known gaps").
  Review requests also need this key (see "Actions"). Changing it breaks fingerprint matching
  and invalidates review form links. Unsubscribe links remain verifiable only while the key
  that signed them is available through `CONNECTIONS_KEY` or `REVIEW_LINK_KEYS`.

The Connections page is at `/connections`, and at `/operator/o/:organizationId/connections` for
the operator reading through an account, where `can_manage` is false and nothing on it can be
changed: nothing is offered to connect, not even greyed out, and the note a member sees, that only
an owner or an admin connects or removes an account, is left out (`useViewing().readOnly`). The
app bar links to it once an account has been connected or one could be, and says how
many are not working. Each account's card is headed by its kind and a chip saying where it stands
(`connectionChip`, `apps/web/src/lib/connections.ts`), which says what is awaited rather than
"Working" until the worker has read the account once. Once it has, a working account's card says
when it was last read and lists the locations: an owner or admin chooses which of the things the
account reaches is each one's (what is another location's already is not offered), and anyone else
reads the match. A location's Settings tab has a "Connected accounts" card while it is matched to something. A broken
account says why, a paused one says until when its sign-in is kept, and a removed one says whether
somebody removed it or its plan had not included it for thirty days (120 for an answer subdomain).
While a removal is waiting, or
a new account has not been read yet, the page asks again every couple of seconds.

## Hosted pages

A business's answer subdomain is a custom hostname on the `nearcited.com` zone (Cloudflare for
SaaS), so its requests reach that zone's routes under the business's own name. They are answered by
a second Worker, `nearcited-pages` in `apps/pages`, which serves hosted pages and nothing else
(`docs/adr/0019-hosted-pages-are-served-by-a-worker-of-their-own.md`). Registering a subdomain
stays the main Worker's (see "Connections"); the Pages Worker only serves what is registered.

- **It holds no secret and reads through one function.** Its settings are `SUPABASE_URL` and the
  publishable key, both read from `apps/api/deployment.json` by `apps/pages/cloudflare.config.ts`.
  For a request it calls the database function
  `hosted_page(host, path)` over PostgREST with that key. The function (`security definer`, granted
  to `anon`, `authenticated` and `service_role`) answers only for a live answer subdomain: `live_at`
  set, not released, and its connection working, broken or paused. Its answer has a `kind` of
  `list`, `page`, `gone` or `missing`, with the business's name, website, address and phone; for any
  other host it answers null. A trailing slash is the same address. The Worker parses the answer
  with `HostedAnswerSchema`. The table behind it, `hosted_pages`, is read by no caller who is not
  signed in; the location's members and the operator read it through policies, and no API role
  writes it.
- **What it serves.** The list of live pages at `/`, a page at `/<slug>`, 410 for a page that was
  taken back, 404 for an address with none, `robots.txt` (everyone allowed, the sitemap named),
  `sitemap.xml`, and the IndexNow key file at `/<INDEXNOW_KEY>.txt` (the constant is in
  `packages/shared/src/hosted-pages.ts`). A host that is not a live answer subdomain gets a bare 404
  "Not found" whatever it asks. Only GET and HEAD are answered; anything else is 405. A request over
  http is sent to https with a 301. A certificate authority's checks, under
  `/.well-known/acme-challenge/` and `/.well-known/pki-validation/`, are handed on untouched over
  either, before anything else, since Cloudflare answers them for a custom hostname and the
  certificate is never issued otherwise.
  Every answer carries `Cache-Control: public, max-age=300` and a policy that forbids scripts,
  images and everything else a page could fetch. A page taken back can therefore still be read for
  up to five minutes.
- **A page is plain HTML.** The business's name links to its own site; the stored copy is rendered
  as headings and paragraphs, every word as text; the closing line is composed by rule from the
  location as it is when the page is served (`pageClosing`); the structured details
  (`buildBusinessBlock`) are the one script, as JSON-LD; and a generator tag is all of Nearcited's
  on it.
- **When the database cannot be read** it answers 503 with `Retry-After: 300`, not cached, so a
  crawler comes back and does not take the page for gone.
- **It hands the zone's own names on.** A route runs before a custom domain on the same zone, so the
  `*/*` route the Pages Worker needs would catch `nearcited.com`. The setup
  (`scripts/hosted-pages-setup.sh`, run once by the owner after a deploy) first puts a route with no
  Worker on `nearcited.com/*`, so the app is not routed through the Pages Worker at all, and the
  Pages Worker passes any request for `nearcited.com` or a subdomain of it straight on
  (`fetch(request)`) in case it is reached for one. Its `cloudflare.config.ts` declares no routes
  (`workersDev` is off), so deploying it changes no traffic. The setup also makes the fallback
  origin record, turns on custom hostnames, adds the wildcard record the owners' records point at,
  and makes the token the main Worker registers hostnames with (`CLOUDFLARE_HOSTNAMES_TOKEN`).
- **Pages are published by an action.** The `hosted_page` kind (see "Actions") writes `hosted_pages`
  through `publish_hosted_page()` and `take_back_hosted_page()`, which only the worker calls; no
  API role writes the table. A taken-back page stays as a row so its address answers 410.
- **A pause winds an answer subdomain down in three steps.** When a plan stops including
  `hosted_pages`, `fit_connections_to_plan()` pauses the connection. For `SERVED_AFTER_PAUSE_DAYS`
  (30) the pages are served as they were, and nothing new is published. From then,
  `hosted_page()` answers `redirect` with the location's website for every address, and the Pages
  Worker sends a 302 to it, not a permanent one, since the plan may come back (a location with no
  website answers `gone`), for `REDIRECTED_FOR_DAYS`
  (90 more). Then `expire_paused_connections()` removes the connection, 120 days into the pause
  where every other kind is removed at 30. If the plan comes back before then, the connection is
  restored and the pages are served again. The owners are emailed once for a pause, when it begins,
  with both days (`tellPausedAnswerSubdomains`, from `answer_subdomains_paused_untold()`, worker
  only, every 15 minutes; `pause_told_at` marks it, a test organization's is marked
  without an email, and a pause nobody could be told of is tried again). One paused before it ever
  went live has no pages: nobody is told of pages, and it is let go thirty days after it was made,
  as any that never started working.
  Taking back a hosted page is still carried out while the connection is paused, and nothing else
  is (`carryOutAction`), so an owner can still remove a page. The card and the Connections page say
  the two days.
- **A fetch by a known fetcher is counted, and the count proves nothing.** After it answers a
  live page (not the list, `robots.txt`, the sitemap, a page that is gone or an address with none),
  the Pages Worker looks at the user agent for one of `PAGE_FETCHERS`
  (`packages/shared/src/hosted-pages.ts`): ten fetchers, eight of assistants (GPTBot,
  OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-SearchBot, Claude-User, PerplexityBot,
  Perplexity-User) and two of search engines (Googlebot, Bingbot), each known by a word in its user
  agent (`fetcherOf`). It then calls `record_page_fetch(host, path, fetcher)` through
  `ctx.waitUntil`, after the answer is made, so the visitor waits for nothing; a count that fails
  is only logged. The function is granted to `anon` like `hosted_page()` and trusts nothing it is
  told: the day is its own (UTC), the page must be live on a live answer subdomain, the fetcher
  must be one the table's check names (the same list as `PAGE_FETCHERS`, which a business's own
  site's fetches use too; add one in all six places `docs/agents/sites-and-pages.md` names), and a
  page's count for a day and a fetcher stops at `MOST_FETCHES_A_DAY` (1,000). It tells the caller
  nothing either way. `hosted_page_fetches` keeps only a count for a page, a day and a fetcher.
  `GET /api/locations/:id` reads it through `location_page_fetches()` (as the caller) for the last
  `FETCHES_SHOWN_DAYS` (30) days, added up per page task and fetcher with the last day
  (`listLocationPageFetches`), and each page task carries it as `fetches`, most first. The task
  shows a line naming the assistants' fetchers and the search engines apart (`fetchesLine`), and
  says that anyone can claim to be one. Nothing is scored, alerted or billed from it.
- **How it bills.** Every request to every answer subdomain runs the Pages Worker, which Cloudflare
  bills as Worker requests on the account's plan, and Cloudflare for SaaS bills custom hostnames
  past those its plan includes. What a hosted page costs in practice is not recorded here.

## Fetches of a business's own site

An assistant's fetcher reads a page without running its scripts, so the line (see "Visits from
assistants") never sees it. Where a location's website is served through Cloudflare, the
organization's owner or an admin connects a Cloudflare account, and the worker reads from the zone
how often each known fetcher fetched each page (issue #156; the term is in `GLOSSARY.md`, the
decision in `docs/adr/0028-a-sites-fetches-are-read-from-its-cloudflare-zone.md`, amended by
`docs/adr/0030-a-cloudflare-token-lists-its-zones-and-the-first-read-is-what-the-zone-keeps.md`).

```
daily sync, or the first one queued at connecting
        |
syncZones (apps/api/src/connections/index.ts)
        |  listZones: GET /zones with the token        (refused, or no zone: broken as refused)
        v
match_cloudflare_zones(connection, zones)   (worker only: one zone, one location)
        |  for each match:
        |    zoneLimits: how far back the zone keeps its figures (notOlderThan)
        |    daysToRead: the days due
        |    readFetches: one GraphQL query a day, httpRequestsAdaptiveGroups
        v
record_site_fetches(location, from, to, counts, connection)   (worker only)
        |
site_fetches: a count for a location, a day (UTC), a fetcher and a page
        |
record_connection_sync(), once every read has worked
```

- **The token only reads.** It needs Zone › Zone › Read, to list the zones it reaches, and Zone ›
  Analytics › Read, for their request counts; the Connections page asks for exactly those two.
  `apps/api/src/connections/cloudflare.ts` sends it only to `api.cloudflare.com`, with redirects
  refused and a 15-second timeout. A 401 or 403, a token that reaches no zone, or a GraphQL error
  saying it may not read the analytics (Cloudflare answers that with a 200) throws `TokenRefused`,
  which breaks the connection as `refused` at once. Any other failure counts as a failed sync, so
  reads that keep failing break it as `failing` on the third day (see "Connections"). The
  connection is recorded as synced only once every match's read has worked.
- **One zone, one location, matched by the worker.** `match_cloudflare_zones()` keeps the zones as
  the connection's `choices`, takes away a match whose zone is gone or no longer holds its
  location's website host (`zone_holds()`; `zoneHolds` in the shared package works out the same),
  and matches each zone, the longest first, to the organization's location whose website host it
  holds, the one made first where several do, unless that location already has a zone or another of
  the organization's connections has that zone matched. So a zone of a location's own subdomain goes
  to it, and the shorter zone to the next. It answers nothing for a connection that is not a working
  or failing Cloudflare one. An owner cannot match one by hand.
- **Only the website's host is read, by fetcher, page and day.** `readFetches` asks
  `httpRequestsAdaptiveGroups` for one UTC day per query (Cloudflare's Free plan answers for no more
  than a day at once), filtered to the website's host with and without `www.` (`fetchedHosts`) and
  to user agents containing a fetcher's name as its maker spells it (`SPELLED`, one for each of
  `PAGE_FETCHERS`). Which fetcher a request was is still decided by `fetcherOf` from the whole user
  agent, as for a hosted page. Another host in the zone, an answer subdomain among them, is left
  out. A path is cut at `?` and at 200 characters. Cloudflare samples a busy zone and scales up, so
  each count is its estimate, rounded.
- **Which days.** `daysToRead` (`packages/shared/src/fetches.ts`): the first read takes the last
  `FETCHES_SHOWN_DAYS` (30) finished days, but never a day the zone no longer keeps (its
  `notOlderThan`, about a week on Cloudflare's Free and Pro plans); after that, the last finished day
  and the day before it again, since a day's figures go on arriving for a while, plus any days a
  missed read left, never more than thirty back. `connection_locations.read_through` is the last
  day read, and a match made again starts with none.
- **`record_site_fetches()` keeps them, and trusts nothing it is told.** Only the worker calls it.
  It replaces whatever was kept for the days it is given (at most a month of them), keeps only a
  known fetcher (the table's check names the same ten as `PAGE_FETCHERS`), a path from its first
  slash and a day in the run, and keeps at most fifty pages for a location a day, the most fetched
  (`MOST_FETCHED_PAGES_A_DAY`; `boundedFetches` works out the same), with the rest counted together
  under an empty path. For a zone's read it writes nothing unless the zone is still matched to the
  location through a working or failing connection, and then moves `read_through` on. Nothing about
  a request is kept: no time of day, address, query or user agent. The counts stay when the
  connection is removed, and go with the location.
- **Read added up.** `GET /api/locations/:locationId/fetches` (`apps/api/src/routes/fetches.ts`)
  reads through `location_site_fetches(location, since, sample)`, which runs as the caller, so
  row-level security decides what it adds up: by day and fetcher, the five pages each fetcher
  fetched most, each fetcher's fetches of the pages past the fiftieth of their day, and
  `read_through`. `fetchSource` works out where they come from: `counted` (with the zone, and
  whether its connection is broken), `elsewhere` (the zone holding the website is another
  location's; that location is named and no count is sent, so none is shown twice, and where its
  website differs the zone counts this one nowhere), or why there are none: `not_on_plan`,
  `no_website`, `not_connected`, `broken`, `not_in_zone`, or `waiting` (never read yet, or a zone
  that holds the website, which the next read will match).
- **The section is `apps/web/src/components/SiteFetches.tsx`**, "Fetches of your website", on the
  location page's Website tab, a card under the visits beside "How customers say they found you".
  It shows the zone, then the assistants' fetchers
  and the search engines' crawlers apart, each fetcher with its total, its days and its pages fetched
  most, every count said as "about" (`apps/web/src/lib/fetches.ts`, `FETCH_WORDS`). Under them it
  always says only the website's own address is counted, that each figure is an estimate, that
  anyone can claim a fetcher's name and that a day is a day in UTC. On a plan that never counted
  fetches it shows nothing; on one that stopped, what was counted (`fetchesInView`). The
  Overview's "From your website" card gives the assistants' total under the same rule (see
  "Visits from assistants"). The Connections page has the
  token form (`CLOUDFLARE_WORDS`) and, for each Cloudflare connection, its zones and the location
  each is counted for.
- **`fetches` is an allowance that is included or not.** It is in `allowance_kinds` and
  `ALLOWANCE_KINDS` ("Fetches by assistants counted"), `FETCHES_ALLOWANCE` is its key, and a
  `cloudflare` connection needs it. The migration put it on no plan: which plans include it is the
  operator's to set. A test organization has every kind.
- **Sample counts are made up, never read.** A scan on sample data (a deployment in mock mode, or a
  test organization) whose allowances include `fetches` writes `sampleFetches` for the last thirty
  days through `record_site_fetches()` with `sample_data` true; a failure is logged and the scan
  stands. A Cloudflare connection is never offered there, and the route reads only sample rows on
  sample data and only real ones otherwise.
- **Nothing rests on the count.** Anyone can claim a fetcher's name, so no score, alert, task,
  report or bill is worked out from it. The export carries the counts (`site-fetches.csv`), and the
  privacy policy says what is read and kept.

## Sessions from assistants, read from Google Analytics

Where a business already has Google Analytics on its site, visits from assistants can be read with
one sign-in and nothing pasted (issue #144; the decision is in
`docs/adr/0029-analytics-counts-are-kept-apart-from-the-lines.md`). They are kept apart from what the
line reported and never added to it.

```
Connections page: POST /api/organizations/:id/connections/google-analytics/start
        |  answers Google's sign-in address, with a state sealed to this caller and organization
        v
Google's screen (read-only Analytics, offline, consent shown each time)
        |
        v
/google/return, a page of the web app: takes the code off the address, believed only in the tab
        |  that started it
        v
POST /api/organizations/:id/connections/google-analytics  { code, state }   (as the caller)
        |  state checked, code swapped, refresh token sealed, create_connection(), first sync queued
        v
daily sync, or the first one queued
        |
syncProperties (apps/api/src/connections/index.ts)
        |  accessTokenFor: a token for this sync         (invalid_grant: broken as refused)
        |  listProperties: accountSummaries, then each property's dataStreams
        v
match_analytics_properties(connection, properties)   (worker only: one property, one location)
        |  for each match:
        |    analyticsDaysToRead: the days due
        |    readSessions: runReport, by date, sessionSource and landingPage
        v
record_analytics_visits(location, from, to, counts, connection)   (worker only)
        |
analytics_visits: a count for a location, a day, an assistant and a page
        |
record_connection_sync(), once every read has worked
```

- **The return is to the app.** A redirect from Google carries no sign-in of ours, so
  `GOOGLE_RETURN_PATH` (`/google/return`) is a page of the web app, and the code is posted by the
  person it was given to, with their own sign-in. `takeGoogleHandedBack` takes the code off the
  address before anything is drawn. The route calls no `createAdminClient`: the connection goes through
  `create_connection()` as the caller, and the `google_analytics` kind reaches it only from here
  (`ConnectionInputSchema` leaves it out).
- **The `state` needs no row.** `googleState` seals its expiry, ten minutes out, with the key sign-ins
  are sealed with, to `google-state:<user>:<organization>`, so it opens only for that caller and
  organization and a changed one does not open at all. `googleStateIsGood` is checked before Google is
  asked anything.
- **The project is two Worker secrets.** `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are this
  deployment's project at Google. Without both, or on sample data, `googleAppOf` gives nothing: the kind
  is not offered, and a sync answers `unreadable`.
- **Nothing goes on through a redirect.** Every call to Google asks for `redirect: "manual"` with a
  15-second timeout, and a redirect comes back as an answer that is not `ok`. The Workers runtime throws
  on `redirect: "error"`, which Node takes, so a test's made-up `fetch` holds the option to "manual".
- **What a sign-in has to be.** A swap whose `scope` leaves out read-only Analytics answers 422
  `analytics_not_allowed`, since Google lets someone untick a scope, and one with no refresh token 422
  `no_lasting_sign_in`. Neither stores anything. The access token is asked for on each sync and thrown
  away. `apps/api/src/connections/google.ts` knows nothing of Analytics, so the Google profile
  connection (#142) can use it with its own scope.
- **Refused, or failed.** `invalid_grant`, a 401 and a 403 naming `ACCESS_TOKEN_SCOPE_INSUFFICIENT` throw
  `GoogleRefused`, which breaks the connection as `refused` at once. Any other failure, a 403 for this
  product's own project among them, counts as a failed sync, so reads that keep failing break it as
  `failing` on the third day. The connection is recorded as synced only once every match's read has
  worked. A deployment with no project at Google answers `unreadable` and changes nothing.
- **One property, one location, matched by the worker.** `match_analytics_properties()` keeps the
  properties as the connection's `choices`, without their hosts, takes away a match whose property is
  gone or no longer measures its location's website host (`site_host()`), and matches each property to
  the organization's location whose host a web stream measures, the one made first where several do,
  unless that location or another with its website already has a property, or another of the
  organization's connections has that property. An owner cannot match one by hand. One sync looks at
  the streams of at most a hundred properties, since each is a request of its own.
- **Only sessions from assistants are asked for.** `readSessions` filters the report to sources that
  are a host or tag of `ASSISTANT_REFERRERS` (`ANALYTICS_REPORT_SOURCES`) or a subdomain of one, and
  `assistantOfSource` still decides each row. A page is cut at `?` and at
  200 characters, and a session Google names no page for is counted under an empty path. The report is
  not split by host, so a property that measures two websites counts them together, and a day is a
  day in the property's own time zone: the page says both.
- **Which days.** `analyticsDaysToRead`: the first read takes the last 30 finished days; each later
  one the days since the last read, and always the last three finished days again, replacing them,
  since Google revises recent figures. `connection_locations.read_through` is the last day read, and a
  match made again starts with none.
- **`record_analytics_visits()` keeps them, and trusts nothing it is told.** Only the worker calls it.
  It replaces whatever was kept for the days it is given (at most a month of them), keeps only a known
  assistant, a page from its first slash or none, and a day in the run, and keeps at most fifty pages
  for a location a day, the most visited (`MOST_PAGES_A_DAY`, the line's bound), with the rest under an
  empty path. For a property's read it writes nothing unless the property is still matched to the
  location through a working or failing connection. It never touches `visits`. The counts stay when the
  connection is removed, and go with the location.
- **Read added up, shown apart.** `GET /api/locations/:locationId/analytics-visits`
  (`apps/api/src/routes/visits.ts`) reads through `location_analytics_visits(location, since, sample)`,
  which runs as the caller, in the shape of `location_visits()`. `analyticsSource` works out where they
  come from: `counted`, `elsewhere` (another location with this website holds the property; it is named
  and no count is sent), or why there are none: `sample`, `not_on_plan`, `no_website`, `not_connected`,
  `broken`, `not_matched`, `waiting`. `VisitSources` (`apps/web/src/components/AnalyticsCounts.tsx`) gives
  each source a column, side by side, with its own total, tables and statement of what it leaves out,
  with one sentence on why they differ where both have counts (`sourcesDiffer`), and adds nothing up. A
  location with only the line has its column alone.
- **Removal takes the access back.** `removeConnection` posts the refresh token to Google's revoke
  endpoint, then deletes it here. One already gone counts as taken back; one Google could not be asked
  about is still deleted here, and the outcome says so. Google's notes on revoking suggest it can take
  back the same person's other sign-ins to this project, so a broken connection's note says to remove
  it before signing in again. A plan that stops including `visits` pauses the
  connection like any other kind (`connection_kind_allowances`).
- **Sample counts are made up, never read.** A scan on sample data whose allowances include `visits`
  writes `sampleAnalyticsVisits` for the last thirty days with `sample_data` true. The kind is never
  offered there, `googleAppOf` gives the worker no project on sample data, and a test organization's
  connection is never read.
- **Nothing rests on the count.** No score, alert, task, report or bill is worked out from it. The
  export carries the counts (`analytics-visits.csv`), and the privacy policy says what is read and kept.

## Actions

An action is one thing the product does outside itself for a location, once a member says yes
(`actions`; the terms are in `GLOSSARY.md`, the decision in
`docs/adr/0014-only-the-worker-carries-out-an-action.md`). It is `proposed`, then `approved` and
`done` or `failed`; a proposed one can instead be `declined` or `lapsed`. There are five kinds.
`sample` sets the opening line of one of the sample account's listings, rows in `sample_listings`
that stand in for an outside service, so nothing leaves the product. `wordpress_details` adds the
business's details to the home page of a connected WordPress site, or changes them there (below). It
takes from the `wordpress` allowance, which is included with no number, so it counts nothing.
`wordpress_page` publishes a page task's copy as a new page on that site, on the same terms (below).
`hosted_page` serves the same copy on the location's answer subdomain, from `hosted_pages`, on the
`hosted_pages` allowance (below, and "Hosted pages"). `review_request` simulates asking one
customer for a review on the counted `review_requests` allowance (below).
A decision about what the product may change on a business's site is in
`docs/adr/0018-on-a-business-site-the-product-changes-only-what-it-made.md`.

- **Only the worker proposes.** After a sync that read a connection (`syncConnection` answers
  `synced`), the queue consumer calls `proposeAfterSync`. For each location matched to a working
  `sample` connection it composes an opening line by rule from the location's name and city
  (`sampleOpeningLine`) and, when the listing does not already say that, calls `propose_action()`,
  which only the worker may call. The proposal keeps what the listing said (`seen`), the text, and
  that a rule wrote it. Matching a location queues a sync (see "Connections"), so a proposal
  appears without waiting for the daily run. No request proposes. For a working `wordpress`
  connection it calls `proposeDetails` for each matched location. The site's front page must be a
  page (`show_on_front` is `page`, and `page_on_front` comes from the REST index; `readFrontPage`),
  and the account must be allowed to add scripts (`unfiltered_html`; `mayAddScripts`), since the
  block carries JSON-LD. The block is `buildBusinessBlock(location).html`. Nothing is proposed when
  the product's marked block on the page (`detailsOnPage`) already equals it. Otherwise "Add your
  business details to your home page" is proposed only while the `site:structured_data`
  recommendation is open, and is that task's action; "Update the business details on your home
  page" is proposed when the product's own block is there and differs. The subject is
  `details:<page id>` and `seen.text` is the product's block as it stands on the page, or null.
  A site that cannot be read while proposing is logged and skipped.
- **A page is proposed once its copy is written.** After `proposeDetails`, `proposePages` goes
  through the location's open page tasks (`page:` recommendations; `pagesToOffer`, which the hosted kind shares) whose prompt is active and that have no `prompt_pages` row,
  whose draft is of kind `page` with text, and where no page is at the address the copy's title
  makes (`pageSlug(pageParts(text).title)`, read with `readPageAt`). A page that is pending, a
  draft, private or scheduled counts as there; one in the trash does not. The subject is
  `page:<task id>`, the basis and `proposed_text` are the copy, the summary is "Publish the page
  “<title>” on your site", `seen` is null and the task is the action's. The queue consumer, after
  it writes a page draft for a location with a WordPress connection (`connectionToPublishWith`),
  queues that connection's sync, so the proposal comes without waiting for the daily run.
  For a working `hosted_pages` connection, which has no sign-in, `proposeHostedPages` offers
  `hosted_page` for the same page tasks (open, prompt active, copy written, no address a
  member gave) while the location's answer subdomain is live and still under its website
  (`underWebsite`), and where no
  page is served at the address the title makes (`getHostedPage`). The subject is `page:<task id>`
  and the summary is "Publish the page “<title>” at <hostname>". `connectionToPublishWith` also
  returns a location's `hosted_pages` connection, so a written page draft queues a check that
  proposes at once.
- **Only simulations can propose new review requests.** Live contacts still go through
  the expiry check with no wording, so they cannot create proposals. Every 15 minutes the schedule calls
  `proposeReviewRequests` (`apps/api/src/actions/review-requests.ts`; issue #292, part of #146),
  which reads `review_contacts_to_ask()` a page at a time (`listContactsToAsk`). This worker-only
  function adds the contact's original `sample_data` flag to `contacts_to_ask()` so changing modes
  cannot turn a real receipt into a sample. The older function still lists ready contacts with no
  action yet, where the plan includes the allowance, the location's review requests are on and
  working, and the organization is not being closed. For each it works out the wording the owner
  approved (`currentWording`, from `approvedWording` in `packages/shared/src/review-requests.ts`,
  with `REVIEW_FORM_SHOWN` and `OPT_OUT_SHOWN` where each customer's own links go, and the review
  form they lead to) and the keyed fingerprint of the
  address, and calls `propose_review_request()`, which only the worker may call. That deletes the
  contact and proposes nothing once the week after the job is over (10:00 seven days after it, on
  the location's clock), where the address bounced hard or complained about a review request from
  any organization (`stopped_addresses`, outcome `stopped`), where it opted out of the organization
  (`opted_out_addresses`), and where the organization asked it within twelve months from any
  location (`asked_addresses`).
  Where the month's allowance is spoken for, by what `allowance_use` took this month and the
  requests approved or waiting that have not taken yet, it counts the contact in `receipt_drops` as
  `allowance_used` and deletes it; it reads the month and takes nothing, which stays
  `claim_action()`'s. Where the location has no review form left on the site chosen, the contact
  waits (`no_wording`). Otherwise `propose_action()` makes the request, with the subject
  `contact:<id>`, the wording as its text and "Ask j•••@gmail.com for a review on <site>" as its
  summary, and it gets `contact_id`, `not_before` (10:00 the morning after the job) and its
  `lapses_at`. Standing permission applies as to any kind.
  Members answer these receipt simulations individually.
- **A simulated review request is due at 10:00 the morning after the job.** A trigger on `actions`
  (`set_action_due_at`) keeps `due_at` while an action with a `not_before` is approved: that time,
  or, approved after it, the next time the location's clock shows 10:00 (`next_same_time()`).
  `claim_action()` refuses it before then. `retry_action()` keeps its `not_before` and its week and
  refuses one whose week is over, and `return_to_waiting()` keeps its week too.
- **Real delivery is disabled.** The handler (`reviewRequest`, `apps/api/src/actions/index.ts`)
  needs no sign-in. It reads the contact in full (`getContactToSend`, worker only) and fingerprints
  the address. What is there is whether this request already asked it (`asking_record()`, worker
  only): if so it is done, and nothing more is sent. It is out of date where the contact is gone,
  the organization asked the address meanwhile, it opted out or it was stopped (`asking_record()`
  reports a stopped address as opted out), or the wording is no longer what the owner approved.
  A stop or another request found only as it is handed over ends it out of date too, and never as failed.
  No deployment supplies an outbound adapter. A real contact reaching execution fails permanently
  without recording a send, including after a mode change or queue replay. Generated contacts
  can complete with a sample found answer. An in-memory test outbox exercises historical link
  formats. Fingerprints use a stable key derived from `CONNECTIONS_KEY`. Link signing can rotate
  independently through `REVIEW_LINK_KEYS`, retaining retired keys for at least 32 days.
- **The route waits for a durable stop before acknowledging it.**
  Neither route requires sign-in or discloses address records. The link to opt out opens the
  page `/opt-out/:token` (`apps/web/src/pages/OptOut.tsx`), which is not indexed and records
  nothing until explicit confirmation, since a mail scanner may open it. For a verification link
  it also links to the privacy center (see "Tenancy"). A business stop, or a
  mail client's one click, posts to `POST /api/opt-out/:token`, which checks the token's signature
  and saves the stop before answering `{ opted_out: true }`. A token this
  deployment did not sign is 404. `GET` on the same path, a mail client opening the header's link
  in a browser, is sent on to the page with a 303 and records nothing. Resend reports on what it
  sent at `POST /api/resend/webhook` (`readDeliveryReport`, `apps/api/src/email/delivery-reports.ts`),
  which checks the Standard Webhooks signature against `RESEND_WEBHOOK_SECRET`, with a timestamp
  within five minutes, before it parses anything. Only an email tagged `kind=review_request`
  counts: `email.bounced` with a `Permanent` bounce stops its recipients as `bounce`, and
  `email.complained` as `complaint`. A soft bounce is ignored and never retried. Signed events
  with a delivery tag and provider ID can also reconcile a simulated invitation.
  Only for a stop does the route turn each recipient address into its
  keyed fingerprint and keeps and logs no address. Both routes use the anonymous Store
  and the write-only `record_review_stop()`. It checks `REVIEW_STOP_KEY` against the separately
  provisioned digest in `review_stop_config`. Only the database owner provisions this single
  row. No API role can access the table directly. Each write checks the current digest, so
  changing it needs no role setting or connection refresh. Missing or mismatched configuration
  returns 503. The RPC and the older queue consumer both use
  `opt_out_address()`, which writes `opted_out_addresses` for an organization that is still there,
  and `stop_address()`, which writes `stopped_addresses`, keeping the first reason; both answer the
  worker alone when called directly. Legacy opt-outs apply to the whole organization.
  Verification links instead identify a receipt, so the RPC can cancel just one request or
  save a stop against the verified business. A hard bounce or complaint prevents requests
  across all organizations, since the sending address is the product's
  (`docs/adr/0031-a-customer-contact-is-read-only-by-the-worker.md`).
- **A customer is asked "How did you find us?" on the way to the review form, and only the worker
  counts the answer.** A request's link to the form is the product's, `/r/<token>` (issue #148,
  `docs/adr/0033-a-found-answer-is-counted-on-the-way-to-the-review-form.md`). The token is
  `<version>.<payload>.<signature>`. The signed version distinguishes legacy links (`f1`) from
  simulated invitations (`f2`). The payload is the request's action, the review form and the
  business's name as the email gave them, never the address, and the signature an HMAC under a key
  `askingKeys` derives for this use alone (`foundToken`, `readFoundToken`). A new format takes a new
  version and every earlier one is still read, since an email holding a link may be opened for
  years. The routes (`foundRoutes`, `apps/api/src/found.ts`) are mounted beside the API, need no
  sign-in and use no store. `GET /r/:token` checks the signature, queues `{ found_opened: true }`
  only for legacy links and makes the page from the link alone (`questionPage` in
  `apps/api/src/review-page.ts`). It serves plain HTML, "How did you find
  <business>?", one form whose buttons each post an answer (`tapValue`), the assistants named under
  the first, and "Skip to the review" styled as the answers are. No script, cookie or image,
  nothing of Nearcited's, `no-store`, `noindex`, `no-referrer`, and a `Content-Security-Policy` that
  allows inline style and a form post alone. `POST /r/:token` reads the tap (`readTap`: anything
  that is not one of the page's own values is `skipped`), queues
  `{ found: { action_id, answer, assistant } }` with `sample_data: true` inside `found` for
  simulated invitations, and answers 303 to the form the link carries. A
  failed queue is logged and never keeps a customer from the form. A token this deployment did not
  sign, a cut-short one, or any token without `CONNECTIONS_KEY`, gets the same "This link is not
  working" page with 404, and queues nothing. The worker (`recordFound`) counts an opening through
  `record_found_opened()` and an answer through `record_found_answer()`, both worker only. The
  latter counts a go-on only for non-sample taps this month (UTC) in `found_question_counts`, then, the
  first time for the action only (`found_answered`), the answer for the action's location in the
  location's month in `found_answers`; it reports `counted`, `already` or `gone` (no such review
  request), and the customer reached the form either way. A generated legacy request gets
  `sampleFoundAnswer`, the same for the same request, counted as `sample_data` and not as a
  go-on. `GET /api/locations/:locationId/found-answers` reads the location's last six months
  (`FOUND_MONTHS_SHOWN`) through `location_found_answers()`, as the caller, real or made-up as the
  deployment and the organization are, and the location page's Website tab shows them as "How
  customers say they found you" (`apps/web/src/components/FoundAnswers.tsx`) where the review
  requests are on, something was counted or a mention comparison is available.
  The answers are never added to the visits, and nothing
  is worked out from them: anyone holding a link can tap anything. Only requests the product sends
  carry the question; the request an owner sends and the code they print keep the form's own link.
- **One open action for a thing, and a no is remembered.** `subject` (what it is about) and `basis`
  (what the proposal rests on; here, the proposed text) are the worker's bookkeeping, and no route
  sends them. A partial unique index allows one `proposed` or `approved` action for a location, kind
  and subject. `propose_action()` makes none, and returns no row, while one is open, or while a
  declined one rests on the same `basis`. A lapsed one does not stop a new proposal.
- **Each kind is held to terms.** `action_kind_terms` has a row for a kind: the allowance it takes
  from (null for none) and how many days what it replaced may be kept (null for no limit). A kind
  with no row is held to nothing. No API role reads or writes it. The `sample` kind takes from no
  allowance and is given 30 days, though nothing limits how long a made-up listing may be held, so
  that dropping can be seen where the data is generated. `wordpress_details` and `wordpress_page` name the
  `wordpress` allowance, which counts nothing, and have no limit on keeping what they replaced;
  `hosted_page` names `hosted_pages`, which is the same, with no limit either. `review_request`
  names `review_requests`, which is counted, and replaces nothing. `can_take_back` is false for
  `review_request` alone: an email that was sent stays sent (`KINDS_NOT_TAKEN_BACK` in the shared
  package says the same, for the page).
- **A request records the answer.** For verified sample invitations,
  `approve_review_requests()` records a member’s approval for all eligible requests at one
  location without queuing delivery. For individual actions, `approve_action()`, `decline_action()` and `retry_action()` are
  security-definer functions that return a row only to a member of the location's organization
  (`can_access_location`), so their routes answer 404 to anyone else, the operator included. An
  action that is no longer waiting, or whose kind has no room left this month, raises `NC013`, a
  `limit`, so 409 `limit_reached` with the reason. A member may change the text while approving: `approved_text` then keeps it beside
  `proposed_text`, and stays null when the text sent is what was proposed. Only a kind in
  `EDITABLE_ACTION_KINDS` (`sample`, `wordpress_page` and `hosted_page`, whose copy is written onto the page as text) can be changed: the approve route answers 422 `not_editable` to
  a `text` for any other, and `carryOutAction` fails one that has `approved_text` anyway. Who answered is kept as
  the address they had then. Approving and asking again queue `{ action_id, step: "carry_out" }`; if
  the send fails, the request still succeeds and logs it.
- **Standing permission approves a proposal as it is made.** An owner or admin may give it for a
  kind of action, for the whole organization, once three of that kind were approved as proposed,
  carried out and not taken back (`standing_permission_count()`; `STANDING_PERMISSION_AFTER`,
  `packages/shared/src/standing-permission.ts`). The decision is
  `docs/adr/0025-standing-permission-is-checked-where-an-action-is-approved-and-carried-out.md`.
  `give_standing_permission()` and `end_standing_permission()` answer an owner or admin and no one
  else, the operator included; the routes are `POST /api/organizations/:organizationId/standing-permissions`
  (`requireNoticeFor`, since a yes in advance needs the same notice, 201) and the `DELETE` on a kind.
  Each giving is a row of `standing_permissions`; one stands at a time for a kind. The plan must
  include the `standing_permission` allowance, which is included or not and counts nothing.
  `propose_action()` approves a new proposal of the kind at once, with no approver and
  `approved_under`, `approved_under_by_email` and `approved_under_at` naming the permission, and
  `proposeAfterSync` queues a carry-out for each action that comes back approved (`ActionDeps.queue`).
  A proposal made `always_asks` is never approved this way. `claim_action()` checks again: where the
  permission that approved the action has ended, the plan no longer includes it or the action
  always asks, `return_to_waiting()` puts it back to `proposed` with a fresh fourteen days and
  `claim_action()` answers zero, which `carryOutAction` returns as `waiting`. It ends when it is
  switched off, when a member asks to take back an action done under it (`take_back_action()`,
  recording the member and the action) and when a trigger on `organizations`
  (`end_permissions_off_plan`) sees the allowance go; `end_permission()` puts back to waiting what
  the permission approved and nobody is carrying out. A failure does not end it. What was waiting
  when it was given goes on waiting. The daily notice names each action done under it, with who gave
  the permission and when, and says once when one was given or ended; those lines never hold the
  organization.
- **Asking again is a new action.** `retry_action()` takes a `failed` action and makes another,
  already `approved` by whoever asked, with `retry_of` pointing at the one that failed, so the
  record keeps who approved each try. It refuses an action that did not fail, and one that has
  another waiting or on its way (`NC013`). The new action is for the same task and keeps the first
  one's `seen_until`.
- **Taking back is a new action.** `take_back_action()` (`POST /api/actions/:actionId/take-back`,
  with `requireNotice`, 201) takes an action that is `done` and makes another, already approved by
  whoever asked, with `takes_back` pointing at it. Its `seen.text` is what the first put there and
  its `proposed_text` is what the first replaced, null meaning that the block is removed. It answers
  any member of the location's organization and no one else, the operator included. It raises
  `NC013` (409) for an action that is not done, one of a kind that cannot be taken back, one whose
  `seen` was dropped, one with another open
  for the same subject, and one a later `done` action on the same subject has changed.
  `finish_action()` records the take-back and clears `acted_at` and `acted_by_action` on the task
  the first had marked. `propose_action()` does not propose again for a subject whose `done` action
  with the same basis was taken back, as it does not after a decline.
- **It is carried out once, and only by the worker.** `carryOutAction` first calls
  `claim_action()`, which counts the try and, where the kind takes from an allowance, takes one
  from the month's (below). It answers zero, and the worker goes no further, unless the action is
  approved, due (below) and no worker has had it in the last ten minutes. One approved and not yet
  due returns `not_yet` before it is claimed. The worker then finds
  the connection, the location's match and the opened sign-in; if the connection is not working,
  the match is gone or the sign-in will not open, the action fails with that reason. Then it reads
  what is there. If that is already the text to put there (what was approved, which is the proposal
  unless a member changed it), the action is `done` and nothing is written: that is what makes a
  message delivered twice harmless. If it is not what the member was shown, nothing is written and
  the action lapses with `lapse_reason` `out_of_date`, since a yes to one change is not a yes to
  another, and so does one whose `seen` was dropped (below), before anything is read; the queue
  consumer then queues a sync of the connection, which proposes a fresh action
  against what is there now. Otherwise it writes the text and records `done`.
  `finish_action()` records each end, and only the worker may call it. For `wordpress_details` the
  handler reads the current front page and compares only the product's marked block
  (`<!-- nearcited:details -->` to `<!-- /nearcited:details -->`, wrapped in `<!-- wp:html -->` on a
  block-editor page and bare on a classic one) with `seen`. It then saves the page with
  `withDetails(raw, text)` (`packages/shared/src/wordpress.ts`), which replaces or removes only the
  marked block and keeps everything else, through `writePageContent`, which posts the page's
  content. A take-back may carry a null text, which removes the block.
  For `wordpress_page`, `createPage` posts a new published page with the title, the slug and
  `pageBlocks(text, pageClosing(location))` (`packages/shared/src/pages.ts`): each heading and
  paragraph a block with every character escaped as text, the closing line with the location's
  details last, and the title not repeated in the content. Before it writes, `current` finds the
  page at the slug and counts it as the product's only while its words (`pageWords`, which strips
  comments, tags and entities) start with the copy's; another page there is out of date. After it
  is done the worker calls `keepPublishedPage` (`keep_published_page()`, worker only), which keeps
  the page's link in `prompt_pages` for the task with the action's id in `action_id`; a second
  delivery finds the page and keeps its address too. Taking it back trashes the page (`trashPage`,
  a DELETE without `force`, so its owner can restore it from WordPress's trash), and
  `finish_action()` deletes the `prompt_pages` row the taken-back action kept.
  For `hosted_page`, which needs no sign-in (`carryOutAction` does not ask for one), `current` is
  the live page at the slug, and counts as the product's only while its copy is the action's.
  Apply publishes through the store (`publish_hosted_page()`, worker only: an approved action of the
  kind, on its connection's live, unreleased answer subdomain for the action's location, which
  inserts the `hosted_pages` row and answers `https://<hostname>/<slug>`; a second live page at that
  address is a unique violation). The address is kept for the task as a published page's is, so the
  scans count the answers that cite it. A take-back, through the existing `take_back_action()`,
  calls `take_back_hosted_page()`, which marks the page taken back; its address then answers 410.
  Either way the worker tells IndexNow (`tellIndexNow`, `apps/api/src/connections/hosted.ts`): a POST
  to `https://api.indexnow.org/indexnow` with the host, the key, the key file's address and the
  page's. It is skipped on sample data, and a notice that fails is only logged.
- **A try that does not work is made again, three times in all.** A try that throws is let go with
  `finish_action()` saying `again`, keeping why, and the queue consumer asks for the message to be
  delivered again in ten minutes. The third try that throws fails the action with the reason, and
  so does any try the account refuses (`SignInRefused`), since it would be refused again. Nothing
  retries a failed action by itself; a member asks again.
- **A lost message is asked for again.** Every 15 minutes the schedule calls `requeueStalledActions`:
  each action approved more than 15 minutes ago that no worker has (`carrying_since` is null), or
  that a worker took more than 15 minutes ago, goes on the queue again, at most 100 a run, unless
  its `due_at` has not come yet. That
  covers a message that was lost, an action the worker let go of to be tried again, and one whose
  worker died: a worker's hold lasts ten minutes, so the next can take it.
- **The owners are told within 48 hours.** The daily run calls `sendActionNotices`: for each
  organization with something to tell, one email to its owners only (`listOwnerEmails`; the wording
  is `apps/api/src/email/action-notice.ts`) saying what was carried out since the last, with who
  approved each (an owner's own approvals included, and whether they changed the text first), and
  what is newly waiting for a yes, which standing permission was given or ended
  (`listPermissionsToTell`, `markPermissionsTold`), and each sender of receipts waiting for an owner
  or admin with a receipt held since it was last named (`listSendersToTell`, `markSendersTold`; see
  "Connections"). Review requests are told as one line for each location instead of one for each
  request ("Riverside: 12 review requests sent, 3 waiting for a yes"), linking to its Actions tab. A permission or a sender named holds nothing up while it is untold: only actions
  do. `told_at` is when an action counted as told of, and
  `waiting_told_at` when a message said it was waiting; only the worker's secret key writes them
  (`markActionsTold`), and only once the email went. Where `RESEND_API_KEY` is not set on live
  data, nobody is an owner with an address, or the send fails (logged, and the other organizations
  are still told), nothing is marked, so the next daily run tries again. A test organization is
  never emailed: its actions are marked told at once, since the record on its page is the notice.
- **A notice more than 36 hours late holds the organization.** `organization_held()`, which only
  the worker may call, is true while one of the organization's actions was done more than 36 hours
  ago and has no `told_at`, and never for a test organization. While it is, `claim_action()`
  answers zero and `carryOutAction` returns `held` before it claims anything, leaving the action
  `approved`. The queue consumer acknowledges the message, and the schedule's next quarter-hour run queues the
  action again (`requeueStalledActions`), so it goes ahead once the owners have been told. That
  leaves twelve of the 48 hours to write to them by hand: the operator's overview has an
  `action_untold` line for each organization held (`listUntoldActions`; see "Tenancy"),
  and the Actions tab says nothing more is being carried out and why. The tab learns it from
  `location_held()`, which answers whoever can read the location, or the operator, and is false
  for anyone else; the list route returns it as `held`.
- **Where email is not set up, no real action is approved.** `POST /api/actions/:actionId/approve`
  and `/retry` answer 503 `actions_unavailable` when the deployment has no `RESEND_API_KEY`
  (`requireNotice`), before anything is recorded, because the owners could not be told. A
  deployment on sample data and a test organization are let through, and declining is not refused.
  A deployment on sample data with no `RESEND_API_KEY` sends nothing and marks its actions told at
  the daily run, as a test organization's are, because nothing an action did there left the
  product. So it is never held for want of email.
- **What the product wrote is kept; what it replaced only as long as it may be.** The text, who
  approved it and when stay for as long as the action does. `seen` is held until `seen_until`,
  which `propose_action()` sets from the kind's days, counted from the proposal. The daily run calls
  `drop_expired_seen()`, which only the worker may call: it sets `seen` to null once that day has
  passed and records `seen_dropped_at`, which the routes send, and it lapses as out of date a
  proposal still waiting then, since nobody can be shown what it would replace. The record says
  "No longer kept" and the day, in place of what was there.
- **A kind that takes from an allowance is counted when it is carried out.**
  `action_kind_terms.allowance` names the allowance (see "Tenancy"). `claim_action()` calls
  `claim_allowance()` for it as it takes the action, once for all its tries, and keeps the month in
  `allowance_month`; a kind included without a number counts nothing and keeps none. When the month
  has no room, `claim_action()` fails the action there, with the reason, and answers zero, and
  `carryOutAction` returns `failed`. `finish_action()` gives back what was taken
  (`release_allowance()`, into the month it came from) when the action ends `failed` or
  `out_of_date`, and not when it ends `done`. Before that, `propose_action()` proposes nothing of
  a kind whose allowance has no room this month or is not in the plan, and `approve_action()` and
  `retry_action()` raise `NC013` ("Your plan has no more of these this month.") while it has none,
  since a yes that could only fail is better not taken. `allowance_has_room()` answers that
  question, for the worker only. The sample kind takes from no allowance.
- **An action that does a task's work marks it.** `propose_action()` takes the task
  (`recommendation_id`) and refuses one that is not the location's. When `finish_action()` records
  `done` it sets the task's `acted_at` and `acted_by_action` (see "Tasks"), and a failed or
  out-of-date action marks nothing. The sample kind does no task's work. A `wordpress_details`
  action marks the `site:structured_data` task it was proposed for, and a take-back of it clears
  the mark.
- **A proposal nobody answers lapses.** `lapses_at` is fourteen days after it was proposed, or for
  a receipt simulation 10:00 seven days after the job. An unanswered verified invitation
  lapses at its reserved time, 10:00 the next morning. The
  daily run calls `lapse_actions()`, which only the worker may call, and `approve_action()` refuses
  one past its day before then. The record says whether it lapsed because nobody answered or
  because it was out of date.
- **A review request lapses when its location's review requests stop.** The `stop_review_requests`
  trigger (see "Connections") lapses at once, with `lapse_reason` `turned_off`, every request of
  the location still proposed, or approved and neither being carried out nor holding one of the
  month's allowance. One that already took from the month is left to the worker: its contact gone,
  it is not sent, and `finish_action()` ends it out of date and gives the month back. The Actions
  tab says "Not sent: review requests stopped for this location on <day>, turned off or no longer
  on the plan."
- **A review request lapses when its location is suspended**, by the operator or by a critical
  incident. A pause lapses nothing. `lapse_suspended_reviews()`
  ends every one still proposed or approved, with `lapse_reason` `suspended`, and gives back what it
  took from the month. One being carried out may be out already, so it is left to `finish_action()`,
  and `claim_action()` ends it before another try. `retry_action()` refuses one while its location is
  suspended, or if a suspension was lifted after it was proposed. The Actions tab says "Not sent:
  Nearcited suspended review requests on <day>. It stays cancelled." (see "Tenancy").
- **Who reads and writes.** `actions` has a `select` policy for whoever can read the location and
  one for the operator, and no write grant for any API role: every change goes through the
  functions above, except `told_at` and `waiting_told_at`, which the Worker's secret key writes.
  `seen_until`, `allowance_month` and `recommendation_id` are the worker's bookkeeping, and no route
  sends them. No API role writes `recommendations.acted_by_action`: only `finish_action()` does.
  `sample_listings` and `action_kind_terms` have row-level security on, no policy and no grant for
  any API role, the operator included; only the Worker's secret key reaches them
  (`getSampleLine`, `setSampleLine`; the terms are read by the functions above, as their owner).

The Actions tab of the location page (`?tab=actions`) is there once the location has an action,
and carries the count of those waiting. What is waiting comes first, with a "Standing permission"
section beside it (below it on a narrow screen), and the record of what happened in one card under
both. Each waiting action carries a tag naming its kind (`kindTag`, `apps/web/src/lib/actions.ts`),
and shows what is there now ("Nothing" where nothing is), the
text it would put there and who wrote it (editable for a kind that allows it, where the button then reads "Approve as changed"; the details
block is shown as code, with no text box),
"Approve" and "Decline" with a reason of up to 200 characters. Verified sample invitations
have their own controls. Members see the cutoff and remaining capacity and can exclude
one request for a specified reason or choose "Approve all eligible requests", even for
the last one. The record runs newest first
(at most 100 actions in all). Receipt simulations show the scheduled time. Verified
invitations stay unsent and cannot be retried individually. The record keeps what an action replaced behind a disclosure ("What it replaced", or
"What was there" for one that was not done), which says "Nothing was there." where nothing was, or "No longer kept" once it was dropped. While
anything in the record may be taken back, a line under it says what taking back does. While an action is approved the
page asks again every couple of seconds. When the organization is held, a notice above the lists says
so. The "Standing permission" section, from the `permissions`, `permission_included` and `may_change_permission` the list route returns, offers the switch for a kind to an owner or admin once three of it count, on a plan that includes it, and shows to everybody who gave a permission standing and when, marked "On"; a kind with neither is not shown. Giving standing permission, switching it off and taking an action back are each asked first in the page's dialog (`docs/agents/ui.md`): the question is its title, the sentence under it its body (`giveAsk`, `END_ASK`, `TAKE_BACK_ASK`), its button is the step's own, and Cancel or Escape backs out with nothing done. The location switcher says how many are waiting at each location,
and the Locations page's "Waiting for your yes" tile adds them up, both through one query,
`waitingActionsQuery` in `apps/web/src/lib/actions.ts`
(`GET /api/organizations/:organizationId/actions/waiting`, asked every 30 seconds). The operator
reading through an account sees the tab and has no buttons. The Overview's "Waiting for your yes"
card (`WaitingCard`, `apps/web/src/components/OverviewSide.tsx`) lists each waiting action by its
summary, or says nothing is waiting, and leads to the tab; like the tab, it is left out where
nothing was ever proposed (`waitingCard`, `apps/web/src/lib/overview.ts`).

## Drafts

A draft is wording written for one of an owner's tasks, so that the owner has less to write: the
note to the author of a page, the description a directory or review site asks a business for, or
the copy for a page on the business's own site that answers one of its prompts (`drafts`; the terms are in `GLOSSARY.md`, the decision in
`docs/adr/0016-the-worker-writes-a-draft.md`). It is `asked`, then `written` or `failed`. The
product sends nothing: the owner copies it and changes it wherever it is going. On sample data the text is generated; on real data Claude writes it, from the
instructions the private tuning holds for its kind.

- **Which tasks have one.** `draftKindFor` (`packages/shared/src/drafts.ts`) names the kind of
  draft for a kind of site: `note` for `editorial`, and `listing` for `directory` and for
  `reviews_unasked`, a review site that does not let a business ask for reviews, whose listing is
  claimed and filled in. There is none for `reviews`, whose work is asking customers and which the
  product writes nothing to (the request to send that task hands over is composed by rule and the
  code to print is drawn, and neither is written; see "Tasks"), or for `unknown`. A page task
  (see "Tasks") has the third kind, `page`, and no site: `draftKindFor` is not asked about it. The three kinds are
  `DRAFT_KINDS` (`packages/shared/src/schemas.ts`), and the check on `drafts.kind` takes all three. A draft of any
  kind is asked for, written, checked, kept and counted the same way, against the one monthly
  number. `buildTasks` puts it on a task as `draft_kind` only while the task is still to do and only
  where a draft of that kind can be written, and puts the task's own `draft` beside it, kept after
  the task is marked done. There is one draft for a task (`recommendation_id` is unique).
- **A task is offered a draft only where one can be written.** `buildTasks` takes an optional
  `writes(kind)` (`packages/shared/src/tasks.ts`); left out, every kind can be written, and where it
  says a kind cannot, that task's `draft_kind` is null, as if it had no draft, and the page shows it
  no button. `GET /api/locations/:id` passes one that is true for every kind on sample data (a
  deployment in mock mode or a test organization) and, on real data, true only for a kind
  `writesRealDrafts` accepts, the test the draft route applies: instructions for the kind in the
  private tuning, and `ANTHROPIC_API_KEY`. So a task is never offered a draft that asking could only
  refuse with 503, and a build with neither offers none on real data. The plan is a separate matter:
  a task keeps its `draft_kind` on a plan with no drafts, and the card offers nothing there because
  the month's `allowed` is null (`draftsStanding`, below).
- **A member asks, and a request records it.** `POST /api/locations/:locationId/tasks/:taskId/draft`
  reads the location's tasks as they stand (`currentDraftSubjects`, `apps/api/src/tasks.ts`: the
  source tasks of `currentTasks`, the same pool the rates use, and the page tasks of `buildPageTasks`, each
  reduced to what its draft is written for, without the counts either side of a mark, and for the
  kind of data the page shows)
  and refuses what it can before anything is recorded: 404 for a task not among them (one that is
  gone, or a page task still to do whose prompt is inactive), then (`draftRequest`) 409 `no_draft` for a task
  that has no wording to write, and 409 `what_we_do_missing` until the location has said
  what the business does (`locations.what_we_do`), because without it a draft would be a name and a
  city and whatever a writer made up. On real data it answers 503 `drafts_unavailable` where the
  build has no instructions for the draft's kind (`Deployment.draft_kinds`, from `liveDraftKinds`)
  or the deployment has no `ANTHROPIC_API_KEY` (`writesRealDrafts`); sample data is not refused
  for either. Before any of those it asks whose organization the location is (`listOrganizations`,
  which goes by membership and not by what the caller can read) and answers 404 to anyone who is
  not a member, the operator included, so a task that would be refused tells them no more than a
  stranger is told. Then `ask_draft()` records the ask. It is a security-definer function that
  returns a row only to a member of the location's organization (`can_access_location`), whoever
  the route let through. It raises `NC014`, a `limit`, so 409
  `limit_reached`, when the plan includes no drafts or the month's are used (`allowance_has_room()`).
  It locks the task, so two asks arrive one after the other, and an ask made while a draft is
  `asked` is that same ask. Asking after one has been written or has failed puts the row back to
  `asked` and keeps the text. It takes nothing from the month. The route then queues
  `{ draft_id, step: "write" }` and answers 202; if the send fails the request still succeeds and
  logs it. A task is not offered a draft where the 503 would be the answer, so only a request made
  by hand, or from a page loaded before a deploy, reaches it.
- **Only the worker writes.** The queue consumer calls `writeDraft` (`apps/api/src/drafts/index.ts`).
  `claim_draft()` takes the draft and counts the try, and answers zero, and the worker goes no further,
  unless the draft is `asked` and no worker has had it in the last ten minutes. The worker then reads
  the draft, the location and the organization, and the location's tasks, from what is on file, and
  works out again what the draft is written from, so nothing a request said decides it. If the task
  is gone, or no longer has wording to write (it was done, or the business's description was taken
  away) in the meantime, the ask is failed with the reason and what it took from the month is given
  back. Sample data is a deployment in mock mode, or a test organization. A deployment in mock mode
  hands the worker no model, whatever keys it holds; any other is handed `createLiveDraftWriter`'s,
  which is nothing without `ANTHROPIC_API_KEY` or without instructions for any kind. `writerFor`
  chooses `sampleWriter` for sample data and otherwise that writer, and only for a kind it has
  instructions for; where there is none (the key or the instructions went between the ask and the
  write) the ask is failed with "Drafts cannot be written here yet." and the month given back.
- **A draft is written from what is held, and nothing from the answers.** `DraftGiven` is the
  location's name, city, region, category and website, `what_we_do`, the site the task is about and
  the page of it the answers cited most, and, for a page, `prompt`, the prompt it answers as the
  location tracks it (null for the other kinds). For a page the site is the business's own, and
  the prompt counts as given, so the check below lets it be repeated. A detail not on file is null and is not filled in. What an
  assistant said about the business is the thing measured and is not given. A writer
  (`DraftWriter`) only writes: it names the kinds it writes, returns text, and reports what each
  call used (`onUsage`). Whether the text may be kept is decided here.
- **A rule checks every draft before it is kept.** `factsNobodyGave` lists the numbers, web
  addresses and email addresses in the text that are not in `DraftGiven`; a web address passes as one
  that was given or as the site of one, so a made-up page of the business's own site does not. A
  draft that names any is thrown away and written once more (`MOST_WRITES`, two in all), and if the
  second does too, or the text is empty, nothing is kept and the ask fails with that reason. What was
  said is not logged, only how many things nobody gave. The rule reads characters, not meaning: it
  catches an invented phone number, year, price, link or address to write to, and does not catch a
  boast. It runs on whatever wrote the text.
- **Sample text is nobody's writing.** For sample data, `sampleWriter` (`apps/api/src/drafts/sample.ts`)
  generates the text for the kind from `DraftGiven` (a note, one short paragraph for a listing, or a short titled page)
  and calls nothing. It goes through the same check and the same count, and is kept with
  `sample_data` true and no `model`. The page labels it as sample text that no model wrote, and a
  real draft as a model's.
- **A real draft is written by Claude, with no tools.** `createClaudeDraftWriter`
  (`apps/api/src/drafts/claude.ts`) calls Anthropic's Messages API through its SDK, with no web
  search and no other tool, so it cannot look up the business and bring back what it finds. The
  system prompt is the instructions for the draft's kind, from `drafts.instructions` in the
  tuning, so a build writes a kind on real data only if its private tuning has instructions for that
  kind (a build with them for a note and none for a listing writes notes and refuses to ask for
  listings); the user message is `setOut(given)`: `DraftGiven` one detail to a line, each with its
  name, and "not on file" for one that is null, the same way every time. For a page it ends with
  "The question the page answers" in place of the site and page lines. The model, its effort and
  the longest a draft may run (`max_tokens`) are the tuning's too. It makes one call per write,
  with a 60-second timeout and no retries, since a draft that fails is not counted and its reader
  asks again. It joins the text blocks of the answer and throws on a refusal or an answer that did
  not end (stopped at `max_tokens`), which fails the ask like any writer that throws. The
  instructions are the private part and the check is not: `factsNobodyGave` runs on whatever
  comes back. It needs `ANTHROPIC_API_KEY`, the one variable Claude scans use.
- **What the writing used is recorded after every write, kept or not.** `writeDraft` adds up what
  the writer reports (`usageTally`, with no surface) and, after each write, calls
  `recordUsage({ organization_id, draft_id }, rows)`. A draft the check threw away, and a call whose
  answer was refused or cut short, are recorded as much as a draft that was kept, because they were
  paid for even though the month is given back; a request that got no answer reports nothing.
  Sample text reports nothing and records nothing. Failing to record is logged and changes
  nothing about the draft. A row has a null `surface` and a `draft_id` that is set null if the
  draft goes with its task, so the row outlives it. `usage_by_month()` is unchanged, so the
  operator's spend counts a draft's use in its organization's month, priced by the tuning's rates
  like a scan's (see "How a scan runs").
- **A try that something gets in the way of is made again, three times in all.** A writer that throws
  fails the ask at once ("Nothing was counted."). Any other error, such as a failed read, lets go of
  the draft with `finish_draft()` saying `again`, and the queue consumer asks for the message again in
  a minute (`MOST_ATTEMPTS`, 3); the third fails it. A failed ask keeps the text from before.
- **The month is taken when the worker takes the draft, and given back when nothing was written.**
  `claim_draft()` calls `claim_allowance()` for `drafts`, once for all of an ask's tries, and keeps
  the month in `allowance_month`. When the month has no room (it ran out after the ask) the ask is
  failed there. `finish_draft()` calls `release_allowance()`, into the month it came from, when the
  ask ends `failed`, and keeps it when it ends `written` or `again`. Asking again takes one more.
  `draftsStanding` puts where the month stands on `GET /api/locations/:id` as `drafts`: the plan's
  number for each location the plan covers, how many are used, and the first of next month, when the
  count starts again; `allowed` is null for a plan that includes none.
- **A lost message is asked for again.** Every 15 minutes the schedule calls `requeueStalledDrafts`: each
  draft asked more than 15 minutes ago that no worker has, or that a worker took more than 15 minutes
  ago, goes on the queue again, at most 100 a run. That covers a message that was lost, a draft
  the worker let go of to be tried again, and a worker that died, whose hold lasts ten minutes.
- **Who reads and writes.** `drafts` has a `select` policy for whoever can read the location and one
  for the operator, and no write grant for any API role. A request writes only through `ask_draft()`;
  `claim_draft()` and `finish_draft()` answer the worker alone. `asked_by`, `writing_since`,
  `attempts`, `allowance_month` and `model` are the worker's bookkeeping, and no route sends them. A
  draft is deleted with its task and with its location.

- **Page copy is read by rule, and ends with a closing line the product composes.** The copy's
  first line that is not blank is its title, a block starting `## ` is a heading and any other is a
  paragraph (`pageParts`). The owner copies it whole with `pageToCopy`: the copy, then
  `pageClosing`, composed by rule from the location's name, address, region, postal code and its
  phone number formatted for its country, each only where on file; no model writes it. `pageSlug`
  makes an address from a title, for publishing (see "Actions").

On the Overview tab each task card shows its draft (`TaskDraft`). The Website tab's page tasks use
the same card, which for page copy shows it as a page, offers "Copy the page" and "Mark published"
(which marks the task done) and, once marked, asks "Where is the page?". While the site is connected
and the copy is written it says instead that Nearcited asks to publish the page, to be approved or
changed on the Actions tab, which its link opens, and a page the product published shows "Published by Nearcited at" its
link, with no Change or Remove. A marked page task carries a "Published" chip and, under the line
saying who marked it ("Marked done" or "Done by Nearcited", `markedDone`), the counts before and
since as tiles: "Before", "Since" the day, and "Cited the page" once the page's address is kept and
there are answers enough to say (`pageProof`, `apps/web/src/lib/pages.ts`). "Write a draft" asks for one; if the
location has not said what the business does, the card asks first, under "What we do", and saves
it to the location (`PATCH /api/locations/:id`) before asking. While a draft is `asked` the card says one
is being written and the location page asks again every two seconds. A written draft is shown with a
label saying who wrote it and a button that copies it; "Write it again" replaces it, says it counts as
one more, and leaves the first on the page until the second lands. A failed ask says why. When the
month's drafts are used the card says on what day more come, and the organization's owner is
pointed at the plans. Where the plan includes none, as the free plan does, no card offers a draft; a line
above the tasks says so, and links the owner to the plans, only where some task has a `draft_kind`
(so a build that writes none on real data shows neither a button nor the line) and some plan on
sale includes drafts. The operator reading through an account sees a draft and has no buttons.

## Tenancy

Every row belongs to an organization, and a user reaches a row only through a membership. The
exceptions are `audits`, described above, and `provider_usage`, which keeps its rows after the
organization, scan, audit or draft they describe is deleted. No API role can write either table, and
the only account that can read them is the operator's; the Worker's secret key writes them. Four
more, `connection_secrets`, `connection_kind_allowances`, `sample_listings` and `action_kind_terms`,
no API role can read or write at all (see "Connections" and "Actions").
`hosted_pages` is read by an organization's members and the operator and written by no API role, only by the worker's `publish_hosted_page()` and `take_back_hosted_page()`; a caller
who is not signed in reaches a live page only through `hosted_page()`, which answers for a live answer
subdomain alone and is, with `record_page_fetch()`, the only thing the Pages Worker calls (see "Hosted pages").
`hosted_page_fetches` is read by the location's members and the operator, with no policy or grant for
a caller who is not signed in, and written by no API role, only by `record_page_fetch()`.
`site_fetches` is the same, written only by the worker's `record_site_fetches()` and read added up
through `location_site_fetches()` (see "Fetches of a business's own site"), and so is
`analytics_visits`, written only by the worker's `record_analytics_visits()` and read added up through
`location_analytics_visits()` (see "Sessions from assistants, read from Google Analytics"), and so is
`found_answers`, written only by the worker's `record_found_answer()` and read through
`location_found_answers()` (see "Actions"). `found_answered`, which says only which review requests
were answered, has row-level security on, no policy and no grant for any API role, the operator
included, and `found_question_counts`, the deployment's monthly opens and go-ons, belongs to no
organization and is read by the operator alone; only the worker's `record_found_answer()` and
`record_found_opened()` write them.
`review_request_settings` is read by the organization's members and the operator and written by no
API role, only by `turn_on_review_requests()` and `replace_receipt_address()`, which answer an owner
or admin of the location's organization alone, and by the worker's `finish_connection_removal()`
(see "Connections").
`receipt_senders`, `customer_contacts` and `receipt_drops` are read by the organization's members
and the operator and written by no API role: only the worker's `receive_receipt()`,
`record_receipt_drop()`, `drop_expired_held_contacts()` and `drop_spent_contacts()` write them,
with the `stop_review_requests` and `forget_asked_contact` triggers, which delete a location's
contacts when its review requests stop and a contact when its request ends, and
`end_suspended_reviews()`, which deletes contacts at every location covered by a suspension,
whether the operator or the incident check imposed it.
`confirm_receipt_sender()` and `decline_receipt_sender()`, which answer an owner or admin of the
organization and no one else, the operator included, decide a sender. The database's owner alone
runs `end_reviews_after_restore()`, which empties `customer_contacts` after a restore.
`customer_contacts.address` is granted to no API role, the operator included: every other column is
granted by name, so a caller reads a contact masked (see "Connections").
`asked_addresses`, `opted_out_addresses` and `stopped_addresses`, the keyed fingerprints of the
addresses an organization asked, of those that opted out of it, and of those that bounced hard or
complained about any organization's review request, have row-level security on, no policy and no
grant for any API role, the operator included. The restricted stop RPC and worker functions
`mark_asked()`,
`opt_out_address()`, `stop_address()`, `asking_record()` and `propose_review_request()` reach them
(see "Actions"), as do `privacy_center()`, which reads and lifts opt-outs alone, and `privacy_held()`, which only reads whether there is one. `stopped_addresses` belongs to no organization and is kept when one is deleted.
`standing_permissions` is read by the organization's members and the operator and written by no API
role, only by `give_standing_permission()` and `end_standing_permission()`, which answer an owner or
admin alone, and by the database's own functions when a take-back or the plan ends one (see "Actions").

A location's point (`latitude`, `longitude`, `point_source`, `geocoded_from`) is read like the rest
of the location and written by the worker alone: the `guard_location_point` trigger keeps those
columns as they were for any write by `anon` or `authenticated`, so nothing a request sends decides
where a check is made from.

`invitations` is read by the organization's owners and the operator and written by no API role,
only by the functions below. `memberships` is written by no API role either: the owner write
policies were dropped and `insert`, `update` and `delete` revoked, because a table policy could not
keep the last owner from removing or demoting themselves. Who is in an organization changes only
through `invite_member()`, `send_invitation_again()`, `cancel_invitation()`, `change_member_role()`
and `remove_member()`, which answer an owner of the organization and no one else (the operator
included), through `accept_invitation()` and `decline_invitation()`, which answer only the person
signed in with the address invited, and through `leave_organization()`, which answers any member.
`keep_an_owner()` refuses a change that would leave the organization no owner, with the
organization locked so two owners stepping down at once cannot both pass. Signing in with the
address is the proof: the invitation email carries no link that does anything, and accepting is
refused once the invitation has expired (14 days after it was last sent), for an organization being
closed, for an account with a platform role, and while the person belongs to another organization.
Invitations are bounded: at most 20 waiting, an address written to at most once an hour, and an
owner's list shows the newest 100 (waiting, declined or expired). These refusals raise `NC016`, a `limit`
error, so 409 `limit_reached`. `my_invitations()` gives the person their own waiting invitations,
`my_roles()` the caller's role in each organization and `organization_members()` the members to any
member and the operator. The request emails the invitation (`apps/api/src/email/invitation.ts`)
through Resend, never for a test organization, and the route answers `emailed: false` where none
went; the invitation stands either way. See
`docs/adr/0026-a-person-joins-an-organization-only-by-accepting-an-invitation.md`.

`export_organization()` answers an owner of the organization and no one else (see "Downloading
everything"). It includes the organization's invitations (`invitations.csv`).

A caller who is not signed in can read an audit by its token, the price list, a live hosted page
through `hosted_page()` and a review invitation by its token through `open_review_link()`. It can
write only through these functions:

- `record_visit()` and `check_visit_line()` count a visit to a location's own site, or note a check
  of the line on it, for anyone holding the location's site key (see "Visits from assistants").
- `record_page_fetch()` counts a fetch of a live hosted page by a known fetcher. It needs no key and
  ignores anything it should not count (see "Hosted pages").
- `record_review_stop()` and `marketing_choice()` record a customer's stop, and `marketing_relay()`
  a merchant's progress on one. Each needs the capability the Worker holds (`REVIEW_STOP_KEY`), and
  the relay the merchant's own secret too (see "Actions" and "Transaction invitations" below).

The API does not check ownership in application code. For each request it builds a Supabase
client that carries the caller's own access token (`createUserClient`), so Postgres evaluates the
row-level security policies as that user. A location in someone else's organization simply reads
as missing, which is why those routes return 404 and not 403.

Two rules follow, and breaking either one is a data leak:

1. **Never construct the admin client on a request path.** `createAdminClient` uses the secret
   key, which bypasses row-level security. It belongs in `scheduled` and `queue`, and in the
   one exception below: the payment webhook.
2. **A new table needs policies and explicit grants in the same migration**, and a test in
   `packages/db` that tries to read and write it as a non-member.

**Plans are rows** (`docs/adr/0006-plans-are-rows.md`). `plans` holds what is on sale, and
`GET /api/plans` serves it without a sign-in. An organization's `plan_key` names its plan, or is
null when its limits were set by hand, as for every organization made before plans and any the
operator's limits editor has touched. `apply_plan()` puts an organization on a plan and copies the
plan's values onto it: its limits, its cadence, whether a report is emailed, its allowances, and
its assistants (a plan with one keeps the one the organization already had, and otherwise starts
on ChatGPT).
Only the worker may call it. `create_organization()` uses it to start every new organization on
the free plan; a test account's organization is still set by hand. Where a plan covers fewer
assistants than are offered, the organization's owner picks which through `choose_assistants()`
(`PUT /api/organizations/:organizationId/assistants`), which checks the pick against the plan;
`surfaces` is still not a column a member can write. The limit columns below are what is
enforced.

**Confirming a subscription.** The owner reviews the order in the pricing dialog. The first
paid month ends one calendar month after payment, clamped to the last day of the month. The
dialog shows an estimate for payment today in UTC. Stripe determines the actual period and
tax at checkout. Only the explicit confirmation sends the monthly total and dated terms
version. The Worker checks the current owner's receipt and recalculates the amount from the
plan and billable locations. A stale browser must review again. Stripe subscription metadata
keeps the initial plan, locations, monthly US cents, acceptance time and terms version alongside
the subscription. The welcome email links to that version when available. Only a verified
webhook and a fresh provider read can change the paid plan.

An owner can still reach the billing portal while a cancellation is scheduled. The account
reads the period end for a period-end cancellation. For a custom end it reads Stripe's
`cancel_at` or, before the last phase of a schedule that ends in cancellation, the final
phase's end date. It omits the next renewal when the subscription ends by then. A scheduled
end blocks owner changes to the subscription. Price notices and moves wait if there is no
next renewal or the plan ends by the price change's effective date. A correction to a pending
change before cancellation preserves the final end date. At the effective end
the webhook returns the organization to the free plan. Closing takes a separate path
through the worker, which cancels immediately before deleting the organization.

**Checking billing without real payments.** Use synthetic owners, local Supabase and the
payment stand-ins. These checks leave out card data and provider credentials.

| Boundary | Evidence to check |
| --- | --- |
| Browser, `apps/e2e/tests/account.spec.ts` | A second location changes the confirmed monthly amount. Dismissing makes no checkout request. The January 31 example ends February 28. A scheduled cancellation replaces renewal, and failed retries show the payment warning followed by the free plan. |
| Worker, `apps/api/test/billing.test.ts` | Signed events apply the upgrade and downgrade. The synthetic clock records two renewal invoices. The second produces two simulated failure notices, access falls back to free at exhaustion, then settlement restores access. Two payments total, with zero additional invoices or charges after either period-end cancellation or immediate closure. |
| Provider adapter, `apps/api/test/stripe.test.ts` | The order records the terms and monthly amount. A cancellation on the last read blocks owner changes that would invoice or replace a schedule. A non-prorated price correction preserves the cancellation, including one recorded only on the schedule. |
| Notices, `apps/api/test/price-change.test.ts` | A late increase waits thirty days after actual notice. A lower amount announced thirty days ahead waits for its effective date. A price cut alone does not require that delay. |
| Closure, `apps/api/test/closing.test.ts` | The worker cancels once before deleting the organization and sign-in. |

These checks cover application requests and entitlements. To verify the provider separately,
use its test environment and a synthetic subscriber. Compare the rendered checkout, renewal
invoice and dated confirmation. Exercise a failed collection through retry exhaustion and
inspect the provider's notices. Cancel through the portal, advance the test clock past renewal
and verify no new charge or renewal invoice. Repeat for immediate closure. Keep only redacted
dates, outcomes and counts. Live billing configuration remains a separate owner check.

**A subscription moves a plan only through the webhook** (`docs/adr/0007-the-payment-webhook-acts-as-the-worker.md`).
An owner starts `POST /api/organizations/:organizationId/checkout`, opens
`.../billing-portal`, or changes plan or locations with `.../subscription` (a `preview`, a `PUT`,
and a `DELETE` of a waiting change at `.../subscription/pending`). These are ordinary requests that
learn what they need from `billing_state()`, which answers only the organization's owner (the
operator gets nothing), and write nothing here. A change goes to Stripe: an upgrade (a higher
monthly price, or the same, as worked out on the server from the plans' prices) is made at once and
the prorated difference charged, a downgrade is scheduled for the end of the paid period.
`apps/api/src/billing/plans.ts` reads a subscription's lines for both these routes and the
webhook, and matches a price to its plan by any price the plan has been sold at (`plan_prices`), so a
subscriber on an older price stays on their plan. A new subscriber, or one switching plan, pays what
the plan is sold at now; one changing the locations on their own plan keeps their prices. The organization's plan still moves only when Stripe
reports the change by calling `POST /api/stripe/webhook`, the one request path that uses the Worker's store. The
route verifies the signature, takes from the event only the subscription's ID, reads that
subscription from Stripe, and `syncSubscription` (`apps/api/src/billing/sync.ts`) makes the plan
agree with it, so events that arrive twice or out of order end in the same place. A subscription
in force (`active`, `trialing`, `past_due`) calls `apply_plan()` for the plan its price belongs to,
with the locations paid for and the assistants paid a stronger model on (the `stronger` argument), and records it in `subscriptions`. One that is over (`canceled`,
`unpaid`, `incomplete_expired`) moves the organization to the free plan, but only when it is the
subscription recorded for that organization. A stronger model is a line of the subscription, one price for each assistant (`plan_prices.stripe_stronger_*_price_id`), whose count is the locations paid for (ADR 0022), so a change of locations moves it in the same change; it is changed like the plan: more now, prorated; fewer at the period's end. `organizations.stronger_surfaces` is written only by `apply_plan()`. On the day an announced reduction takes stronger models off a plan, the daily run queues `{ fit_subscription }` for each subscriber, and `fitSubscription` reprices the subscription (and any waiting change) without those lines, charging or crediting nothing for the period paid. A dearer or withdrawn stronger price counts as a price rise for `operator_announce_price_change()`. Which assistants may be on Stronger is the tuning's (`stronger_unavailable` in the operator's attention list is someone paying for a tier the tuning has none for). See [ADR 0021](adr/0021-a-stronger-model-is-a-line-of-the-plans-price.md). A subscription billing a price no plan has is an
error, so Stripe retries and someone sees it. When the outcome is `applied` the route also thanks the
organization's owners by email (`thankForSubscription`, `apps/api/src/billing/started.ts`): the plan,
the locations paid for, the monthly price before tax and the renewal day, with a link to settings.
Stripe reports a new subscription several times close together, so the Worker first calls
`claim_subscription_start()` (`service_role` only), which sets `subscriptions.welcomed_subscription_id`
in one statement and answers true to the first caller for a subscription. Only that caller sends. A
failure to send is logged and does not fail the webhook, and since the claim is made the email is not
retried. Subscriptions that existed before the column were marked as thanked. `subscriptions` has no write grant for any API role;
the operator has a `select` policy on it. A test organization cannot subscribe.

**Usage caps live on the organization** (`max_locations`, `max_queries_per_location`,
`max_manual_scans_per_month`) and are enforced by triggers, because a limit checked only in a route
handler could be skipped by calling the database directly. Four things about them are deliberate:

- **The triggers fire after the row is written.** Row-level security has had its say by then, so
  a non-member is refused as a non-member and never learns whether a limit was reached.
- **They lock the organization row**, so two inserts arriving together are counted one at a time.
- **Only active prompts count**, and restoring a retired one is checked like adding one.
- **A member cannot change the limits.** The update grant on `organizations` covers `name` only.
  Limits come from the organization's plan, or from the operator's limits editor.
- **Scans by hand are counted over a calendar month in UTC.** An organization's first scan ever
  is let through and not counted (`first_scan_at` records it), which is how a new account on the
  free plan, which allows none by hand, sees the product work once.
  The count lives on the organization (`manual_scans_month`, `manual_scans_used`), not in the
  `scans` table, so deleting a location does not give its scans back.

**The limits are an organization's, so three things keep them from being stepped around.** An
account has one organization: `create_organization()` refuses a second, to anyone but the operator
and a test account, because each new one would be a new free plan with its own free first scan.
An organization is not deleted through the API, since deleting one and starting again reset
everything counted against it; an owner can only ask the worker to close it, and an organization
made from the address of one closed in the last thirty days starts with its free first scan used
("Closing an account"). And a location cannot change organization, nor a prompt its
location: both limits are checked when a row is added, so a row that could be moved could be moved
past them. Someone signing up again with another email address still gets a new free account.

**An organization can have more than its plan covers**, after moving to a smaller one. Nothing is
deleted. `fit_to_plan()`, which `apply_plan()` calls, marks the locations beyond the plan
`paused_by_plan` and makes the prompts beyond it inactive with `set_aside_by_plan`, oldest kept
first; a larger plan brings them back, and a prompt its owner retired is left alone. A paused
location is skipped by the schedule and refuses a scan by hand, and stays readable. A member
swaps which location is in use with `activate_location()` (`POST /api/locations/:id/activate`),
naming the one to pause when there is no room, and swaps prompts by retiring one and restoring
another. Members may update both tables, so a trigger keeps an API role from changing either flag
except by restoring a prompt. `fit_connections_to_plan()` does the same for connections, which are
paused when the allowances stop including their kind (see "Connections").

**Plan settings live beside the caps**, protected the same way:

- `scan_every_days` is how many days apart the organization's locations are scanned.
  `locations_due_for_scan` uses it, and a location has no pace of its own. Cadences shorter than
  a day are not possible while the schedule fires once a day.
- `surfaces` is which surfaces its scans check; null means every one that is set up. The runner
  never calls a provider outside the list, so a plan is not charged for an assistant it does
  not include, and the results grid shows the same list.

Each trigger raises its own error code with a message written for the user, which the store
passes through as a `limit` error and the API returns as 409 `limit_reached`. The scheduled scans
are not counted against the manual-scan limit.

**Allowances are the kinds of work a plan includes, kept as one set**
(`docs/adr/0012-a-plans-allowances-are-one-set.md`). `plans.allowances` and
`organizations.allowances` are `jsonb` objects by kind: `true` for a kind that is included, a whole
number for how many a month the plan allows for each location it covers, and no entry for a kind
that is not included. They are not columns each, so a new kind does not remake the functions that
copy, edit and lower a plan.

- **`allowance_kinds` lists the kinds that exist**, and whether each is counted (a number) or not
  (included or not). Anyone may read it, `anon` included, as with `plans`; no API role writes it, so
  a kind is added by a migration.
- **A trigger on each column refuses a set that names a kind not in that table, or gives a kind a
  value it does not take** (`NC011`, a `limit` error like the others), whoever writes the row.
  `operator_set_plan()` and `operator_announce_limit_change()` check the set they are sent as well,
  because an announced reduction is made on its day without being looked at again.
- **An organization's set is copied from its plan** by `apply_plan()`, and a member cannot write it,
  as with the limits. `create_organization()` gives a test organization every kind, and a kind
  added later reaches the test organizations that exist.
- **A plan includes a kind when its row says so.** Every paid plan includes `drafts`, a number a
  month for each location it covers, and the free plan has none. The migration
  `20261012180000_drafts_on_plans.sql` set the numbers the plans started with, and the operator can
  change them like any other setting of a plan. The same migration gave an organization already on
  one of those plans its plan's number, as if the operator had set it, since a plan gaining
  something takes effect at once. It set only that one key, so the organization's other limits,
  including any the operator had set for it alone, stayed, and it left a test organization the
  number it was made with. Every paid plan includes `visits` and the free plan does not, so the
  price list shows the kind on the paid plans ("Visits from assistants counted"). The migration
  `20261013220000_visits_shown.sql` did for it what that one did for drafts: it put the kind on the
  paid plans and gave it to each organization already on one, except a test organization, which
  has had it since the kind was made, and touched no other limit.
  `wordpress` is included or not like `visits`: `20261014110000_wordpress_connections.sql` put it
  on Pro and Enterprise and on each organization already on them except a test organization.
  `hosted_pages` is the same: `20261016110000_answer_subdomains.sql` turned it on for them (the kind
  itself came in `20261016100000_hosted_pages_kind.sql`). `fetches` is included or not too, and on
  no plan: `20261024000000_cloudflare_kind.sql` added the kind and left which plans include it to
  the operator. `review_requests` is counted, a number a month for each location, and on no plan
  either: `20261104000000_review_requests_kind.sql` added the kind and left it to the operator's
  limits editor for one organization, and test organizations have it from the trigger.
- **Use of a counted kind is kept in `allowance_use`**, one row for an organization, a kind and a
  calendar month in UTC. Its members read their own organization's rows and the operator reads
  all of them; no API role writes it, since a count a member could write is a count a member could
  clear. `claim_allowance()`, which only the worker may call, adds to the month while the
  organization's number for the kind, times its locations limit (extra locations included), has
  room, locking the organization row so two claims at once cannot both take the last one. It says
  whether it claimed, what the month allows and how much of it is used. `release_allowance()`,
  also worker only, gives back what was claimed for a month, for work that was then not done. A kind
  that is included without a number is not counted. Only the action functions and the draft
  functions call either. What is counted here is `drafts`, by `claim_draft()` and
  `finish_draft()` (see "Drafts"), and `review_requests`, as each review request is carried out,
  by `claim_action()` and `finish_action()` (see "Actions"). `visits` is included or not, so
  nothing is claimed for it: `counts_visits()` checks that the organization's allowances name it
  before a visit is counted (see "Visits from assistants").
- **A kind of connection can name the allowance it needs**, in `connection_kind_allowances`; see
  "Connections".

Users can insert exactly one kind of scan row: a queued, manual scan in their own name for a
location they can see. Results, scores, recommendations and alerts are written only by the worker;
a member can dismiss an alert and nothing more (see "Alerts"), can ask for a draft and nothing
more (see "Drafts"), and can give a location's listing on a site and take it away, and nothing more
of one (see "Tasks").
Organizations are created only through `create_organization()`, which makes the caller the owner.

**The operator reads every row, through policies.** `is_operator()` is true for an account with the
`operator` platform role, and each table a signed-in user may read, including `audits` and
`provider_usage`, has a `select` policy that answers it. The rest no policy opens to anyone, the
operator included: `connection_secrets`, `connection_kind_allowances`, `sample_listings`,
`action_kind_terms`, `closings`, and most of the records behind review requests and privacy requests,
such as `privacy_cases` and `review_suspensions`, which the operator reads only through a function.
Only `select` policies exist, so the operator cannot change another organization's rows by writing to
them: the routes answer 404 for an update or delete and 403 for an insert. What the operator changes
goes through functions that each change only what they name and record it, such as
`operator_set_limits()`, below. Because "every organization I can read" now means all of them for
the operator, `listOrganizations` asks `my_organizations()`, which goes by membership. See
`docs/adr/0004-the-operator-reads-through-policies.md`.

The operator's view is `/operator` in the web app, served by `GET /api/operator/overview` and
`GET /api/operator/organizations/:organizationId`, plus `GET /api/operator/accounts`,
`GET /api/operator/spend`, `GET /api/operator/plans`, `GET /api/operator/audits`,
`GET /api/operator/privacy-requests`, `GET /api/operator/review-suspensions` and
`GET /api/operator/review-monitor`, all 401 without a sign-in and 404 to other signed-in users. It reads through the request's store, never the secret
key.
A list it reads across every organization (the week's scans, say, or every location) is read a page
at a time, because the database's API answers with at most 1,000 rows and says nothing about the
rest (see "Limits to design around"). `buildOperatorOverview` in `packages/shared/src/operator.ts`
decides what needs attention and never counts a test organization.
The Organizations table reads `latest_organization_scans()` as the operator.
It shows each organization's newest scan across its locations, even a failure older than a week.
"Never" means there is no scan. Only failures from the last seven days count toward the weekly
total or appear as failed scans in Needs attention. Other items can stay on that list for longer.
One of them, `action_untold`, is a line for each organization held
(see "Actions"). Reading through a customer's account (`/operator/o/:organizationId/...`)
reuses the Locations and location pages with customer editing controls hidden.

**Business verification** ([ADR 0038](adr/0038-review-request-eligibility-follows-the-business.md)).
Location Settings shows the review status even without a review allowance. Only the
operator sees the decision form. The operator checks independent evidence and supplies
the same issuing registry and registration number across accounts. A new account starts
without approval. A matching restriction prevents approval, and a current match at another
organization requires manual review. A conflict retires the prior account's approval.
Editing the other location cannot revive it. The operator must check the rightful
claimant again before verifying it. No match grants access to the other account.

`business_review()` checks the caller, serializes decisions on the location and business
reference and compares the submitted revision with the current facts and previous decision.
It admits only recognized ordinary categories. Missing or unfamiliar categories need review,
and sensitive categories are ineligible. Changes to owners, location details, listings or
the reply mailbox invalidate the decision. Members receive only the status. An operator
decision records the reviewer and evidence in `business_reviews`, outside the account export.
`operator_actions` records the decision ID and result without the submitted identity details.
Verification never activates real intake or sending, and leaves direct review links available.

**Automated review setup.** Settings reads and advances `merchant_email_setup()` through
`GET` and `PUT /api/locations/:locationId/merchant-setup`. The function checks the current
business decision and ownership, excludes the operator and serializes writes on the location.
When there are multiple owners, the operator must explicitly verify every current owner's
authority. A prior decision confirming only one unnamed owner cannot start setup.
The owner re-enters the manually verified reply mailbox and authorized display address.
Both must match before the function returns them. The owner confirms the saved Google
review link, accepts the versioned merchant agreement, approves the sample consent page
and two emails, then enters a sample code from a simulated inbox. The fixed code exercises
the preview only. It proves no mailbox access, creates no customer record and sends nothing.
Activation stays pending even after a successful test.

`merchant_setups` records step timestamps by business review, owner and version.
Annual re-verification, a new decision or a changed time zone requires fresh approval.
For material agreement changes, bump the version in the shared schema and a
new migration updating both `merchant_setup_progress` and `merchant_renewal_at` together.
The consent page, the email with the code and the review email share one edition,
`CUSTOMER_WORDING_VERSION` (`packages/shared/src/customer-wording.ts`), and the previews are
made from the same words as the page and the emails. A material change to any of them:

1. Freeze the old consent wording under its date in `apps/api/src/review-verification.ts`.
2. Change the words and the version, and add the version to `ReviewConsentSchema`.
3. Add a migration that replaces `customer_wording()`, archives the approvals of the earlier
   edition, resumes setup at preview with the original agreement date, and lets
   `review_consents` hold the new version beside every earlier one.

A stale preview cannot approve the new wording. Setup and the simulated handoff both ask for the
current edition. Earlier receipts remain with the review until organization deletion.
During rollout the previous Worker can still use `merchant_setup()`. Its unversioned
preview and test timestamps cannot authorize the current email.

**Renewal.** `GET /api/locations/:locationId/merchant-renewal` reads the owner's
`merchant_renewal()` result. Location tabs show an in-app notice starting 30 days before
the earlier UTC anniversary of verification or acceptance. At that instant setup pauses
until a fresh decision covers identity, category, reply mailbox and postal address, and
the owner repeats setup. An outdated agreement version requires fresh acceptance.
The database supplies the clock and actor. The worker checks completed setup by a current
owner and uses the earliest still-current approval if several owners finish. The notice
stays visible until setup is complete. A restriction takes precedence over renewal. While a
suspension is in force the owner sees its own notice in place of this one.
No renewal changes a privacy choice.

`merchantPrerequisitesCurrent` checks before proposing a simulated request and again
before carrying it out. A later approval cannot validate an older proposal. Only legacy
simulations with no business review history can skip setup. There is no dispatch permission.

**Transaction invitations.** A member declares a completed transaction on the Google
review task. `issue_review_link` binds a random transaction ID to one independent token per
location. It records a current business review only when setup qualifies. The direct path
needs no automation approval. Only a g.page review form or a Google Search write-review
link qualifies. The permanent print code still goes to the form itself.

The anonymous `open_review_link` function returns the unchanged form and whether
the original local day has ended. For a current, eligible test business it also returns
the name, location ID, zone and transaction day for a simulation. Without a zone the
email window is closed. Copies and retries never refresh that window. The deployed
page has no script, tracking, input or
send action. Email stays unavailable even before midnight. Removing the listing or
closing the account disables the invitation. Deleting the location deletes its links.

Only a test harness in mock mode can install `SampleVerification`. The deployed Worker
rejects POST before parsing the form. In a simulation the customer declares eligibility
and requests one email, then proves control of an @example.test mailbox through a fake
outbox. A separate cancellation receipt still works after the offer closes at midnight. No email
is scheduled.

**A simulated address is held only until its deadline.** `review_addresses` holds the address a
code was asked for, by receipt, with the moment it is deleted at the latest (`delete_at`).

| When | What happens to the address |
| --- | --- |
| A code is asked for | Held for the code's ten minutes, or until the local midnight ending the transaction day. The sweep that follows deletes it, about five minutes after the last permitted attempt and at most 15 |
| The fifth wrong code, or the right one when no place is left | Deleted at once (`forget`) |
| The code is right | Held until 15 minutes after the reserved time, which the request cannot outlast |
| The handoff is accepted | Given to the sender and deleted in the same transaction |
| The handoff is refused for good, its outcome is unknown, or the third try fails | Deleted in the same transaction |
| The customer cancels or stops, or the request is declined or expires | Deleted by a trigger |
| Review requests are turned off, leave the plan or the location is paused by it, or the account starts closing | Every one of the location's is deleted and its waiting requests lapse as `turned_off` |
| The business review stops standing: denied, held, replaced, or its details, time zone, reply address, listing or owners changed | Every one asked for under that review is deleted and its waiting requests lapse as `out_of_date` (`end_retired_reviews`) |
| Review requests are suspended there, by the operator or by a critical incident | Every one of the location's is deleted and its waiting requests lapse as `suspended` (`end_suspended_reviews`) |

A merchant agreement that reaches its yearly deadline ends no request by itself. The handoff refuses
it, and its address goes with the request the same morning.

No API role can read the table and no function returns an address but the winning handoff, to the
service role. After review requests were turned off at a location, its issued invitations take no
address. Turning them on again revives none of the ended requests. A worker that loses the response
to an accepted handoff has no address to send to, and no second try. An error while a review request is
carried out is recorded as "The review request could not be sent." and logged by its type alone,
since a provider's or the database's own words can quote the address.

The fake verification email carries a signed random receipt. Opening it changes nothing.
`POST /api/opt-out/:token/cancel` releases one reservation and lapses its pending action.
One-click unsubscribe and simulated authenticated STOP replies follow the verified business
identity across locations. A different business under the same account remains independent.
Earlier links carry only an organization and keep their organization-wide scope.
The deployed inbound mail handler still rejects all mail. Provider acceptance can make recall
impossible. The in-memory outbox checks the current approval, contact and stops synchronously
at acceptance, including when a previous read returned before a withdrawal committed.

`review_mail_choices` ties a receipt to a keyed mailbox fingerprint for 32 days. Mailbox
locks serialize registration, reservation and withdrawal. Existing organization opt-outs
and global stops are checked again on reservation. `business_review_stops` imports matches
for verified sample businesses and preserves them independently of the account. Operational
approval for live retention and delivery is separate.

In mock mode, a signed verification link can offer a second choice to stop all marketing
emails from the business. The anonymous Store calls `marketing_choice()` with
`REVIEW_STOP_KEY`. A new request needs an unexpired receipt for a test organization,
a verified route and a matching customer reference provisioned by the database owner.
GET only checks status. POST commits the business review stop separately before asking
for the broader stop. Repeating it keeps the same request and deadline. Once a
resubscription lifts the review stop, a marketing stop already asked for reads as
`unavailable` until the customer stops again. The marketing stop itself is unchanged.

The simulated merchant polls `/api/marketing-stops`. `marketing_relay()` checks both
the Worker capability and the merchant secret against their digests. Pickup rotates
through unfinished requests for that business, returning only a stable ID and the
merchant's opaque customer reference. Only that merchant can report progress after
pickup. Acknowledged and failed requests remain pending on the customer's page and
available for pickup until the merchant confirms completion. Completion is final.

A reported failure or missed deadline suspends sample delivery across that business.
`enforce_marketing_stop()` retires current business verification in test organizations
and lapses proposed and approved requests, releasing reservations. Merchant progress
updates check deadlines before accepting even a late completion. Scheduled settlement
checks overdue requests even without traffic, and sample handoff checks again before
and during the attempt. Completion alone restores neither verification nor old requests.
Resuming requires fresh verification and new transactions.

The privacy center (`apps/api/src/privacy-center.ts`) serves HTML at `/api/privacy-center`
with no sign-in and no script. Only a test harness in mock mode can install `PrivacyCenter`,
since a deployment has no mailbox to send its codes from. Without one GET names the privacy
contact and has no form, and POST is 404 before the form is read. In a simulation the customer
gives an @example.test address and names one business, by its website or by the signed link the
opt-out page passes on. Until a six-digit code from the mailbox is entered, no page says whether
the mailbox or the business is on file. The code and the session after it last ten minutes
each. They hold the address's keyed fingerprint in memory and never the address.

After the code, `Store.privacyCenter` calls `privacy_record()`, which adds each filed request's
answer to what `privacy_center()` returns. Only the service role may call either, and they return
and change nothing but that mailbox's records at that business. No request
path may hold the admin client (above), so a deployment cannot serve the form until that is
decided. A website identifies a business only through a location whose review is current, and
none where two verified businesses have used it. An unexpired link identifies the business it
was issued for. The page names the business only from a location still as reviewed, and
otherwise says "this business". From there the customer can cancel one request, opt out of the
business, resubscribe, ask for access, a correction or deletion, or appeal an answer.

Resubscribing is a form of its own with an empty checkbox, and `RESUBSCRIBE` keeps each version
of its wording. It lifts the `business_review_stops` row, and an older `opted_out_addresses` row
where that covers this business alone. Where one covers any other business, or a location
nobody verified, nothing is lifted and the page says so. It leaves `stopped_addresses`,
`asked_addresses`, consent evidence and marketing stops alone, sends nothing, and leaves
cancelled whatever waited under the stop. Every opt-out takes the mailbox's advisory lock before
it is recorded, so a simultaneous resubscription cannot undo one already acknowledged.

`privacy_requests` records each request filed and each opt-out lifted, for three years, a term
proposed and pending counsel. It holds a business key, the fingerprint, the kind, a correction
subject from a fixed list, the wording's version and dates, and belongs to no account. A
correction can be about one of the mailbox's review requests (`about`, its receipt) or all of them.
Asking for the same thing twice in a day files it once, unless the first is already answered or the
mailbox has made a review request since.

A trigger opens a `privacy_cases` row for each request but a resubscription, with the deadlines
[ADR 0037](adr/0037-consent-evidence-outlives-the-customer-contact.md) sets: two business days to
acknowledge, then seven calendar days for a deletion, fourteen for access or a correction, thirty
for a complex request, or an earlier legal deadline. They are kept on the clock in
`America/New_York`, and a public holiday counts as a business day, which only makes a deadline
earlier. A deadline that has passed cannot be moved later. The row also keeps the receipts the
mailbox had when it asked, so a request made afterwards is left alone, and the consent records found
for them (`trace_privacy_case()`). A receipt leads to its consent record until it expires, about a
month on. A sent request's record is also matched for twelve months, by the key its repeat check is
made of. The database traces them at filing, so a slow answer loses nothing, and again at each
later step that relies on them. An older record leads back to no mailbox.

The operator works a request from the operator page (`operator_privacy_cases()`,
`operator_privacy_step()`). The steps are to acknowledge it with a jurisdiction, set its deadline,
record asking the business's owner or a processor for help and their answer, look up what is held,
carry it out and close it. Each is recorded in `operator_actions` as `privacy_request`, and one that
does not fit answers why and changes nothing. Carrying out a deletion or a correction withdraws what
is still unsent and deletes the typed address. A correction also marks the consent record
(`review_consents.corrections`), which keeps what it first recorded, and one with no consent record
behind it can only be declined because nothing is held. Closing looks again inside the
database (`privacy_held()`) and refuses while an answer is contradicted, help is outstanding or a
suspected breach is open. An access answer or a deletion records what is still held and why: an
address waiting to be used, consent evidence, the twelve-month repeat check, an opt-out, working
email links and a marketing stop. A bounce, a complaint or a legacy repeat check reaches past the
business, so the lookup leaves it out. The page tells every customer so in the same words, along
with the records that can no longer be traced.

The customer reads all of it on the privacy center and nowhere else
([ADR 0041](adr/0041-a-privacy-request-is-answered-where-it-was-filed.md)). An access answer shows the
mailbox its own consent records for 60 days and gives the day that ends. For 60 days after an answer
they can appeal it once, which starts the request again with thirty days to finish. After that the
sweep clears which receipts and invitations it was about, unless a suspected breach is still open.
`privacy_help()` tells an owner of a request only while the operator is
waiting on them, on their locations' pages. A suspected breach goes to the top of the list, is
logged at once by reference, and stays until the operator records the incident file's ID.

The operator can suspend review requests at one location, one organization or everywhere
(`operator_review_suspension()`, `/api/operator/review-suspensions`,
[ADR 0042](adr/0042-only-the-operator-lifts-a-suspension.md)). In one transaction it records the
suspension in `review_suspensions`, cancels what waits as `suspended`, gives back the places and
deletes the addresses. `review_suspended()` then holds setup, invitations, offers, approval,
receipts, retries and the handoff shut. A request already handed over still takes delivery reports,
and the privacy center, opt-outs and links to the review form work as before. An owner reads why on
the location's page (`review_suspensions_at()`) and appeals there (`appeal_review_suspension()`,
`review_appeals`), with an answer due in five business days. The page shows a reinstatement for
thirty days. After one, only an invitation made later can offer the email. A suspension for consent,
manipulation or abuse, made after an earlier one was confirmed, ends the business's access
(`review_suspensions.final`): only `in_error` lifts it. No suspension is lifted while the incident
that made it is open.

A failed safeguard stops requests without waiting for the operator
([ADR 0043](adr/0043-a-failed-safeguard-stops-review-requests-by-itself.md)). Each failure is an
incident in `review_incidents`. A critical one suspends every business in the same transaction. Any
other pauses the location, the organization or everyone: `review_paused()` hides the offer and
holds the handoff, and nothing is cancelled. Two are caught as they happen. The handoff is checked
again by `review_handoff_fault()` and undone if that disagrees, and `reconcile_sample_delivery()`
catches a report of an email never handed over, or of a second one. The rest are found by
`watch_reviews()` in every five-minute run, after addresses are deleted and even when that fails.
The Worker passes the key it would record a delivery report with, so that a missing or wrong one is
found too. `contain_reviews()` then ends what a suspension reached, in a transaction of its own. The Worker
logs each new incident and emails the operator at `EMAIL_REPLY_TO`, and tries again next run if the
email fails (`apps/api/src/review-monitor.ts`).

The operator page shows the last 30 days' counts, what is wrong and what deserves a look
(`operator_review_monitor()`), worked out from the records themselves. Open incidents and the same
advice go out in one email a day, which names no business. Once a quarter the advice asks for a
compliance review, and recording it adds a `review_quarter` row to `operator_actions`. An incident is worked through with `operator_review_incident()`, which records each
step and won't close one whose fault it can still find. Owners see a pause, ended access and advice
about volume and rates on their location's page (`review_notices_at()`). `issue_review_link()`
refuses more than 60 new invitations an hour or 200 a day at one location.

A backup holds a request as it stood. After a restore `end_reviews_after_restore()` deletes the
address again and the request keeps its first deadlines, but requests filed and steps taken after the
backup are lost.

The simulation checks for a place before offering email. Only the synthetic worker can call
`sample_review_place`. It locks the organization and rechecks eligibility and capacity before
recording verification and a reservation together on the transaction link. The link keeps
the cancellation receipt. In the same transaction a trigger moves the fingerprint, request
time and version to `review_consents`. This separate record survives location and account
deletion. It includes the business fingerprint, location, transaction, invitation, zone,
declarations, verification time, cancellation time and simulated outcome.

For an authorized dispute the synthetic Worker uses `ReviewPrivacy.lookup` with the
invitation and supplied mailbox. It needs the same dedicated 32-byte key as verification.
The address stays in the Worker. Only the invitation and its scoped HMAC reach
`review_consent`. The Worker retrieves the form by version with a placeholder for the
business name. Keep earlier templates when adding versions. The simulated privacy center
shows a verified mailbox its own consent date and outcome. The answer to an access request adds the
declarations, wording version, location, visit reference and dates. The operator working a request
sees how many records there are and whether one declares North Carolina. No other HTTP route,
account export, member or operator view exposes the evidence.

The simulation proposes three UTC calendar years from verification, subject to counsel
confirmation before live use. For a hold, document authority, reason and deadline in a
restricted case file. Only the service role can call `review_consent_hold` with the
invitation, case UUID and finite deadline. Release with that same case and a null
deadline. Record release in the case file. Lookup stops immediately when both the
term and any hold have ended. The sweep (`drop_spent_contacts()`) deletes those records.
`privacy_request_hold` does the same for a resubscription in `privacy_requests`, which proves the
customer lifted their own stop. It refuses the other kinds, which end on their day. These holds,
`business_holds` and the owner's sign-in fingerprint
([ADR 0020](adr/0020-the-worker-closes-an-account.md)) are separate records with separate terms, and
none extends another.

The organization shares its per-location review allowance multiplied by its maximum locations.
The UTC month is the month containing 10 a.m. local time the next morning. The simulation
also caps places at ten per UTC day and one hundred per UTC month. Existing usage and holds
reduce availability. Verification never charges usage.

Verification creates one action per sample reservation. A member posts an empty object to
`/api/locations/:locationId/review-approvals`. Under the organization lock,
`approve_review_requests` checks the waiting invitations again, including consent,
merchant approval, listing and location details. Approval closes at 10 a.m. local time
the next morning. Each accepted action records the member, time and shared batch ID.
The ordinary decline path records who excluded a cancelled transaction, refund,
duplicate or incorrect recipient and when. Cancellation and expiry also end the action.

The usual organization-wide standing permission applies after three actions of this
kind approved as proposed and completed. Withdrawing it returns outstanding automatic
approvals to the original deadline. Neither form of approval grants consent or enables
delivery. The worker keeps these actions out of receipt processing and releases expired
reservations without charging them. Scheduled expiry also runs during a notice hold.
The Actions tab shows remaining places for each pending delivery time. Between midnight
and 10 a.m. that can include both this morning and tomorrow morning.

Worker tests can give `carryOutAction` a scripted provider response and a snapshot of
activation, sender, unsubscribe, bounce and complaint readiness. No deployed caller does.
Only a test organization can reach this simulation. The service-only
`sample_review_handoff` locks the mailbox, organization, action and reservation in the
same order as withdrawal. It checks the original local delivery time, current approval,
merchant setup, consent, stops, duplicate protection and capacity again. Readiness must
have been checked within the window and within the past minute. The database clock
closes the window at 10:15 even if a queue message was issued earlier.

The action ID identifies a simulated delivery. Each attempt number works once. Only
a temporary rejection permits another attempt, up to three total. An accepted or
uncertain response records a business-specific match on the restricted consent for
twelve-month duplicate checks. The sweep removes that match independently of
the evidence retention period. The simulated sender never contacts a provider.

The signed webhook matches the delivery tag to the action ID and the provider's
message ID to the restricted link. A lost response can acquire that binding from
the first report. `email.sent` records provider acceptance. Only `email.delivered`
confirmed before the 24-hour deadline consumes one unit in the scheduled UTC
month. The organization lock serializes duplicate reports with other claims.
Permanent bounces and `email.failed` release capacity without usage. Unresolved
reservations expire at the deadline even between sweeps. Late delivery changes
the history and consent evidence only. No report causes a resend.

Action history shows the simulated outcome separately from handoff status.
The version 1 account export retains its existing action columns.
The scheduled Worker calls `settle_sample_reviews()` and logs an aggregate warning
when an organization has at least two uncertain handoffs or recently expired
reservations. An expiry remains in that count for another 24 hours.

The Worker calls `sample_review_message` to read the verified merchant details,
Google destination and unsubscribe receipt in the handoff transaction. Only an
accepted response adds a message to the in-memory test inbox. The owner preview
uses the same template with inactive placeholders for the signed links. The
Website tab shows aggregate answers separately from the recent checks naming
the location before and since the first completed sample invitation. Older setups
use the date review requests were enabled. The simulated sender receives the synthetic
address in the answer to the handoff that wins. Signed `f2` links mark taps
as sample answers and omit deployment opening counts. Existing `f1` links keep
their original behavior.

For test organizations with a location time zone, the Google review task reads
`review_capacity` and refreshes the balance every 30 seconds while the tab is active.
Members see the remaining places and owners see a notice when none remain. Cancellation, decline, expiry
or definitive failure releases a place once. Unsent holds stop counting at 10:15 a.m.
local time even before expiry is recorded. A released link cannot reserve again.
The direct Google link remains available when no places remain. Used invitations
offer only the direct link even if another place becomes available.

Codes expire after ten minutes or at local midnight. Each invitation allows five mistakes,
three sends at least a minute apart and one success. Over a rolling fifteen minutes the
simulation allows three sends per mailbox, twelve per location and eight per source IP.
After four sends from one IP it asks the customer to enter the larger of two distinct
numbers. The privacy center applies the same rolling limits and challenge
(`apps/api/src/mailbox-code.ts`), counting by business named instead of by location, and allows
five mistakes for each code. These simulation limits and the challenge have no effect on
deployed traffic.

The organization owns the evidence and closing deletes it. Before closure, only a separately
authorized service operation may copy a restricted business key into `business_holds` with
the approved basis and finite expiry. No approval is assumed. An expired hold stops matching
immediately and the next sweep removes it. The synthetic
policy tests cover isolation, expiry and returning accounts. The operator browser test
checks that an owner can read the result without seeing the form.

**The operator changes limits through one function.** `PUT /api/operator/organizations/:organizationId/limits`
calls `operator_set_limits()`, a security-definer function that returns a row only while
`is_operator()` is true and the organization exists (the route answers 404 otherwise). It locks the organization,
changes `max_locations`, `max_queries_per_location`, `max_manual_scans_per_month`,
`scan_every_days` and `allowances` and nothing else, and records the old and new values in
`operator_actions`. The route refuses a value outside `OrganizationLimitsSchema` with 422 (an
allowance of a kind this build does not list included), and the columns' own checks, and the
allowances' trigger, bound each value whatever calls the function. The route puts back any kind of
allowance this build does not know, so saving cannot drop one (see "Wire types"). A call that
leaves out the last argument leaves the allowances as they are. `operator_actions` has no write
grant for any API role; the operator has a `select` policy on it. The page is `/operator/o/:organizationId/plan`.
See `docs/adr/0005-the-operator-changes-limits-through-one-function.md`.

**The operator changes a plan the same way.** `GET /api/operator/plans` lists every plan with who is
on it (`buildOperatorPlans`, test organizations left out), `POST /api/operator/plans/:key/impact`
says how many organizations a lower prompt limit would reach without changing anything (`planImpact`),
and `PUT /api/operator/plans/:key` calls `operator_set_plan()`. That function answers only the
operator, changes a plan's name, on-sale flag, limits, allowances and emailed report (not its prices
or included locations), records it in `operator_actions` with no organization, and in the same
transaction re-applies the plan through `apply_plan()` to every organization on it, each keeping
its own `max_locations`. That reaches every organization at once for a raise, and for any change on
a plan nobody pays for. On a plan with subscribers it refuses to lower anything, an allowance taken
away or made smaller included, and holds the fields an open announcement lowers where they are, an
allowance kind by kind (see "Reductions in limits"); a cut to the free plan also
writes an already completed `limit_changes` row. An organization with no `plan_key` is untouched. It refuses to take the free plan
off sale, because `create_organization()` puts every new organization on it: the API answers 409
`limit_reached` with the reason.

**The operator sets a plan's prices through another function.** Stripe cannot edit a price, so
`PUT /api/operator/plans/:key/prices` first makes two new prices there, then calls
`operator_set_plan_prices()`. That function answers only the operator, refuses the free plan, records
the change in `operator_actions`, adds the pair to `plan_prices` and puts it on the plan's row. It
touches no subscription and no organization. `plan_prices` is readable by anyone signed in and
written by no API role. Moving current subscribers is a separate act (below). The Plans section's
monthly total uses present prices, so it is off for subscribers on an older one.

**Price changes.** `operator_announce_price_change()` and `operator_call_off_price_change()` follow
the same shape: operator only, recorded in `operator_actions`. `price_changes` (readable by anyone
signed in) and `price_change_notices` (readable by the operator) have no API role that writes them;
the Worker writes notices. While an announcement is open `operator_set_plan_prices()` refuses. A
queue message per organization per step (announce, remind, call off, move) is handled by
`runPriceChangeStep`, the one place that changes what a running subscription is billed, and it moves a
subscription to a higher price only when its owners were sent the announcement at least thirty days
before. See `docs/adr/0008-a-price-change-reaches-subscribers-by-announcement.md`.

**Reductions in limits.** On a plan with subscribers, `PUT /api/operator/plans/:key` saves the raises,
the name and the on-sale flag at once and announces what goes down for `reduce_on`, at least thirty
days out, through `operator_announce_limit_change()`. `operator_call_off_limit_change()` calls it off.
Both answer only the operator and record the change in `operator_actions`. `limit_changes` (readable by
anyone signed in) and `limit_change_notices` (readable by the operator) have no API role that writes
them; the Worker writes notices. A queue message per organization per step (announce, remind, call
off) is handled by `runLimitChangeStep`, which emails the owners. On the day `advanceLimitChanges`
calls `apply_limit_change()`, which answers only the worker and lowers the plan and every
organization on it together, told or not. Allowances are part of it. `plan_reductions()` finds them with
`allowance_reductions()`, and `limit_changes.lowered` holds them under `allowances`, by kind, each
with its `from` and `to` (`false` for a kind taken away). On the day a kind taken away leaves the
plan's set and a smaller number replaces the larger. A kind added or raised is not a reduction.
An organization whose email failed is shown to the operator
by name. Without `RESEND_API_KEY` a reduction on a paid plan cannot be announced. See
`docs/adr/0009-a-reduction-is-announced-like-a-price-rise.md`.

**The operator makes an audit the same way.** `POST /api/operator/audits` checks the body against
`AuditInputSchema`, refuses with 409 where scans return sample data, and calls
`operator_create_audit()`, which inserts the row for the operator alone and records it in
`operator_actions`. The route then puts one message per prompt on the scan queue, as
`npm run audit:create` does. The `audits` table still grants no API role a write. If queueing
fails, the request fails and the scheduled sweep marks the audit failed.

Accounts come from `operator_accounts()`, a security-definer function that returns each account's
email, creation and last sign-in time from `auth.users` and rows only while `is_operator()` is true;
it is executable by `authenticated` and not `anon`. `auth.users` itself stays unreadable to every
API role, the operator included. `buildAccounts` in `packages/shared/src/operator.ts` places each
account on the funnel and never counts a test account.

**Platform roles** (`platform_roles`) say what an account is to the product, apart from any
organization. A signed-in user can read their own row and nothing else (the operator reads all);
rows are written only with the secret key. `create_organization()` marks an organization made by a `test` account
`is_test`, with roomy limits and a daily cadence. A test organization's scans run on generated
sample data even on a live deployment: the runner uses the mock providers, records
`sample_data`, skips the on-page fetch, is not stopped by the default-tuning check, and sends no
report email. `GET /api/locations/:id` then reads the generated window and lists every surface.
See `docs/adr/0003-platform-roles-and-test-accounts.md`.

## Versioned terms

Signing in records no acceptance. New owners explicitly agree during onboarding.
For an existing organization, the web app asks each owner to accept the current
version before continuing. Owners can still read prices, view receipts, manage
billing, export data and close the account. Choosing a plan, changing assistants
and managing the team in the app require acceptance. Test organizations skip the prompt. This
check controls the owner interface. It does not suspend jobs or change permissions
on other API routes.

GET and POST on `/api/organizations/:organizationId/terms` call `owner_terms`
as the signed-in user. The function checks ownership and returns only that
owner's history. It records the authenticated actor and database time only for
the required version. A retry preserves the original time. A stale submission
returns 409. Owners can read their own rows through policies and the operator
has read access. Clients cannot edit the table directly. Organization deletion
removes the receipts.

Before publishing a material revision, confirm the effective date and notice
with the owner. Freeze the previous text at its dated URL, add the new dated
route and update `/terms`, `TERMS_VERSION` and `TERMS_DATE`. Add a migration
updating the required version in `owner_terms`. An older client that sees an
unfamiliar version asks for a reload. Check both dated pages, stale submissions
and renewed acceptance with a synthetic owner. The browser test seeds the earlier
receipt directly in the local Supabase Docker container because the API rejects
stale versions. Never backfill acceptance for real owners.

## Publishing a policy version

A merge deploys, so wording that counsel has not approved must never be shown as a policy.
`apps/web/src/lib/policies.ts` decides what is. A version of the privacy policy is shown only with
the day counsel's approval was documented (`approved_on`) and a later day it takes effect
(`effective_on`). From the release that carries both, the current page announces it and
`/privacy/<day>` shows it. On its day, counted in New York, it becomes `/privacy` and the one before
is marked as replaced at its own address. A missing, impossible
or late approval leaves the current version up and gives the new one no address, and so does an
approval day still to come. The two versions published before approvals were recorded are named
there, so no other can be dated back past the rule.

The next privacy policy (`PrivacyDraft.tsx`) and merchant agreement (`MerchantAgreementDraft`)
wait on `/operator/legal-drafts`, linked from the operator's view. The web app shows it only to the
operator, and it asks the API for nothing. The code is public and the web bundle carries both
drafts, so a draft is unpublished and not secret. To publish the privacy policy, once counsel's
decision and the notice to account holders are settled in the private record:

1. Check each statement in the draft against the table below.
2. Rename the file and its component for its month, freeze the identity and contact in it, and add
   it to `PRIVACY_VERSIONS` with both days. Leave earlier versions' words alone.
3. Take it off `PRIVACY_DRAFT` and `LegalDrafts.tsx`, and update the dates and phrases that
   `public.spec.ts` and `operator.spec.ts` (`apps/e2e/tests`) and `policies.test.ts` and
   `customer-previews.test.ts` (`apps/web/test`) expect.

To put the merchant agreement in force, freeze the words in force under their date, put the
draft's in their place, then change `MERCHANT_VERSION` with its migration ("Automated review setup"
above). Every owner then accepts it again.
The terms of service have their own steps under "Versioned terms".

Publishing a policy enables no collection and no delivery. The consent page still answers with
a form only in a synthetic exercise on sample data. The email with the code says that a reply of
STOP works, which only the simulation does so far: the deployed Worker refuses all mail. It has to
read those replies before a real customer is sent a code.

## Checking the privacy policy against the service

The signed-out journey in `apps/e2e/tests/public.spec.ts` checks the privacy address, the
dated archive and the return to the current policy. Keep earlier wording and dates fixed.
The closing journey in `closing.spec.ts` uses a generated account to check the export,
confirmation, session removal and eventual refusal of sign-in.

Cloudflare runs the app and queues. Supabase holds the active database. Unless narrowed below,
organization records are shared with members and readable by the operator. The operator works
in the US. Providers can process data elsewhere. For **every row**, backup expiry, processing
regions and provider-side log and copy lifetimes require owner review against current settings
and agreements. No local test verifies those periods. Check expiry with a synthetic deletion
and an isolated restore before promising a deadline. Verify inbox receipt and any change notice
separately before publication.

| Information and purpose | Readers and transfers | Active removal or limit | How to verify with synthetic data |
| --- | --- | --- | --- |
| Request routing, diagnostics and abuse prevention | Cloudflare and authorized operators can see request metadata, including URLs, IP and time | Log and failed queue expiry require review | Compare both Workers’ observability settings and redacted request traces with retention settings |
| Session, theme, plan selection, setup state and completed tasks | Local browser, session credentials sent for authentication | Clear site data, sign out for session, tab storage ends with the tab | Inspect storage during sign-in and connection setup |
| Terms version, owner ID and acceptance time for each organization | Accepting owner and operator | Deleted with the organization | Accept twice, check the original receipt and try reading as a nonmember |
| Business verification evidence, reference fingerprint, reviewer and decision | Operator and service role. Members see the status. Owners also see the review date and renewal state, and during setup the reply mailbox and display address after matching both | Removing a location leaves the evidence until the organization is deleted | Check access as an owner and operator, then remove the location and close the organization |
| Review link token, transaction ID, location, form, local day, zone, creation time and optional review ID | Members can issue. Anyone with a token sees only the current form and email expiry. No direct table access | Deleted with the location | Retry the same declaration, use a copy after midnight and replace the form |
| Verified sample consent, invitation and mailbox fingerprint, declarations, wording version and outcome | Worker lookup for one invitation and supplied mailbox. The simulated privacy center shows a verified mailbox its own date and outcome, and the record itself once an access request is answered. The operator sees a count and the state declared. No direct table access or account export | Survives account closure. Proposed three years from verification, extended by an active legal hold | Try a different mailbox, check member and operator isolation, then run cleanup before and after releasing a hold |
| Merchant setup, owner ID, version and step timestamps | Current owner through the setup function and their own acceptance, test and due dates through the renewal function. Service role for records | Deleted with the business review on organization closure | Resume after acceptance, check isolation and repeat after a fresh decision |
| Separately authorized restriction fingerprint, basis and expiry | Service role only, with no account link | Stops matching at expiry. The sweep deletes expired holds | Check a returning business before and after expiry, then run the cleanup |
| Suspension of review requests: scope, reason, dates, whether it ended access, who decided and the business fingerprints it follows, with each owner's appeal in their own words | Operator, without the fingerprints. Owners of the organization in the app and the account export, without who decided. An owner of the same business elsewhere learns only that it is restricted. No direct table access | Deleted with the organization. One of the whole service has no scheduled expiry | Suspend, appeal and lift one with a generated account, read it from a second account of the same business, then close the first |
| Review request incident: what failed, where, the dates of each step and random references to the requests or privacy requests involved | Operator. The references only through a recorded look. An owner sees a pause without its cause, may also see advice on volume and rates, and sees a suspension after a critical incident. No direct table access | No scheduled expiry. Outlives its organization and location, without their names | Report one with a generated account, close the account, then read the incident |
| Identity, roles, invitations, reports and notices | Supabase Auth, organization members according to role, intended recipients and Resend for app mail | Membership ends on removal, invitation expiry limits acceptance, organization rows cascade on closure. Other sign-ins and delivered copies remain | Exercise members, closing and sign-in journeys and inspect local mail |
| Support and privacy correspondence | Sender, operator and mail providers | Mailbox deletion and retention require review | Confirm routing, retention and deletion with an approved test inbox |
| Billing and plan access | Owners, operator and Stripe exchange organization and subscription identifiers, email, plan and quantity. Stripe also receives the acceptance time, dated terms version and monthly amount. Payment details go to Stripe | Subscription cancelled on closure, Stripe records separate | Inspect simulated checkout and signed billing events |
| Location, listings, prompts, results, alerts and drafts | Mapbox gets address or city and country for geocoding. OpenAI and Anthropic get query and locality. Anthropic gets business and target details for drafts. DataForSEO gets keyword and point. Sites see crawler traffic | Delete location or organization. Provider copies separate | Inspect provider request fixtures and location deletion |
| One-off business reports | Operator, scan providers and holders of the report link | Revocation or 30 days ends link access. Underlying retention needs review | Check expired and revoked links in audit tests and inspect stored row |
| Connection credentials, property and zone choices | Worker decrypts secrets for Google Analytics, Cloudflare or WordPress. Redirect passes through browser. Members can see connection labels | Removal clears secrets, attempts Google and WordPress revocation. Zone token remains at Cloudflare | Check scope, failed revocation and removal in connection tests |
| Changes, permissions, hosted content, DNS and published pages | Members approve work according to role. WordPress and public readers receive published content. Cloudflare serves hosted pages. IndexNow gets the hostname and URL on publication and withdrawal | Location deletion removes local history and pages. Hosted caches can last five minutes. External posts and DNS need separate removal | Inspect IndexNow request fixtures, exercise hosted pages and WordPress removal, inspect Pages cache headers |
| Referral, crawler and Analytics totals | Browser, Pages Worker, Cloudflare zone and Google reports supply paths and sources for location counts | Location deletion removes counts. Request logs are separate | Compare script requests in visits journey with database totals and Analytics fixtures |
| Forwarded messages and stored contacts | Cloudflare routes full mail. Worker rejects before parsing. Only worker reads stored customer email, members and operator see mask and day, sender address visible | Held seven days. Deleted with its mask once the request is sent, declined or lapses. Failed or never asked, after job week. Disable or a suspension clears contacts. Delete location for sender records | Check receipts, customer contact grants, contact deletion and account export tests |
| Address typed for a simulated review request | Held for the worker, which reads it once at the winning handoff. Never shown to members or the operator | Within 15 minutes of the last permitted attempt if unverified, which is never after local midnight. On acceptance, cancellation, expiry, disablement or a suspension if verified | Run the review address deletion and contact schedule tests, then check the action history and account export |
| Repeat checks, opt-outs, hard bounces and complaints for review requests | Signed links and Resend delivery events record stops by keyed fingerprint | Organization deletion clears repeat and organization opt-out keys. Verified sample business stops and global stops survive. Only the customer's resubscription lifts a business stop. The sweep deletes verification receipts after 32 days | Exercise cancellation, opt-outs and repeated delivery events, then delete and recreate the sample account |
| Sample privacy requests and resubscriptions: business key, mailbox fingerprint, kind, correction subject, wording version and dates, and each request's deadlines, jurisdiction, steps and outcome | The verified mailbox through the simulated privacy center. The operator sees a request without its mailbox, and an owner only one that needs their help. No direct table access or account export | Survives account closure. Proposed three years from receipt, then the sweep. Which receipts and invitations a request was about go 60 days after it closes, or later while a suspected breach is still to be assessed. A documented hold can keep a resubscription | File each kind, try a different mailbox and business, delete the location and run cleanup before and after expiry |
| Optional attribution and link usage | Review destination gets onward visit. Members see monthly totals, operator sees deployment counts | Location totals cascade, deployment counts have no known expiry | Check found answer deduplication and deletion in database |
| Closure, usage and operator history | Worker uses notification addresses and owner fingerprint. Operator sees usage and plan history | Clear addresses on completion, purge finished closings after 30 days. Usage and change records lose organization links and have no scheduled expiry | Run closing and store tests and inspect foreign keys and cleanup schedule |

**Copies outside the active database.** Deleting a row does not reach these. The periods are the
vendors' published ones, read on 2026-12-22. The owner confirms the project's own settings.

| Copy | What it can hold | How long |
| --- | --- | --- |
| Supabase database backups | Any row there when the backup was taken, a customer's address included | Daily backups are kept 7 days on Pro, 14 on Team and up to 30 on Enterprise. Point-in-time recovery reaches back as far as was bought ([Supabase](https://supabase.com/docs/guides/platform/backups)) |
| Resend | The address and text of an email it sent. No review request is sent today | Its [webhook guide](https://resend.com/docs/dashboard/webhooks/how-to-store-webhooks-data) says 30 days, and its [metrics reference](https://resend.com/docs/api-reference/emails/get-metrics) says it depends on the plan. Settle it with Resend before live delivery |
| Cloudflare Workers Logs | Counts, action IDs, the reference of a privacy request with a suspected breach, and the reference, kind and reach of a review request incident. The worker logs no customer address | 7 days on Workers Paid, 3 on Free ([Cloudflare](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)) |
| Cloudflare Queues, the dead-letter queue included | IDs and keyed fingerprints | 4 days unless configured otherwise ([Cloudflare](https://developers.cloudflare.com/queues/configuration/dead-letter-queues/)) |

A restored backup brings deleted addresses and withdrawn consent back, so nothing runs against it
until `end_reviews_after_restore()` has
([ADR 0040](adr/0040-a-restore-ends-what-a-customer-may-have-withdrawn.md)). That also suspends
review requests everywhere until the operator lifts it. The steps are in the private companion.

## Downloading everything

An owner can download organization records before closure (`GET /api/organizations/:organizationId/export`).
The route asks the store for `exportOrganization`, which calls the database function
`export_organization()`. It answers only an owner of the organization and returns null for anyone
else, an admin, a member and the operator included, so the route answers 403 `owners_only`. It is
`security definer` and executable by `authenticated` only, and it is the one place that reads a
whole organization through the caller's own token. It returns one `jsonb` value, so the database's
API cap of 1,000 rows never cuts a list short, however long one is.

`apps/api/src/export.ts` parses that value through `AccountExportSchema` (`version` 1; each list's
rows are the wire types the app is sent, except that a location has no `next_scan_at`, which is
worked out when it is read and not held) and writes the ZIP with `fflate`: a `README.txt`,
`everything.json`, and one CSV for each list. A list with nothing in it still names its columns.
A cell a spreadsheet would run as a formula is prefixed with an apostrophe. The response is
`application/zip`, an attachment, and `Cache-Control: private, no-store`.

It holds no sign-in (`connection_secrets` is not read), no row of the operator's record of changes
(`operator_actions`), nothing about what the providers were paid (`provider_usage`), and no customer
contact, receipt sender or dropped receipt
(`docs/adr/0031-a-customer-contact-is-read-only-by-the-worker.md`). It does hold each suspension of
the organization's own review requests with its owners' appeals, but not who decided them. The web
app's Account settings shows the owner a "Your data" card with the button.

## Closing an account

An owner can close the account from Account settings (`POST /api/organizations/:organizationId/close`,
the decision in `docs/adr/0020-the-worker-closes-an-account.md`). The route calls the store's
`requestClosing`, which calls `request_closing()`. That function answers an owner of the
organization and nobody else, and refuses the operator, a test account and a test organization
(`not_closable`); the owner must type the organization's name (`name_mismatch`). It sets
`organizations.closing_at`, marks every connection for removal with the reason `closing`, and writes
a row in `closings`. The route then queues `{ closing_id, step: "close" }` and answers 202.

From `closing_at`, `is_org_member()`, `has_org_role()`, `can_access_location()` and
`can_access_scan()` answer no, so the members can neither read nor change anything, and
`organization_held()` is true. `billing_state()` and `choose_assistants()` no longer answer its
owner, so no checkout starts for it. `locations_due_for_scan` skips the organization,
`claim_draft()` refuses it, the owner and manager addresses the worker emails are empty for it, and
the fifteen-minute sweep of stalled removals leaves its connections to the closing.

`closeAccount` (`apps/api/src/closing.ts`) runs from the queue consumer. It first takes the closing
(`claim_closing()`), so a retry and the sweep never run it at once, and lets go of it when a try
fails. It goes in an order where each step is written on the closing and can be run again: cancel the subscription at Stripe at once
(`Payments.cancelNow`, nothing prorated or refunded); remove each connection through
`removeConnection`, which a site that cannot be reached, or Google where it cannot be asked, leaves
with its access standing, named in the email, while an answer subdomain holds the closing until Cloudflare has let it go and sends no
email of its own for the reason `closing`; delete the organization (`deleteClosedOrganization`,
every table under it cascades; `created_by` is set to null); delete the owner's sign-in
(`deleteAccount`, with the secret key); and send one email to the owner, and a note to the other
members, each written down as sent so neither goes twice. A failed step is asked for again after 300 seconds. Every 15 minutes the schedule queues again
a closing asked for more than 15 minutes ago and not finished (`requeueStalledClosings`).

`closings` has no foreign key to the organization or the owner, row-level security on and no policy
or grant, so no API role reads it. Until `finishClosing` it holds the addresses and notes the email
needs and whose organization it was; after, those are cleared and it keeps a SHA-256 of the owner's trimmed, lower-cased address
(`email_fingerprint()`) and the day. For thirty days `create_organization()` starts an organization
made from that address with its free first scan used. The daily run then forgets the row
(`dropFinishedClosings`). What the owner added to a WordPress site stays. A Cloudflare token is
deleted here and stays at Cloudflare, and the closing email does not ask the owner to delete it.

## Wire types

`packages/shared/src/schemas.ts` is the single definition of every payload. The API validates
input against it and parses database rows through it; the web client parses every response
through it. Field names stay snake_case from Postgres to React so there is no mapping layer to
drift.

Input checks live there too (`packages/shared/src/inputs.ts`): a phone number is stored in E.164
form, read in the location's own country; a website gets `https://` if typed without a scheme and
must be a public web address; the postal code is exact for US and CA and loosely shaped elsewhere;
a time zone must be an IANA name the runtime knows, and is kept as the runtime spells it
(`normalizeTimeZone`), where the database checks only the shape of a name. The edit form fills an
empty time zone in from the member's browser, kept only if they save it, and leaves it empty in the
operator's read-only view.
The web app runs the same checks beside each field. Stored rows are not rewritten, so one that no
longer validates is corrected the next time its Settings are saved.

A plan's and an organization's allowances are a record by kind (`AllowancesSchema`). The kinds
this build knows are listed, with the words the pages use, in `ALLOWANCE_KINDS`
(`packages/shared/src/allowances.ts`); the database lists the same keys in `allowance_kinds`, and
a test in `packages/db` holds the two equal. A kind is added to both in one change, and the
migration is applied before the Worker that knows the kind is deployed, so for a while the Worker
knows fewer kinds than the database. Such a Worker keeps the kind it does not know. The schema
keeps it as it came, the operator's forms neither show nor send it, and
`PUT /api/operator/plans/:key` and `PUT /api/operator/organizations/:organizationId/limits` put it
back from the stored set (`unknownAllowances`) before saving. Without that, the next save would
drop it.

## Limits to design around

- **Each provider call is a subrequest**, and a scan makes (queries x surfaces) of them in one
  invocation (a Google keyword is three calls, not four, since the organic results and the AI
  Overview share one, and a scan that has to find a location's point adds one or two lookups), plus
  up to fifteen site requests for the on-page check and up to thirty for the cited-page check
  (both counted by a budget, `robots.txt` and redirects included) unless it serves sample data.
  Workers cap subrequests and CPU time per invocation, and the caps differ by plan. Check the current numbers before raising the queries allowed per
  location. If a scan outgrows one invocation, queue one message per check instead of one per
  scan. A Cloudflare connection's sync is one invocation too: a request for each page of zones (up
  to twenty), and for each matched location one for the zone's limits and one for each day read,
  up to thirty on a first read of a zone that keeps that long. So is a Google Analytics connection's:
  one for the access token, one for each page of account summaries (up to five), one for each
  property's streams (up to a hundred), and for each matched property a report of up to ten pages.
- **Queue delivery is at-least-once.** `runScan` is written to be safe to repeat.
- **The cron queues at most 100 locations per run** (one `sendBatch`). They sort oldest-first, so
  none starve, but a daily cron cannot keep up with more than 100 daily locations. Run it more
  often or page through the due list before that matters. A location's `next_scan_at` assumes
  each run takes every location due, so when more than 100 are due, those left over are scanned a
  day or more after the run they show.
- **The database's API answers a request with at most 1,000 rows and says nothing when it leaves
  the rest out** (`max_rows` in `supabase/config.toml`, and the hosted default). A list read in one
  request is right until it is long and then short, with no error. So every list in the Supabase
  store that reaches across organizations and is used whole goes through `every` (`readEvery` in
  `apps/api/src/store/paging.ts`), and so do a location's recent results (`listRecentResults`),
  which over the two windows the location route reads pass 1,000 rows for a location with many
  prompts. The first page asks for the exact count, each next page starts
  after the rows that actually came, so a server that answers with fewer than a page loses nothing,
  and it stops at the counted number or at an empty page. A page that fails fails the read: no part
  of a list is handed back as if it were the list. Each list is asked for in an order no two rows
  share, and oldest first wherever its rows have a time they were made, so a row made meanwhile
  lands past the end. The scans, audits and accounts are handed back newest first, so they are
  reversed after they are read. Three lists are ordered by a key instead: the notices of an
  announcement, by organization, and the usage added up by month, which have no such time, and a
  location's results, by id, since every one comes from a scan already finished. The pages are
  separate requests, not one snapshot, so a row made meanwhile can be read twice there, and in any list a
  row that leaves it meanwhile (an action told, say) moves the rows after it up one, so one of them
  can be missed until the next read.
  Each page is also a subrequest of the invocation that reads it (see the first limit above).
  What is left in one request is a list of one organization or one location, which its plan
  bounds, and the work lists the schedule reads again at its next run (the stalled actions and
  drafts, the connections' lists): a cut there delays the rest to the next run, for as long as the
  work done leaves the list. Two lists of a location are not bounded under 1,000 by its plan: its
  results over two windows, read a page at a time as above, and its visits, which can be 255 rows
  a day and are kept. The visits are never read row by row. They are added
  up in the database, by `location_visits()`, which answers a day's count for each assistant, ten
  pages and one more number, so what the API returns is short however many rows were added up (see
  "Visits from assistants"). A location's site fetches are read the same way, added up by
  `location_site_fetches()` (see "Fetches of a business's own site"), and its sessions from Google
  Analytics by `location_analytics_visits()`.

## Known gaps

- A manual scan whose queue send fails leaves a `queued` row with no message behind it. The
  sweep fails it within about 45 minutes, and until then the location cannot be scanned again.
  A signed-in user cannot update a scan, so the request that hit the failure cannot clear it.
- On a Supabase project that still signs tokens with a legacy shared secret, `getClaims` asks the
  Auth server on every request. Use asymmetric signing keys.
- Allowances limit little yet. Nine kinds of allowance exist (`ALLOWANCE_KINDS` and
  `allowance_kinds`): `drafts` and `review_requests`, counted, and `visits`, `wordpress`,
  `hosted_pages`, `stronger_models`, `google_results`, `standing_permission` and `fetches`, included
  or not.
  Every paid plan includes `drafts` and `visits`, Pro and Enterprise include `wordpress`,
  `hosted_pages` and `standing_permission`, no plan includes `fetches` or `review_requests` until
  the operator puts it on one, and the free plan includes none. A verified sample invitation
  uses one `review_requests` unit only on timely confirmation of delivery. Legacy receipt
  simulations take a unit when carried out. A test organization is
  given every kind, so its drafts are counted and its visits and WordPress connection are included,
  but it is refused an answer subdomain, whose pages would go out under a real domain, and is
  offered no Cloudflare or Google Analytics connection, its fetches and sessions being made up. The
  `wordpress`, `hosted_pages`, `cloudflare`, `google_analytics` and `review_requests` kinds of connection name an allowance, and the kinds of action
  that go through the first two take from those two, which are included without a number; so a number
  for any kind but `drafts` and `review_requests` would be stored, shown and lowered by announcement, but no work would
  stop at it or be counted against it. What an allowance can stop is a kind of connection that
  needs it (see "Connections"), a kind of action that takes from it (see "Actions"), standing
  permission (see "Actions"), a draft (see "Drafts") and counting a visit (see "Visits from
  assistants") ([#133](https://github.com/jwh3times/Nearcited/issues/133)).
- A fingerprint asked is kept as long as its
  organization, though only one asked within twelve months stops a request. Whether a business's list of customers is confidential is read from the words of its location's category alone: one whose category names it otherwise is let through
  on the owner's word, and one whose category only looks like one (a massage therapist, a
  veterinary clinic) is refused.
- A real draft is written only where the private tuning has instructions for its kind, and it
  needs them before a deployment writes one, or offers a task one (see "Tuning" and "Drafts"). What a real draft costs has
  been measured only in a trial, whose readings are kept privately: a draft's use is recorded, so
  the figure can be read from `provider_usage` once real drafts are written, and a month given back does not return what a failed write cost, so a
  writer that keeps failing the check is paid for twice an ask and shows only in the operator's
  spend. Three kinds of draft exist: the note to the author of a page, the description for a
  listing and the copy for a page on the business's own site. Only a connected WordPress site has
  that page published for it, on approval; the owner of any other does it and says where it is. The check on what a draft states
  reads characters and not meaning.
- A listing is kept as a member gave it, and only its form is checked: an address on the right
  site that leads to no page, or to another business's, is kept, because nothing opens it (see
  "Tasks"). A review-form link is made from the listing's address by a shape read once on the
  site's pages. If a site changes how its form is addressed the link breaks, and nothing notices
  until somebody reads the site again. The same is true of Google's link, which is believed as it is
  pasted, and of the steps an owner is shown for finding it: they name what Google's help names
  today (Business Profile, Read Reviews, Get more reviews, Copy), so if Google renames any of them
  the steps go stale until somebody reads its help again. Its help does not show what the link looks
  like, so what is taken for one is where accounts of it put it.
- Nothing seals the sign-ins again under a new `CONNECTIONS_KEY`. Changing or losing the key makes
  every sign-in kept unreadable and its owner has to connect again; a sync of one changes nothing,
  and a removal still finishes but cannot take the access back at the outside service (see
  "Connections").
- A match whose choice a later sync no longer finds is kept as it was: the account may have lost
  the thing, or its access to it. The Connections page names it "no longer found" so its owner can
  choose again. The sample kind of action acts through a match and does not check that the choice
  is still there; `wordpress_details` reads the site's front page afresh each time.
- A WordPress connection is read, and what is written through it is the business details block on
  a home page that is a page (`wordpress_details`) and a new page for a page task
  (`wordpress_page`); nothing else is published to the site. A page is proposed only where nothing
  is at its address, so a title whose address is taken gets no proposal until the copy changes or
  the page there is gone. A page stays the product's while its words start with the copy's, so what
  an owner adds after the copy does not make it theirs.
  A site whose front page shows the latest posts, or whose account cannot add scripts, is offered
  nothing. A page builder such as Elementor or a caching plugin may keep the block from showing,
  which the Website tab says when a scan since did not find it. The check that a site offers application passwords reads
  its REST index, so a site that hides the index or a firewall that blocks the Worker reads as
  `not_wordpress` or `unreachable`. A password the owner revokes in WordPress is found at the next
  sync, which breaks the connection as `refused`; there is no signing in again, so it is removed
  and made again. A site is matched only to the location it was connected from.
- The `structured_data` check passes for a block that names the business and gives an address, and
  compares nothing else in it, so a phone number or street address that differs from what is on
  file passes. Opening hours are not held, so the block has none.
- The real kinds of action, `wordpress_details`, `wordpress_page` and `hosted_page`, take from an allowance that
  counts nothing, and nothing limits how long what they replaced is kept. A kind that counts, or that has a limit, has not
  been made yet. A take-back is refused once a later action on the same subject has changed what
  the first left, and once the first's `seen` was dropped.
- Fetches of a hosted page are counted from the user agent alone. Anyone can send one, so the count
  can be padded; the ceiling in `record_page_fetch()` bounds what one page and fetcher can add in
  a day, and nothing is worked out from it. A fetcher that names itself with another word, or none,
  is not counted, and the list was read from the fetchers' published names, so one that is renamed
  counts nothing until the list is changed. The page task shows the last thirty days only. The same
  holds for fetches of a business's own site, which Cloudflare also only estimates on a busy zone.
- Fetches of a business's own site are read only from a Cloudflare zone, so a site served elsewhere
  has none counted; there is no plugin, log or builder source. Only the website's host with and
  without `www.` is read: a page on another host of the zone, or a location whose website is in a
  zone matched to another location with a different website, is counted nowhere. A zone's first
  read reaches back only as far as its plan keeps request figures, about a week on Cloudflare's Free
  and Pro plans, and a token that loses a permission is found only at the next daily read. A
  refused token is not tried again: the owner removes the connection and connects a new token.
  Removing it, or closing the account, leaves the token at Cloudflare for its owner to delete.
- Sessions from Google Analytics have been read only from responses written from Google's
  documentation: nothing has been read from a real property. The sign-in screen has not been through
  Google's review ([#145](https://github.com/jwh3times/Nearcited/issues/145)), and until it has,
  people see a warning and at most 100 can connect.
- A Google Analytics report is not split by host, so a property that measures two websites counts
  them together, and a day is a day in the property's own time zone, not UTC as the line's is; the
  card says both. A sign-in that reaches more than a hundred properties has the rest left out of the
  sync. A property is matched only by the worker, and a location whose website another location's
  property measures is shown no counts of its own. A refused sign-in is not tried again: the owner
  removes the connection and signs in again. Google's notes on revoking suggest that taking back one
  sign-in may take back the same person's others to this project, which nobody has tried.
- An answer subdomain whose plan stops including `hosted_pages` is paused, then redirected, then
  removed, and its owners are emailed once to delete the record when it is removed. A name whose record is proxied by Cloudflare
  hides where it points, so it is not registered until the owner turns the proxy off. The name is
  looked up through one resolver, `cloudflare-dns.com`.
- What each assistant's visits carry (`ASSISTANT_REFERRERS`) was read on 2026-10-13 from published
  accounts of what each assistant sends. Nobody followed a link out of each one to see, so a host
  or tag that is wrong counts nothing and says nothing.
- The count of visits leaves out what cannot be told from something else. Google's AI Overviews and
  AI Mode, and Copilot inside Bing, arrive as a search does and are not counted. Neither is a
  visit from an app that sends no site and no tag, or one from a browser that blocks the script.
  It is a floor, and the card says so under the counts (see "Visits from assistants").
- The count of visits can be padded by anyone who reads the site key, which is in the site's
  source. An owner or admin can replace the key (`replace_site_key()`), but only they decide to,
  and nothing notices a padded count. The ceilings in `record_visit()` bound what one key can
  write, and nothing is worked out from the count. The card says it can be padded, beside the
  counts.
- The card shows the last thirty days of visits and no more. Older counts are kept with their
  location and shown nowhere: the route asks `location_visits()` for thirty days
  (`VISITS_SHOWN_DAYS`), though the function takes up to 366, and no page asks for a longer run.
- The days in the counts are days in UTC, as the database keeps them: the counts do not read the
  time zone a location may hold. A visit late in a local evening may be counted on the next day,
  and the card says a day is a day in UTC.
- On sample data what the line reported is empty until a line really reports. None of it is
  generated for a deployment in mock mode or for a test organization, so those counts are only what
  a line on a real site reports to that deployment. The Google Analytics section beside them is made
  up, and says so (see "Sessions from assistants, read from Google Analytics").
- Where the line goes in WordPress, Wix, Squarespace and Shopify is given in each builder's own
  menu names (`BUILDERS`, `apps/web/src/lib/visits.ts`), read from each builder's help pages on
  2026-10-13. A builder that renames a menu makes its line wrong, and nothing notices until
  somebody reads its help again.
- The host's request logs see the request to `POST /api/visits`, and the one for `/line.js`, like
  any other, as the privacy policy says. Nothing from them is kept with a count.

## Open product questions

These are not engineering tasks, and the code cannot answer them.

1. **Does anything the product recommends move the number?** Partly answered: every rule now
   states what a later scan must show for it to have worked, and clears itself when that happens
   (see "Where the answers come from"). Still open: whether acting on one makes it clear more
   often than doing nothing, which only real locations over time can show, and whether a higher
   score means more calls or visits. The score stays a description of visibility. Visits from an
   assistant are now counted and shown for a location whose owner has pasted the line (see "Visits
   from assistants"), but nothing compares them with how often the business is named, and a count
   that is a floor and can be padded is weak evidence either way.
2. **What is one sample worth?** Partly answered: results are now rates over the last seven
   scans (see "Rates over a window of scans"), which costs nothing extra per scan. Whether seven
   is enough is still open. Assistant answers vary run to run and by location. One call per
   check is an anecdote. Sampling enough to be credible multiplies cost per location.
3. **What does a location cost to serve?** Map pack data is bought per keyword, per location, per
   run. Price the plan from that number, not the other way round.
4. **Who buys?** Single-location owners churn and are expensive to reach. Agencies managing many
   locations are the more plausible first customer, and they will want white-label reports.
5. **The score weights are a guess** (the defaults in `packages/shared/src/tuning.ts`). Nothing ties a rank on
   any surface to calls yet, or to visits: the visits a site reports are counted and shown on the
   Website tab, not worked out with the score, and the count is a floor that can be padded.
