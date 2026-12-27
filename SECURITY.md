# Security

## Reporting a vulnerability

Report it privately through GitHub: open the repository's **Security** tab and choose
**Report a vulnerability**. Please do not open a public issue for a security problem.

Include what you did, what you expected, and what happened instead. A request you can replay
or a failing test is the most useful thing you can send.

There is no bug bounty.

## What counts most

Nearcited is multi-tenant, and tenant isolation is enforced by Postgres row-level security
(see `docs/architecture.md`). The reports that matter most are:

- Reading or changing another organization's locations, queries, scans, results or
  recommendations.
- Acting as the operator without the role. The operator may read every organization, and may
  change only an organization's limits, a plan's settings and prices, a business's verification, a
  customer's privacy request, and a review request suspension or incident, each through a function
  that records it. Without the role, each of these is a report:
  - reading another organization's rows, the `audits`, `provider_usage` or `operator_actions`
    tables, or a row from `usage_by_month()`, which adds up `provider_usage`;
  - calling `operator_accounts()`, which lists every account's email and sign-in times;
  - calling `operator_set_limits()`, `operator_set_plan()` or `operator_set_plan_prices()`;
  - announcing or calling off a price change (`operator_announce_price_change()`,
    `operator_call_off_price_change()`) or a reduction in a plan's limits
    (`operator_announce_limit_change()`, `operator_call_off_limit_change()`);
  - writing `plan_prices`, `allowance_kinds`, `price_changes`, `price_change_notices`,
    `limit_changes` or `limit_change_notices`;
  - making an audit through `operator_create_audit()`.
- Changing what an organization's plan allows from a member's request: calling `apply_plan()`,
  `fit_to_plan()` or `fit_connections_to_plan()`, or writing a limit, `allowances`, `plan_key`,
  `paused_by_plan` or `set_aside_by_plan` directly.
- Using up or clearing an organization's allowance: writing `allowance_use` as a signed-in user, or
  calling `claim_allowance()`, `release_allowance()` or `allowance_has_room()` as anyone but the
  worker. Also getting an action of a counted kind proposed, approved or carried out past the
  month's number, or a draft asked for or written past it.
- Reading a connection's sign-in, sealed or not, by any path: `connection_secrets` has no policy
  and no grant for any API role, the operator included, and no route, response or log line carries
  a sign-in. The same goes for the `CONNECTIONS_KEY` that seals it.
- Connecting, matching or removing an account as anyone but the organization's owner or an admin:
  calling `create_connection()`, `match_connection_location()`,
  `unmatch_connection_location()` or `request_connection_removal()` for an organization the caller
  is not an owner or admin of, matching a location of another organization, or writing
  `connections` or `connection_locations` directly, or reading or writing
  `connection_kind_allowances`, which no API role reaches. Also calling
  `finish_connection_removal()`, which deletes a sign-in, `expire_paused_connections()`, which
  starts removing them, or `record_connection_sync()`, `record_connection_failure()` or
  `connections_due_for_sync()`, as anyone but the worker.
- Connecting a WordPress site as anyone but an owner or an admin of the location's organization,
  through `POST /api/locations/:locationId/wordpress` or `create_connection()` with a
  `from_location`: a plain member, the operator and a caller who is not signed in must get
  nothing, and a `from_location` that is not a location of the same organization must make no
  connection. `POST /api/locations/:locationId/wordpress/check` is held to the same callers.
  Also the application password WordPress hands back appearing in any response, log line or
  stored place but the sealed sign-in, sent anywhere but over https to the site's own host, or
  sent on through a redirect; and the requests made to a location's website, which must stay on
  public addresses with each redirect checked (`WORDPRESS_LOCAL_ORIGIN` is for a developer's own
  machine and is never set on a deployment).
- The return page, `/wordpress/return`: the address WordPress sends the owner back to carries a
  user name and a new application password. They must be taken off the address before the app
  draws, believed only with the state the same tab kept, posted once, and never sent on in a
  `Referer` (the page is served with `Referrer-Policy: no-referrer`). Getting the product to
  connect a site on a forged return is a report.
- Answering an action as anyone but a member of its location's organization: calling
  `approve_action()`, `approve_review_requests()`, `decline_action()`, `retry_action()` or
  `take_back_action()` for a location
  the caller is not a member of, the operator included, or writing `actions` directly.
- Proposing or carrying out an action as anyone but the worker: calling `propose_action()`,
  `claim_action()`, `finish_action()`, `lapse_actions()` or `drop_expired_seen()`, or getting a
  request to propose one, carry one out or write through a connection. Also reading or writing
  `sample_listings` or `action_kind_terms`, which no API role reaches.
- Raising or clearing an alert as anyone but the worker, or dismissing one as anyone but a member
  of its location's organization: writing `alerts` directly, calling `complete_scan()`, or calling
  `dismiss_alert()` for a location the caller is not a member of, the operator included. Also
  calling `seen_before()`, which returns what any location's earlier scans named and cited, as
  anyone but the worker.
- Asking for a draft as anyone but a member of its location's organization, or writing one as
  anyone but the worker: calling `ask_draft()` for a location the caller is not a member of, the
  operator included, writing `drafts` directly, or calling `claim_draft()` or `finish_draft()` as
  anyone but the worker. Also getting a request to write a draft, or to decide what one is written
  from.
- Giving a location's listing on a site, or taking it away, as anyone but a member of the
  location's organization: calling `set_listing()` or `remove_listing()` for a location the caller
  is not a member of, the operator included, or writing `listings` directly. Also getting one kept
  that is not an address over https, or getting the product to open one.
- Giving the address of a page task's page, or taking it away, as anyone but a member of the
  location's organization: calling `set_prompt_page()` or `remove_prompt_page()` for a location the
  caller is not a member of, the operator included, or for a task that is not a page task, or
  writing `prompt_pages` directly. Also getting one kept that is not an address over https, or
  getting the product to open one.
- Changing a business's site beyond the block the product marked as its own: an action that edits,
  removes or reads past the `<!-- nearcited:details -->` block, or that writes to a page when the
  block on it is no longer what the member was shown. Also getting text of a member's or a
  caller's choosing into that block: approving with a `text` for a kind that is approved as
  proposed (`not_editable`), or having `carryOutAction` write an `approved_text` for one.
- Getting markup onto a business's site through a page's copy: a published page whose content is
  anything but blocks of text with every character escaped (`pageBlocks`), so that a heading or
  paragraph, however a model or a member wrote it, becomes a tag, script or shortcode. Also
  publishing over a page the owner has at that address (`current` must find nothing, or a page
  that still starts with the copy), deleting rather than trashing a page taken back, or keeping a
  published page's link as anyone but the Worker (`keep_published_page()`).
- Taking back what an action did, or keeping what it replaced past its day: clearing a task an
  action marked done, or writing `recommendations.acted_by_action`, as a signed-in user; or finding
  a copy of what an action replaced anywhere but `seen`, which `drop_expired_seen()` clears once
  its `seen_until` has passed.
- Getting an action carried out for an organization that is held, or marked told when its owners
  were not: calling `organization_held()` as anyone but the worker, writing `told_at` or
  `waiting_told_at`, approving a real action where no email could tell its owners, or learning from
  `location_held()` anything about a location the caller cannot read.
- Getting `choose_assistants()` or `activate_location()` to act on an organization the caller
  does not belong to.
- Getting a second organization on one account, or deleting or moving an organization. An owner
  closes theirs only by asking, through `request_closing()`; the worker does the deleting.
- Closing an organization as anyone but its owner, or reading the `closings` table.
- Recording acceptance through `owner_terms()` for anyone but the signed-in owner or for an
  outdated version, changing the original acceptance time, or writing `terms_acceptances`
  directly. Report a signed-in user reading someone else's history unless they are the operator.
- Writing scan results, scores or recommendations as a signed-in user. Only the worker should be
  able to.
- Granting yourself a platform role, or marking an organization as a test one.
- Calling a worker-only database function through the public API.
- Getting past token verification on `/api/*`.
- Starting checkout without the current owner's dated acceptance or at a different monthly
  total from the one confirmed. Bypassing a scheduled cancellation by changing plans or
  losing the cancellation date when a price correction rewrites a pending change.
- Forging the payment webhook: getting `/api/stripe/webhook` to act on a request Stripe did not
  sign, or on a replayed or reordered one. It needs no sign-in and uses the Worker's secret key,
  so the signature is its only guard. The same applies to `claim_subscription_start()`, which only the worker may call.
- Getting a plan without paying for it, or keeping one after the subscription ended: changing an
  organization's plan, limits or allowances, or writing `subscriptions`, as a signed-in user. Checkout and
  the billing portal are for an organization's owner only.
- Lowering a paid plan's limits or allowances without the announcement: through
  `operator_set_plan()`, or by calling `apply_limit_change()` as anyone but the worker.
- Moving a subscription to a higher price without its owners having been told at least thirty
  days before.
- Counting a visit that `record_visit()` should refuse, or learning anything from `POST /api/visits`.
  The route needs no sign-in and the site key is in the site's source, so the checks inside the
  function are the only guard: a visit for a page that is not on the location's own website, for a
  plan that does not include visits, for a day other than today, past a location's day of 1,000
  visits under 50 pages, or for an assistant that is not listed. Also the route saying whether a
  key is somebody's, a table or function behind it reachable by a caller who is not signed in
  (`visits` and `visit_lines` have no grant for one; `new_site_key()`, `site_host()`,
  `counts_visits()` and `give_location_a_line()` are callable by neither `anon` nor
  `authenticated`), writing either
  table other than through `record_visit()`, `check_visit_line()` and `replace_site_key()`, or
  finding anything about a visitor kept with a count. Posting made-up visits within those bounds,
  with a key read from a site, is known: the count can be padded and nothing is worked out from it.
- Replacing a location's site key as anyone but an owner or an admin of its organization, through
  `replace_site_key()` or `POST /api/locations/:locationId/line/key`: a plain member, the operator,
  the worker, a member of another organization and a caller who is not signed in must get nothing,
  and the key must not change. Also reading a location's line, through
  `GET /api/locations/:locationId/line`, as someone who cannot read the location.
- Reading another organization's visit counts, through `location_visits()` or
  `GET /api/locations/:locationId/visits`. The function runs as the caller, so row-level security
  decides what it adds up, and it is granted to signed-in users and the service role and not to
  `anon`. A member of another organization must get nothing from it, and a caller who is not
  signed in must not be able to call it.
- Getting more out of the Pages Worker (`apps/pages`) or `hosted_page()` than a live page shows
  anyway. Both need no sign-in, and the Worker's publishable key is public, so the function is the
  only guard: it must answer null for a host that is not a live answer subdomain (unregistered,
  not yet live, released), and give nothing but the page's words and the business's name, website,
  address and phone. Also giving the Pages Worker a secret, a write or another table, anything of
  the app or its API reached through it, a page that runs a script of its own or sets a cookie, a
  word of a page written as markup instead of text, and a request for `nearcited.com` or a subdomain
  of it answered by it. `hosted_pages` must give a caller who is not signed in no row, and write
  nothing to any API role.
- Counting a page fetch that `record_page_fetch()` should refuse, or learning anything from it.
  The Pages Worker calls it with the public key, so the function is the only guard, and it
  answers nothing whatever became of the call: a fetch of a page that is not live, on a host that
  is not a live answer subdomain, by a fetcher not on the list, for a day other than today, or
  past a page's ceiling of 1,000 a day for a fetcher must not be counted. Also `hosted_page_fetches`
  giving a caller who is not signed in a row or any API role a write, a row for anything but a
  count for a page, a day and a fetcher (nothing about the visitor), and `hosted_page()` sending a
  visitor anywhere but the location's own website. Posting made-up fetches within those bounds is
  known: anyone can claim to be a fetcher, and nothing is worked out from the count.
- Fetches of a business's own site, read from its Cloudflare zone: a Cloudflare token appearing in
  any response, log line or stored place but the sealed sign-in, or sent anywhere but Cloudflare's
  API or on through a redirect; calling `match_cloudflare_zones()` or `record_site_fetches()` as
  anyone but the worker, matching a zone to a location by hand, or a zone's counts kept for a
  location of another organization or a host other than the location's website; writing
  `site_fetches` other than through `record_site_fetches()`, or a row in it that is anything but a
  count for a day, a location, a known fetcher and a page; and reading another organization's
  counts through `location_site_fetches()` or `GET /api/locations/:locationId/fetches`, or any of
  them as a caller who is not signed in.
- Sessions from assistants, read from Google Analytics: a Google refresh or access token, or the
  client secret, appearing in any response, log line or stored place but the sealed sign-in, or sent
  anywhere but Google or on through a redirect; a sign-in asking for more than read-only Analytics;
  a return made with a `state` made for another caller or organization, changed or out of time;
  starting or finishing a sign-in as anyone but an owner or admin of the organization; calling
  `match_analytics_properties()` or `record_analytics_visits()` as anyone but the worker, matching a
  property to a location by hand, or a property's counts kept for a location of another organization;
  writing `analytics_visits` other than through `record_analytics_visits()`, or a row in it that is
  anything but a count for a day, a location, a known assistant and a page; these counts reaching
  `visits`; and reading another organization's counts through `location_analytics_visits()` or
  `GET /api/locations/:locationId/analytics-visits`, or any of them as a caller who is not signed in.
- Review requests. Report any live setup or address replacement through the Worker's routes,
  even by a manager. Also report turning them on or replacing a location's receipt address as anyone but an
  owner or admin of the location's organization, through `turn_on_review_requests()`,
  `replace_receipt_address()` or `POST /api/locations/:locationId/review-requests` and its
  `/address`: a plain member, the operator, a member of another organization and a caller who is
  not signed in must get nothing. Also turning them on past a refusal (a plan without them, a
  location with no time zone or a confidential category, no confirmation, a site with no listing
  that gives a review form), making one through `create_connection()`, calling
  `new_receipt_address()` through the API, writing `review_request_settings` directly, reading
  another organization's review requests or their receipt address, working out or guessing a
  receipt address, and an address that was replaced or let go still belonging to a location.
- Receipts and customer contacts. The Worker's `email` handler must reject every message.
  Report any acceptance, header or body access, store access or logging of message data.
  For historical and sample contacts, report reading a customer contact's full
  address by any path but the worker's (`customer_contacts.address` is granted to no API role, the
  operator included, and no route, response, export or log line carries it); a contact kept past its
  use (at all once its request was sent, declined or lapsed or its location's review requests
  stopped, or past the week after the job otherwise), or its masked address left in an action's
  summary, a download or a notice after that; an address in `review_addresses` read by any path
  but the worker's winning handoff, or kept past its `delete_at` by more than two of the five-minute sweeps;
  calling `end_reviews_after_restore()` through the API, or `privacy_request_hold()` as anyone but
  the service role; calling `receive_receipt()`,
  `record_receipt_drop()`, `drop_expired_held_contacts()`, `drop_spent_contacts()` or `drop_review_addresses()` as anyone but
  the worker; confirming or declining a sender through `confirm_receipt_sender()`,
  `decline_receipt_sender()` or `POST /api/receipt-senders/:senderId/confirm` and `/decline` as
  anyone but an owner or admin of its organization, the operator included; writing
  `receipt_senders`, `customer_contacts` or `receipt_drops` directly; and reading another
  organization's senders, contacts or dropped receipts.
- Review request suspensions. Report an invitation, offer, approval or handoff at a suspended
  location, or one that rests on an invitation made before its reinstatement; a suspension lifted by
  anything but the operator's own step; suspending, lifting or deciding as anyone but the operator,
  other than the suspension a critical incident makes;
  reading one as anyone but the operator or an owner at a location it reaches, or appealing one as
  anyone but an owner of its organization; another account's details in a notice; an appeal's words
  in a log or `operator_actions`; and a customer's stop or privacy request refused because of one.
- Review request incidents. Report an offer or handoff at a paused location; a way to open an
  incident, and so stop other businesses' requests, without the operator role or a real fault; one
  closed, or its suspension lifted, past a step it still needs; `review_incidents` read directly;
  calling `watch_reviews()`, `contain_reviews()`, `review_incidents_alerted()` or `review_monitor()`
  as anyone but the worker, `operator_review_monitor()` or `operator_review_incident()` getting an
  answer for anyone but the operator, or `review_notices_at()` for anyone but the location's owner;
  a customer or a business named in an alert, a digest or a log line; and a way past the limits on
  new invitations.
- Business verification. Report any non-operator decision, disclosure of review evidence
  beyond an owner's own confirmed display details, unauthorized merchant acceptance,
  stale approval after expiry, identity or ownership changes, a renewal that clears a
  restriction or opt-out, or a match that discloses another
  account's records. A restriction may survive closure only under explicit retention authority.
- Transaction invitations. Report a nonmember or operator issuing a link, access to a list
  of tokens, redirection away from the saved Google form, or an invitation that collects
  customer details, grants consent or schedules delivery.
- Automated review requests. Report any delivery attempt, any proposal for a real contact,
  or a real contact marked as sent, including after a retry or a change to sample mode.
  Also report proposals by anyone but the worker, or calling `review_contacts_to_ask()`,
  `contacts_to_ask()`, `propose_review_request()`, `asking_record()`,
  `mark_asked()`, `opt_out_address()` or `stop_address()` through the API; reading or writing
  `asked_addresses`, `opted_out_addresses` or `stopped_addresses`, which no API role reaches, the
  operator included, or reading an address back from a fingerprint.
- Cancelling a pending request, opting out and provider reports. `/api/opt-out/:token/cancel`,
  `/api/opt-out/:token` and `/api/resend/webhook` require a signed link or signed provider event.
  The anonymous client also needs a separate write capability. Each of these is a
  report: forging a link to opt out, or getting an opt-out recorded for an organization or an
  address its link was not signed for; forging a report, or getting a replayed or stale one to
  stop an address; a soft bounce, or a report on an email that is not a review request, stopping
  one; a `GET` of the link recording anything; either route answering differently for an address
  that is or is not on file, or keeping or logging an address. Report a successful response
  before the stop is durable, a cancellation affecting another request, a business stop affecting
  another identity, or direct API access to `review_mail_choices`, `business_review_stops` or
  `review_stop_config`.
- Sample marketing stops. Report access to `/api/opt-out/:token/marketing` without a signed
  verification link, a GET changing a choice, or a relay failure undoing a review opt-out.
  Report live relay access, pickup or confirmation at `/api/marketing-stops` by the wrong
  merchant, exposure of mailbox data or link tokens, direct API access to `marketing_routes`
  or `marketing_stops`, or a sample handoff bypassing a compliance suspension.
- The customer privacy center. `/api/privacy-center` needs no sign-in, and a deployment only shows
  a page naming the privacy contact. Report a deployment taking an address or answering a POST
  there with anything but 404. In the simulation, report a record or a business's name shown
  before a code from the mailbox, a page that tells whether a mailbox or business is on file
  before then, another mailbox's or another business's record shown or changed, a way past the
  limits on codes, an address or fingerprint shown, kept or logged, and a resubscription that
  lifts anything but the one business's opt-out. Also report calling `privacy_center()`,
  `privacy_record()` or `privacy_attention()` as anyone but the worker, or direct API access to
  `privacy_requests`, `privacy_cases` or `privacy_case_help`.
- Working a privacy request. Report reading or stepping one as anyone but the operator, an address
  or fingerprint in what the operator or an owner is sent or in `operator_actions`, an owner shown a
  request that does not need their help or one about another business, a request closed as done
  while the address or an unsent request is still held, and an answer or appeal reachable from any
  mailbox but the one that filed the request.
- "How did you find us?" on the way to the review form. `/r/:token` needs no sign-in, so the link's
  signature is its only guard. Each of these is a report: forging a link, or getting the route to
  send a customer anywhere but the review form a link the deployment signed carries; a link that
  carries the customer's address; the page running a script, setting a cookie, loading an image or
  showing anything of a link's as markup instead of text; the route reading the database, or
  answering a link it did not sign differently by what is wrong with it; calling
  `record_found_answer()` or `record_found_opened()` through the API, or writing `found_answers`,
  `found_answered` or `found_question_counts` directly; a request's answer counted twice; reading
  `found_answered` as any API role, or `found_question_counts` as anyone but the operator; and
  reading another organization's found answers through `location_found_answers()` or
  `GET /api/locations/:locationId/found-answers`, or any of them as a caller who is not signed in.
  Tapping any answer on a link one holds is known: nothing is worked out from the answers.
- Reading a shareable audit without its link, or after it was revoked or expired; listing audits;
  or creating one. `/api/audits/:token` is the one route that gives out an organization's data
  with no sign-in, and the token in the link is the only key to it. `/api/plans` needs no sign-in
  either: it is the price list, and holds nothing that belongs to a tenant.

## Supported versions

Only the newest release. Every merge to `main` is released and deployed, so that is the current
`main` branch.
