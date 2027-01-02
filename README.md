# Nearcited

[![CI](https://github.com/jwh3times/Nearcited/actions/workflows/ci.yml/badge.svg)](https://github.com/jwh3times/Nearcited/actions/workflows/ci.yml)

Tracks whether a local business gets named when people ask an AI assistant or search Google for
what it sells, and who gets named instead.

**Status: early.** Two real providers exist: ChatGPT, through OpenAI's API with web search, and
Claude, through Anthropic's. Google's four surfaces are built, bought from DataForSEO, and checked
only for an organization whose allowances include Google results, which no plan does yet.
Perplexity and Gemini are not built, and local development runs on generated sample data. See
[What is not built](#what-is-not-built).

## Contents

- [How it works](#how-it-works)
- [Stack](#stack)
- [Layout](#layout)
- [Run it locally](#run-it-locally)
- [Configuration](#configuration)
- [Commands](#commands)
- [API](#api)
- [Data model](#data-model)
- [Tests](#tests)
- [Deploy](#deploy)
- [Repository automation](#repository-automation)
- [Private companion](#private-companion)
- [Working with coding agents](#working-with-coding-agents)
- [What is not built](#what-is-not-built)
- [Contributing and security](#contributing-and-security)
- [License](#license)

## How it works

A user signs in, creates an organization, and adds a **location**: a business at an address. For
each location they list the **queries** to track. A query is either a prompt someone would give
an AI assistant ("best emergency plumber in Asheville") or a keyword they would type into Google.

A **scan** runs every active query on every **surface** that kind of query applies to. The
surfaces are ChatGPT, Gemini, Perplexity and Claude for a prompt, and Google's map pack, organic
results, AI Overview and AI Mode for a keyword. A scan checks the Google ones only where the
organization's allowances include Google results, from the location's own point, which the Worker
finds from its address. For each one, a provider fetches what the surface returned, and shared
code decides whether the business was named, at what position, and who was named instead. The
scan then stores a 0 to 100 visibility score and a list of recommendations.

An assistant can answer the same prompt differently each time, so one answer is a sample and not
a measurement. Results are therefore shown as "named in x of y", counted over a location's last
seven successful scans, and the score and recommendations are worked out over the same window. A
Google search that showed nothing at all is kept and marked "not shown", and counts nowhere.

An assistant with web search lists the pages it read before answering. Nearcited counts those
sites over the same window: how many answers cited each one, and how many of those answers named
the business. A site that is read often in answers that never name the business becomes a
recommendation, and so does a business website that no answer cites. Each recommendation clears
by itself when a later scan shows the thing it pointed at has changed. The location page and the
shareable audit both show the table.

Each scan also reads the business's own home page the way an assistant's crawler would, without
running scripts: does it load, does `robots.txt` let the assistants' search crawlers in, is it
free of `noindex`, does it have text, does that text state the business name and city, and does
it carry structured business details that name the business. Each failed check is a recommendation
that clears when a later scan finds it fixed. Where a page has none, the location page offers a
block of them to copy into the page, built from the details on file and nothing else. An owner
marks it done once it is on the page, the next scan says whether it found it there, and the
answers that cited the business's website before the mark are set beside those since. Neither
count says the block caused a change.
The shareable audit shows the whole checklist. The fetch identifies
itself as `NearcitedBot`, with a link to the public `/bot` page, and is skipped while the deployment serves sample data.
It reads the site's `robots.txt` before the page and obeys any rules that name `NearcitedBot`: a site
that shuts it out is not read, and the check says so and reports only whether the assistants'
crawlers are let in.

A scan also reads, for up to three directory tasks left open, the page the answers cited most on
that site, and shows under the task what that page shows for the business: whether it names the
business, and whether its phone number and address match the ones on file. The same
`NearcitedBot` fetch does it and obeys the site's `robots.txt`, and what is kept is what the page
showed, never the page. It is skipped on sample data, for a test organization and for audits.

The operator has two more screens. `/operator/legal-drafts`, linked from the top of the other, shows the next privacy policy and merchant agreement, which counsel has not approved. `/operator` shows what needs attention (a failed scan, a scan stuck or
overdue, a website that cannot be read, a failed audit, an organization whose owners were not told
of an action, a location with no active prompts, an organization that pays for a stronger model the tuning has none for),
the privacy requests to work, every organization with its plan and how many of its locations are at their prompt limit, every account with how far it got (signed up, made an organization, added a location, had a scan succeed, scanned in the last week), every shareable audit, and what the deployment runs. From there the operator
can read through a customer's pages with customer editing controls hidden. In each location's
Settings the operator can record a manual business verification decision, and members see its
status without the evidence. The operator can also suspend review requests there or across the
organization. The operator page suspends them everywhere, lifts a suspension and answers appeals.
A failed safeguard suspends or pauses them on its own and emails the operator, whose page shows the
incident, the steps left to close it and the last 30 days' counts. The operator can report one too.
An owner reads on their location's page why requests are suspended, that they are paused, or that
the business makes unusually many invitations or its emails are bouncing or reported as spam.
They can appeal a suspension there, unless it covers
every business or was made against another account. A verified owner can resume automated review
setup from Settings, check the display details and Google link, accept the merchant agreement and
preview a synthetic customer journey. Each location tab reminds owners to finish setup and points
them to Settings when verification or the agreement is due for renewal within 30 days.
Even after the test, delivery stays disabled. The operator can also change the
organization's limits (locations, prompts per location, manual scans a month, days between scans) and
its allowances, one field for each kind of work a plan can include, on its plan page. A Plans
section lists each plan with its price, how many organizations and subscribers
are on it and their monthly total (Stronger included, for each location on each assistant), and edits its name, limits, allowances, emailed report and whether it is on
sale; lowering a limit or an allowance first shows how many organizations it reaches and asks to save again. A raise
reaches every organization on the plan at once. A lower limit on a plan nobody pays for is made at
once too (on the free plan each organization is emailed that day). On a plan with subscribers it
asks for a day at least thirty days out and is announced instead: the owners are emailed, reminded a
week before, and the reduction is made for the whole plan on the day. The editor shows who has and
has not been told, by organization name, and "Call off the reduction" until the day; whatever else
the save changed is made at once. A second form sets its prices, typed in dollars (including, optionally, the price of a stronger model a month for each location on each assistant),
for new subscribers; current subscribers keep the price they pay until the operator announces a
day for them ("Current subscribers": pick a day, announce, asked twice). Each subscriber's owners
are emailed, reminded a week before, and each subscription is moved to the new price at its next
renewal; the form then shows how many were told and moved, and "Call it off" until the day. The
monthly total is worked out from each plan's present price, so it overstates or understates for
subscribers still on an older one.

The location page and the audit turn all of that into an action plan, "What to do next": fix
what keeps the website from being read, get listed on the sites the assistants read without
naming the business, keep the listings that did lead to its name accurate, and see who is
recommended instead. Every step is composed by rule from the counts and checks above and says
which; none is written by a model. On the Overview tab the sites to get listed on also appear as
tasks the owner can mark done, with the answers that cited the site before beside those since. A
task that an action did the work of is marked done by that action, and a member cannot clear it.
How often a location is scanned, and on which assistants, are settings on its organization.

A task about asking customers for reviews also asks for the business's **listing** on that site:
the address of its own page there, which the owner pastes once. The page an assistant read is often
a list or somebody else's page, so the product does not guess at it, and it does not open what is
pasted: it checks only that it is a page on that site. Once a listing is kept the task gives the
link to send customers, to copy, with the listing beside it to change or remove. On a site whose
review form has an address that the site's own pages showed, which today is bbb.org and
trustpilot.com, the link goes straight to the form. On the others, Google aside, it is the listing,
and the customer finds the form from there. The listing is kept for the location, so a task that
comes back already has it. A site that does not let a business ask for reviews is never asked about.

Google is asked for something else: the **review link** Google gives a business, which its owner
copies from the business's Google profile. The task assumes the owner has not heard of it, and says
where it is in Google's own steps (on the Business Profile, Read Reviews, then Get more reviews, then
Copy), with a link to the page of Google's help that has them. What is pasted is kept as a listing is
and is what a customer is sent; nothing is built from the place ID a location holds. It must be an
address on `g.page` or on `google.com`, not a front page, not a Google search address and not a page
only the business's owner can open, and the refusal says where the link is.
The task offers a request, invitation and printable code only for direct Google forms
of the shape `https://g.page/r/…/review` or `https://search.google.com/local/writereview?placeid=…`.
For other saved Google addresses, replace the link with a direct form to see those controls.

Once the task holds the link to send, it also shows a **request to send**: a short message to copy
that thanks a customer for choosing the business, asks them to review it on the site by its name
(Google, BBB, Trustpilot and so on), and ends on the link on a line of its own. The owner sends it
themselves, by text or by email, from their own address or phone. It is composed by rule from the
business's name, the site's name and that link, and no model writes it. It asks every customer alike
for what they honestly thought, good or bad, and the task tells the owner to send it to every
customer and not only the happy ones, and to offer nothing in return. Nothing is sent from the
product, nothing is kept, and copying it does not mark the task done. A task with no link kept, or
for a site that forbids asking, shows none.

For a completed job or purchase, staff can also create a **transaction invitation** on the
Google review task. The link and QR code open a choice page. The customer can go straight
to Google. Email remains disabled. Use Next transaction for another customer.
In a test organization with a location time zone, the task also shows how many
simulated deliveries the organization can still reserve for 10 a.m. tomorrow at that
location. Owners see a notice when no places remain.

Under the request the task shows the same link as a **code to print**, a QR code a customer scans
with their phone's camera to open it. It is drawn in the browser from the link alone, which is the
site's own address, so nothing of the product's is in it and nothing is sent anywhere to make it.
"Download the code" saves it as a picture. "Print a card" opens a page with a card four inches by six
to print: the business's name, a line that asks "How did we do?" and for a review on the site, by its
name, the code, and "Point your phone's camera at the code." The owner is told to cut it out, hand
one to every customer or leave it where they pay, and to offer nothing in return for a review. The
code is black on white in either theme. Nothing is kept or counted, and neither printing nor saving
marks the task done. Wherever there is a request there is a code, so none is shown for a site with no
link kept or one that forbids asking, and a card page for such a site says there is no card to
print. The operator, reading a customer's account, sees the code and the card.

Two kinds of task can also have a **draft**, which the owner copies and sends or pastes themselves.
A task about a page somebody wrote ("Ask to be included on ...") has the note to its author. A task
about a directory, or about a review site that does not let a business ask for reviews ("Check your
listing on ...", "Claim and complete your listing on ..."), has the description its listing asks
for. A task about asking customers for reviews has none, since the product writes nothing to a
business's customers, and neither does one about a site of a kind nobody knows. A member asks for a
draft with "Write a draft", and the worker, never the page, writes it. It is written from the
location's details, the page the task is about and a few sentences in the owner's own words on what
the business does ("What we do"), which the task asks for first if the location has none; nothing
from the answers is given to it. A draft is checked by rule before it is kept: every number, web
address and email address in it must be in what it was written from, or it is written once more, and
if that fails too nothing is kept. It is labelled with who wrote it. Writing one again replaces it
and counts as another. A plan includes a number of drafts a month for each location, taken from when
the worker starts one and given back when nothing was written. A draft of any kind, a page's included, counts against
that one number. The paid plans include drafts and the free plan does not; the numbers they started
with are in `supabase/migrations/20261012180000_drafts_on_plans.sql`, and the operator can change
them. On a plan with none a task offers no draft; where one could be written, a line above the
tasks says so and, for the owner, links to the plans.

A prompt that at least four assistant answers were given to, none of which named the business, is
also a **page task** where the location has a website: a page on the business's own site that
answers the prompt in plain words, which an assistant could read for it. The Website tab lists
them under "Pages that answer your prompts" (the Overview leaves them out), and the task clears when
an answer to the prompt names the business. The task of a prompt retired or set aside is not offered, nor its page
proposed for publishing, until the prompt is restored; one already marked published stays, saying
the scans no longer ask the prompt. A page task's draft is the copy for the page, written the same way
as the others: a title, headings and paragraphs, followed by a closing line the product composes from
the location's name, address and phone number. On a location with a connected WordPress site, or a live answer subdomain, the
product proposes publishing the page, and publishes it on approval, keeping its link; otherwise the
owner copies the page, publishes it themselves, marks the task done and says where it is (an
address on the location's own site, which is kept and never opened), so the scans can count the answers that cited it beside the answers that named the
business. Nothing says the page caused a change.

On real data Claude writes the draft, through Anthropic's API with no tools: it is told what to
make by instructions that come from the private tuning, then given the details it is written from,
one to a line, with "not on file" for one the location does not hold. A build without instructions
for a kind of draft writes none on real data, as a build without the private tuning runs no live
scan, and a task of that kind is offered no draft: a task shows one only where one can be written
(on sample data any kind, and on real data a kind the build has instructions for, with
`ANTHROPIC_API_KEY` set), so nobody is shown a button that could only be refused. What each write
used is recorded for the organization, kept or not, and is in the operator's spend. A deployment in
mock mode, and a test organization, get sample text instead, generated from the same details,
labelled as that and written by no model.

The Overview tab also lists **alerts**: statements that something measured has changed in a way
an owner would want to know. There are four kinds. A drop is a prompt that named the business on
an assistant, or a keyword on a Google surface, and has stopped: none of its latest three checks
named it, and at least three of the four before them did. A first sighting is a business the
written answers (the assistants and Google's AI Overview, not a results list) begin to name, or a
site they begin to cite: at least three answers across at least two of the latest three scans, and
no written answer of any earlier scan on record. Both need seven scans on record, so a new
location is quiet until it has them. A phone number is one the written answers give for the
business that is not the one on file: the same number, in at least two of the last seven scans.
A number counts as the business's when the name written nearest before it in the answer is the
business's, and a location with no phone on file is told nothing. Like the action plan, an alert
is composed by rule, says what was counted and never what to do, and no model writes one. A drop
stays until a later scan names the business again, or its prompt is retired or set aside, or its surface is no
longer checked, and is never cleared by age. A first sighting is news, not a state: it is cleared
once seven more scans have passed, and is said once for a business or a site. A phone number is
cleared when no answer in the last seven scans gives it any more, or when it becomes the number on
file. A member can dismiss an alert, which takes it off the page; a drop is raised again only once
it has ended and begun afresh. A member who dismisses a phone number ("This number is ours") says
it is the business's own, and it is never raised again. The locations table shows how many each
location has. The organization's owners are told of a new alert once, at the head of the report a
scheduled scan emails and in its subject line, and told in one line if a drop they were told of
ends because the business is named again. An alert a member dismissed first is not sent, nothing
is sent when a first sighting or a phone number clears, and nothing is sent for a test
organization or a plan that sends no report.

From the second scored scan, the location page charts the score over time. Point, tap or use
the arrow keys to read a scan's date, score and any change of model. The same figures are
available as a table. Each cell of the results grid carries a strip
of dots, one per recent scan, showing how that prompt has moved on that assistant. The Prompts tab
opens with a tile per surface: how often it named the business over the window, how many points
that moved over the last seven scans (fewer for a new location), and on the map pack and organic
results where the business typically placed. Above them, a one-line "In short" names the surface
in each group that named it most often. The Sources tab lists the sites the answers cited, each
with its kind (a review site that lets a business ask for reviews, one that forbids asking, a
directory, an article, the business's own website, or not known), how many answers cited it and
how many of those named the business; under the table a card for each kind it shows says what
that kind means for the owner. A task names its site's kind in the same words. The Answers tab
quotes the latest scan's written answers, one per prompt or keyword on each surface (a ranking
has no words to quote), each with the business's name highlighted, a Named or Not named tag and
the pages it cited. A quote is the answer's words, a link the answer wrote shown as its words;
under it each cited site is named once, and a site cited more than once gets a numbered link to
each of its pages ("yelp.com (1, 2, 3)"). The searches Google showed nothing for are listed
apart under "Nothing shown". Chips above them filter them in the browser: All, one for each
surface the tab shows, and Named and Not named, a surface and a naming on together. Named and Not named leave out the
searches that showed nothing, which count neither way.

The Overview tab puts the score first, across the page: the score out of 100 in a ring, how many of
the answers counted named the business and what share that is, how far the score moved over the
recent scans, what it was counted over ("Last 7 scans · ChatGPT, Claude, Google", or "Latest scan"
after one), and the chart of the score over time. Under it are the alerts, the action plan, the
tasks and the other recommendations ("Also worth doing"), with three cards beside them. "Waiting
for your yes" lists the actions waiting for a member's approval and leads to the Actions tab; like
that tab, it is left out at a location where nothing was ever proposed. "Named instead" shows who
the answers named most, beside how often they named the business. "From your website" gives at
least how many visits the line on the site counted, about how many times the assistants' fetchers read the site, and how
many of the website checks passed, each only where the Website tab shows it, under the same plan
rules; it never adds the sessions read from Google Analytics. A location with no scan yet shows
"No scans yet" instead, with "Add prompts →" where it has none. A location that has been scanned
but has no prompt or keyword active, so is no longer scanned, says so above the score: scanning has
stopped, the figures are from the last scan, on its date, and stay as they are until a prompt or keyword is
added or restored. It offers "Add a prompt", which opens the Prompts tab, and, where the owner retired
a prompt or keyword, "Restore a prompt or keyword", which opens Settings. The operator reading
through the account sees the notice without those buttons. Settings lists inactive prompts
and keywords together, marking Google keywords and anything the plan set aside.

Every signed-in page has an app bar across the top, except onboarding, the invitation page and the
page that says the app could not load who is signed in, which show only the Nearcited wordmark. The
logo leads to all locations. The location
switcher names the open location, with its place and where it sits in the list ("2 of 4"), and
reads All locations and the organization anywhere else; it opens a list of every location with its
latest score, whether it is paused and how many actions wait there, with All locations and
"+ Add location". Beside it are links to All locations, with how many locations are in use of how
many the plan allows, to Connections (below) and, for the operator, to the operator view. The
account menu holds the email, the role and organization, Account settings, Plans and pricing, the
theme, the policy links and Sign out. The theme is Device, Light or Dark: Device, the default,
keeps nothing and follows the device, changing when it does; Light or Dark is kept in the browser.
At phone width the bar folds behind a Menu button. The locations page is a table of score, change, rate per assistant, top competitor and next step,
built from each location's own endpoints; a location the plan has paused says so in its row, "Not
scanned while paused", above its next step. Under each name, before the date of its last scan, a
row says "paused by your plan", or "nothing to scan" for a location no scheduled run would scan
for another reason, such as having no prompt or keyword active. Above the table three tiles count across every
location, each showing "—" until all it adds up has loaded: Waiting for your yes (the actions the
switcher counts) and Alerts (the current alerts each row counts), each with at how many locations
when there is more than one, and Next scan, the day of the earliest scheduled run (Today,
Tomorrow, a weekday within six days, or a date, where the viewer is) with how many of the
locations it takes and how often they are scanned. With no locations there are no tiles. The
location page has tabs (Overview, Actions once the
location has one, Prompts, Sources, Website, Answers, Settings) under one header they all share:
a breadcrumb back to Locations, the name, place and website, when it was last scanned, how often
it is scanned and on what (each assistant with its tier, and Google), or, while no prompt or
keyword is active, "Not being scanned: no prompt or keyword is active" in its place, and "Run
scan". While a scan
runs the header says what it is asking, the prompts asked of the assistants and, where Google is
checked, the keywords searched there, counted apart; it also says when the last scan failed or the
plan has paused the location. A tab with something to count carries the number beside its name:
Actions the actions waiting for a yes, Prompts the active prompts (keywords are not counted),
Website the site checks that failed. Ticking a step of the action plan is remembered in the browser only.
An Account settings page, linked from the account menu, renames the organization, lists its members and (for an owner) its invitations with the means to invite, send again, cancel, change a role, remove someone or leave, and shows what its
plan allows, which is not edited there, and the scans run by hand this month. On a plan that
checks one assistant the owner chooses which, and where the plan sells a stronger model the owner chooses Standard or Stronger for each assistant (a paid line of the subscription, at a price for each location paid for, changed like the plan and moving with the locations). It links to the plans, and the
owner of an organization that has been through checkout sees what is paid for (plan, locations,
when it renews), a change waiting for the end of the period with "Keep my current plan", a link to
"Change plan or locations", a "Manage billing" button (Stripe's pages, for payment method,
invoices and cancelling only), a warning while a payment is being retried or after a subscription
ended, and a thank-you on return from checkout that waits for the plan to move, and, for a subscriber not yet
moved, the new amount and from when after an announced price change. When cancellation is
scheduled, Account settings shows the end date, any intervening renewal and what happens to
the organization's data on the free plan. It hides the assistant and tier choices and "Keep
my current plan". "Manage billing" remains available. The owner also has a "Your data" card with
"Download organization data", the ZIP described under the API below, and "Close this account", which says in a dialog what goes and what stays and asks for the organization's name; the owner is then signed out and sent to `/closed`, a page readable without signing in. A new user is walked through four steps (organization, location, prompts, first scan), and nothing is created until the
last. The prompts step says how many the free plan tracks and takes them from the suggestions or in the owner's own words.
New owners accept dated terms before the first scan. After a material change, the app asks
each owner to accept again. Account settings stays open so owners can review their acceptance
history, export records, cancel or close the account. Test organizations skip the prompt.

The privacy policy (`/privacy`, with each published version at its date, such as `/privacy/2026-10-31`), the terms of
service (`/terms` and `/terms/2026-12-17`, with the previous version at `/terms/2026-10-31`), a page describing the
crawler (`/bot`), the plans (`/pricing`) and the page a customer opts out of a business's review requests on (`/opt-out/:token`, not indexed) are readable without signing in, and so are the
licence file for the packages the web app includes ([License](#license)) and `/line.js`, the
script a business pastes into its own site to count visits from assistants. A visitor who
chooses a plan signs in and is brought back to `/pricing?plan=<key>`; an owner with no
subscription reviews the monthly total, optional charges, tax, renewal, cancellation, proration
and refund terms before continuing to Stripe. Account settings shows the actual renewal or
cancellation date. A subscriber without a scheduled cancellation gets a location stepper
and a "Switch" button on every paid plan ("Update locations" on their own) and a confirm step that
says what is charged today or when the change takes effect, and the free plan offers "Cancel
subscription" (Stripe's pages). A member is told the owner decides. An upgrade is made at Stripe
at once and the difference charged; a downgrade waits for the end of the paid period.

A **connection** is an organization's standing sign-in to an outside account. The Connections page,
linked from the app bar once an account has been connected or one could be, lists them for anyone
in the organization; its owner or an admin connects an account and removes one, after being asked
twice. The sign-in is sealed by the Worker and nobody can read it back, the operator included.
The worker then reads what the account reaches (a profile, a site, a property), and again about
once a day. The Connections page says when, and the owner or an admin chooses which of those is each
location's; a location's Settings say which accounts it is matched to. The worker finishes removal
in the background. It deletes the stored sign-in and matches and keeps a
record of who connected the account and who removed it. An account that refuses its sign-in is
marked not working at once, and one that cannot be read three days in a row is, and is still tried
daily; the owners and admins are emailed when one breaks and once more a week later, and the
Connections page says which are not working, and its link in the app bar how many. When a plan stops including a kind of
account, the accounts of that kind are paused, and come back with the plan; after thirty days
paused one is removed, except an answer subdomain, which is removed after 120 (below). Six kinds exist. A sample account reaches three sample listings, needs no
allowance and is offered where the data is generated. A WordPress site is connected from its
location's Website tab, on a plan that includes it: the card asks the location's website whether it
is a WordPress that can hand out an application password, sends the owner to WordPress's own
"Authorize Application" screen, and on their approval keeps the password it is given, sealed, as
the sign-in. The worker's first sync reads the one site and matches it to that location. On removal
the worker tries to delete the application password at the site. If that fails, revoke it in your
WordPress profile. A third kind, an answer subdomain, has no sign-in
and needs the `hosted_pages` allowance (Pro and Enterprise). From the same tab, on a location whose
website is on file and which has no WordPress site connected, the owner or an admin picks a name,
such as `answers`, which goes in front of the website's domain, and is shown one DNS record to add
there: a CNAME to a target of that connection's own. The worker looks the name up, registers it at
Cloudflare to be served only once the record points at that target, and emails the owners once
when it is served with its certificate. It also reads the business's home page for a link to it. A
name not live within thirty days, because its record never pointed at the target or its
certificate was never issued, is let go, with an email; one whose location is deleted is removed with it. The Pages Worker (see [Deploy](#deploy)) serves a live name, and a page task's copy is published there on approval, all below. When the plan stops including hosted pages, the subdomain is paused: nothing new is published, its pages stay up for thirty days, then every address sends visitors on to the business's own website with a temporary redirect for ninety more, and then the name is removed. One paused before it ever went live is let go after thirty days instead. The owners are emailed the day the pause begins, with both days, and the card and the Connections page say them too; a page can still be taken back while the subdomain is paused. A fourth kind, a Cloudflare account, needs the `fetches` allowance, which the operator puts on a plan, and is connected by its owner or an admin on the Connections page, never on sample data or for a test organization, by pasting an API token that can only read (Zone › Zone › Read and Zone › Analytics › Read). The request does not try it: the worker's first sync, queued at once, lists the zones it reaches and matches each to the location whose website it holds (below), and a token Cloudflare refuses, or one that reaches no zone, breaks the connection. Its zones and the location each is counted for are listed on the page, and cannot be matched by hand. Removing it deletes the token here only, since a token cannot delete itself, and the owner is told to delete it at Cloudflare too. A fifth kind, a Google Analytics account, needs the `visits` allowance and this deployment's project at Google, and is connected by its owner or an admin on the Connections page, never on sample data or for a test organization, by signing in with Google for read-only Analytics. Google sends them back to a page of the app, which finishes the connection as them. The worker's first sync, queued at once, lists the properties it reaches and matches each to the location whose website one of its web streams measures (below), and a sign-in Google refuses breaks the connection. Its properties cannot be matched by hand. On removal, the worker asks Google to revoke access and deletes the stored sign-in even if that fails. Check access in your Google account. The sixth kind, review requests, is available for simulation only. A plan allowance or organization override can expose the Settings card. Live businesses see a disabled notice. Only sample deployments and test organizations can try setup, with generated receipts. The Worker refuses every forwarded receipt. Beyond that, nothing is read from an account but a Cloudflare zone's request counts and a Google Analytics property's sessions from assistants, and the
only things done through one are the sample action, on a WordPress site adding the business
details to the home page and publishing a page's copy as a new page, on an answer subdomain publishing a page's copy there, and simulating review requests (see [What is not built](#what-is-not-built)).

An **action** is one thing the product does outside itself for a location, and nothing is done until
a member of the organization says yes. After the worker reads a connected account, it proposes what
it could do for each location matched to it, composed by rule, saying what is there now and what it
would put there. A location that has an action gets an Actions tab, and the location switcher says how
many are waiting at each location. A member approves a proposal, with its text changed or not, or declines it
with a reason. The worker, never the page, then carries it out: it reads what is there first, and
writes nothing if it is already so or has changed since the member was shown it. A try that fails is
made again in ten minutes, three times in all; then the action is marked failed and a member can ask
again. What an action replaced is kept only as long as it may be, and then dropped, and the record
says so; a proposal still waiting on it lapses. An action of a kind that a plan counts takes one
from the month's allowance when it is carried out and gives it back if the thing was not done, and
a yes is refused while the month has none. A proposal nobody answers lapses after fourteen days, except a review request: a verified invitation lapses at 10 a.m. the next morning and one from a generated receipt at 10 a.m. seven days after the job, both in the location's time zone. On a plan that includes it, an owner or admin who has seen three actions of one kind approved as proposed, carried out and not taken back can give standing permission for that kind, for every location: from then on a new proposal of the kind is approved as it is made, and the owners are told in the daily email what was done under it. It is checked again when the action is carried out, so switching it off, a member taking back something done under it, or the plan no longer including it puts back to waiting what it approved and is not under way. A proposal marked to always ask never goes under it. Once a day the organization's owners
are emailed what was carried out, with who approved each, and what is newly waiting for a yes; if
one goes 36 hours untold, nothing more is carried out for the organization until they are, and the
operator is shown it. Where outgoing email is not set up, a real action cannot be approved. There
are five kinds. A sample one sets the opening line of a made-up listing. A WordPress one adds the
business's details, as a marked block of structured data, to the home page of a connected WordPress
site when that page is a page and the account may add scripts, or updates the block when it
differs. It changes only that block, is approved as it is proposed, and is carried out only if the
block on the page is still what the member was shown. A member can take a done action back from
the Actions tab, which removes the block or puts back what it replaced, unless a later action has
changed it since. The other two publish a page task's copy, as a new page on a connected WordPress site or on the location's live answer subdomain, which the product serves itself: the copy is proposed once it is written, a member may change it before approving, and the page goes up only if nothing else is at its address. Taking it back removes it from WordPress, or makes its address on the subdomain answer that it is gone. When the Pages Worker answers a live page to a fetcher it knows, it counts the fetch. The known ones are the assistants' (GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-SearchBot, Claude-User, PerplexityBot and Perplexity-User) and two search engines' (Googlebot and Bingbot), each recognised by a word in its user agent. The page task shows, for the last 30 days, which of them fetched the page and how often, the assistants' and the search engines' apart. Anyone can send a user agent, so the count can be padded: it shows the page is being read, not who read it, and nothing is worked out from it. Publishing or taking back a page on a subdomain also tells IndexNow, and through it Bing, unless the data is generated. Direct review links and printable codes remain available. The fifth action, a review request, runs only as a simulation. Pending real requests cannot send, even after approval or retry. Opening `/opt-out/:token` requires no sign-in and changes nothing. A sample verification link lets the customer cancel just that request or stop requests from every location of the verified business. Older links stop requests across the organization. A mail client's one-click unsubscribe applies the corresponding stop. A hard bounce or complaint reported by Resend stops requests from every organization. The API saves each stop using a keyed address fingerprint before confirming success. Nothing is sent for a test organization, a made-up contact or on sample data. The daily email gives review requests one line for each location, with how many were sent and how many wait. A contact is deleted as its request is sent, declined or lapses, and one whose request failed or was never made once the week after the job is over. Turning review requests off, a plan that stops including them, or deleting the location deletes every contact of the location at once and lapses the requests still waiting, which then say "Not sent: review requests stopped for this location"; the fingerprints stay, so turning them on again asks nobody twice. When review requests are suspended, by the operator or by a failed safeguard, the contacts and the waiting requests go the same way, and each request says "Not sent: Nearcited suspended review requests" with the day. Lifting the suspension brings none of them back.

For verified sample invitations, the Actions tab shows the deadline and remaining places for
each scheduled time. A member can exclude a request for one of four recorded reasons or
approve every eligible request at the location together. Approval closes at 10 a.m. local
time the next morning. It neither grants customer consent nor sends email.
In a simulation, the history shows whether delivery was confirmed and whether it used
a unit. An uncertain result cannot be retried. After 24 hours the reservation expires
without using a unit, even if confirmation arrives later.

In mock mode, a verification link can also offer to stop all marketing emails from a
verified sample business. Review requests stop first. The customer can check the same
link for confirmation from the business, or stop just review requests even while the
broader request is stalled. No real marketing preferences change.

The privacy center (`/api/privacy-center`) is for a customer who wants more than a link in an
email does. In a simulation, an emailed code proves they control a sample mailbox, and only
then do they see that mailbox's review requests at the one business they named. They can cancel
a request, opt out, resubscribe on a separate form, or ask for access, a correction or deletion.
They read the answer on the same page, with what was kept and how to appeal, after verifying the
mailbox again ([ADR 0041](docs/adr/0041-a-privacy-request-is-answered-where-it-was-filed.md)).
The operator works each request, with its deadlines, from Privacy requests on the operator page.
Where one can't be answered without the business, its owner sees a notice on their locations' pages.
A deployment shows a page that names the privacy contact and collects nothing.

A review request's link to the review form is the product's own, `/r/:token`, which the Worker
serves ([ADR 0033](docs/adr/0033-a-found-answer-is-counted-on-the-way-to-the-review-form.md)). The
token is signed and carries the request, the review form and the business's name, never the
customer's address. It opens a page that asks "How did you find <business>?": an AI assistant (and,
if they say, which: ChatGPT, Gemini, Perplexity, Copilot, Claude or another one), a search, someone
they know, having been before, or something else, with "Skip to the review" as large as the
answers. Every tap, the skip included, goes on to the review form. The page needs no sign-in, is
not indexed, and has no script, cookie or image and nothing of Nearcited's; a link the product did
not sign, or one cut short, opens a page saying the link is not working. The route reads nothing
and queues the worker, which counts the first answer for a request and no later one, for the
location by month (in its time zone) and answer, and keeps nothing about who answered. A location's
Website tab shows "How customers say they found you" when review requests are on, the location has
responses or a mention comparison is available. It shows six months by answer and month, lists
individual assistants and separates answers from skips. It says this is what customers tapped,
whether they then wrote a review or not, that
anyone holding a link could tap anything, and that it is kept apart from the visits from assistants
and never added to them; no score, alert, task, report or bill is worked out from it. The account's
download holds it. Only the operator can read the deployment's monthly counts of openings and
visits to the form. Simulated invitations keep taps in the sample report and out of both
deployment counts. Generated legacy requests get a made-up answer labelled as sample.
Requests an owner sends directly and the code they print keep the form's own link.

A business's own site can count the visits that arrive from an AI assistant. The owner pastes one
line into the site. It reports a visit only when the visitor came from ChatGPT, Gemini,
Perplexity, Copilot or Claude, and sends nothing at all for any other visit; it sets no cookie and
keeps nothing in the browser. What the product keeps is how many such visits a location's site had
on a day, from which assistant, on which page, and nothing about the visitor. A visit counts only
for a page on the website the location has on file, on a plan that includes visits: the paid plans
do and the free plan does not. Google's AI Overviews and AI Mode, and Copilot inside Bing, arrive as
a search does and are not counted, nor is a visit from an assistant's app that says nothing of where
its visitor came from, or from a browser that blocks the line, so the count is at least this many.
Anyone who reads the site's source can read the key the line carries, so the count can be padded,
and no score, alert, task or bill is worked out from it. Where the plan counts visits, a card on a
location's Website tab shows what the site reported in the last 30 days: the total as a figure
("7 visits in the last 30 days"), then a table by assistant and, folded under it, one by day
(newest first, with which assistants each day's visits came from) and one by page landed on (the
ten with the most, and the visits to pages past the fiftieth of their day counted together). Under
them it always says what the count leaves out and that it
can be padded. A day is a day in UTC. None of these counts is generated: on sample data and for a test
organization it shows only what a line really reported. The card then gives the owner the line to
copy, says where it goes in WordPress, Wix, Squarespace and Shopify, and opens their site so that
the page can say the day the line answered from it. An owner or admin can replace the key, after
the page asks first: the line already on the site then counts nothing until the new one is pasted, and what was
counted stays. The operator reading an account sees the counts, the line and the check and cannot
replace the key. On a plan that does not count visits the card says so and, for the owner, links to
the plans; it shows no line, counts nothing more, and still shows what was counted in the last 30
days while a plan counted it.

Where Google Analytics is on a location's website and the organization's owner or an admin has signed
in with Google, on a plan with the `visits` allowance, the worker also reads from the property how many
sessions each assistant sent to each page, by day, with the same list of which source is which
assistant as the line ([ADR 0029](docs/adr/0029-analytics-counts-are-kept-apart-from-the-lines.md)). A
property is matched to the location whose website one of its web streams measures, the one made first
where several share a website. The first read takes the last 30 finished days; after that, once a day,
it reads the days since the last read and always the last three again. The card then shows each source
in its own column, side by side, each with its own total, its tables and what it leaves out, and says why they
differ where both have counts. A day in that section is a day in the property's own time zone. The two
are never added, and no score, alert, task, report or bill is worked out from either. On sample data,
and for a test organization, a scan makes up sessions for the last 30 days where the allowances include
`visits`, labelled as sample, and nothing asks Google.

An assistant's fetcher reads a page without running its scripts, so the line never sees it. Where a
location's website is served through Cloudflare and the organization has connected its Cloudflare
account, on a plan with the `fetches` allowance, the worker reads from the zone how many requests
each known fetcher (the same ten a hosted page counts) made for each page of the website's host,
with or without `www.`, a day (UTC) at a time ([ADR 0028](docs/adr/0028-a-sites-fetches-are-read-from-its-cloudflare-zone.md)).
The first read goes back as far as the zone keeps its figures, about a week on Cloudflare's Free and
Pro plans, and no more than 30 days; after that, once a day, it reads the last finished day and the
day before again. A zone is matched to one location: the location whose website it holds, the one
made first where several share a website, and a zone of a subdomain before the domain's. What is
kept is a count for a day, a fetcher and a page (up to 50 pages a day, the rest counted together),
and nothing about a request. The figures are Cloudflare's estimate, so the page says "about". A
"Fetches of your website" card under the visits on the Website tab shows the last 30 days, the
assistants' fetchers and the search engines' crawlers apart, each with its days and the pages it
fetched most, or says why there are none: nothing connected, no website on file, no zone holding
it, the connection not working, a match still to be made, or the zone counted for another location.
Anyone can claim a fetcher's name, so no score, alert, task, report or bill is worked out from it.
On sample data, and for a test organization, a scan makes up counts for the last 30 days where the
allowances include `fetches`, labelled as sample, and nothing asks Cloudflare.

Scans start from the "Run scan" button or from a daily schedule, and run on a queue. A scheduled
scan emails its result to the organization's owners. When a subscription starts, the owners are thanked by email once. The same queue carries the steps of an
announced price change or reduction in a plan's limits, and the daily run queues the reminders, the
moves and the reductions on their day. The day a reduction takes stronger models off a plan, the queue also reprices each subscription without them (`{ fit_subscription }`). It also carries the closing of an account an owner asked for. Account settings shows anyone in the organization a
reduction that is coming and when.

### Shareable audits

An **audit** is a one-off report for a business that has not signed up: up to five prompts, each
asked one to five times (five by default) on every assistant that is set up. The page shows a score,
how often the business was named, who was named instead, and the sources the assistants cited. It
is read at `/audit/<token>`, with no sign-in; holding the link is the permission. A link stops
working 30 days after it is made, or when it is revoked.

The operator can make an audit from Audits on the operator page. Its `POST /api/operator/audits`
route returns 401 without a sign-in and 404 to any signed-in user other than the operator.
The deployment's owner can also run `audit:create` from the command line (see [Commands](#commands)).
An audit costs real money. The number of answers is the number of prompts times the samples per
prompt times the assistants. It refuses to run on sample data or on the default tuning.

[docs/architecture.md](docs/architecture.md) covers the scan flow, how an alert is raised and
cleared, how an audit runs, how a connection's sign-in is kept, how an action is proposed and
carried out, how a draft is asked for and written, how a visit from an assistant is counted, the
tenancy model, the limits a Worker imposes, and the known gaps.

## Stack

| Layer | Choice |
| --- | --- |
| Web | React 19, Vite, TypeScript, React Router, TanStack Query, qrcode.react (draws the code to print) |
| API and jobs | One Cloudflare Worker: Hono for HTTP, two Cron Triggers to schedule scans and to sweep, a Queue to run them, Email Routing to reject copied receipts; fflate writes the download's ZIP |
| Hosted pages | A second Cloudflare Worker, the Pages Worker, that serves hosted pages on answer subdomains and nothing else; plain HTML, no secret |
| Assistants | OpenAI's Responses API and Anthropic's Messages API (through its SDK), both with web search for a scan; Claude also writes drafts, with no tools |
| Data and auth | Supabase (Postgres with row-level security, email sign-in) |
| Email | Resend |
| Payments | Stripe (Checkout, the billing portal and webhooks), taking live payments |
| Tooling | pnpm workspaces, Biome, Vitest, the Supabase CLI (an exact dev dependency of the root package) |

## Layout

```
apps/
  api/          The Worker. src/index.ts exports fetch, scheduled, queue and email.
  web/          The React app. Its build output is served by the Worker as static assets.
                public/line.js is the line a business pastes into its own site, served beside the
                app (public/_headers sets its cache and cross-origin headers).
  pages/        The Pages Worker (`nearcited-pages`). Serves hosted pages on answer subdomains and
                nothing else, and holds no secret ([ADR 0019](docs/adr/0019-hosted-pages-are-served-by-a-worker-of-their-own.md)).
  e2e/          Playwright tests that drive the app and Worker in a browser, in mock mode.
packages/
  shared/       Zod schemas for every wire type, plus the logic that decides whether a business
                was named and which phone numbers an answer gave for it, the visibility score,
                the rule-based recommendations, the audit, cited-source, on-page check, `robots.txt` and cited-page logic,
                the action plan, the alert rules, the structured business details block, the
                draft rules (which tasks have a draft, what one is written from, and the check on
                what it states), the listing rules (which sites a task asks for a listing on,
                and the check on an address pasted for one), the request an owner sends a
                customer to ask for a review and the words on the card they print with its
                code, which kinds of business review requests are not offered to, which sites
                they may ask for and the email a customer would be sent, what a tap on "How did
                you find us?" counts as and the answer made up on sample data, what a copied receipt
                says (whether it counts, its one customer and the day of the job), which assistant a visit to a business's site came from, the line an owner pastes for a
                location's key, which days a site's fetches are read for and where a location's come
                from, which assistant a session in Google Analytics came from, which days a property's
                sessions are read for and where a location's come from, and the checks on
                what a form accepts (phone, website, postal code, country).
  db/           Tests that run the migrations in in-process Postgres and attack the policies.
supabase/
  migrations/   Schema, row-level security, and the SQL functions the Worker calls.
scripts/        integration-db.sh prepares a plain Postgres for the store integration test.
                create-audit.mjs creates and revokes shareable audits.
                bootstrap-private.mjs and sync-main.mjs manage the private companion checkout.
                prepare-tuning.mjs writes the tuning file the Worker bundles.
                check-worker.mjs checks the built settings under each Worker's .cloudflare/ folder.
                hosted-pages-setup.sh walks the owner through the Cloudflare setup for hosted pages, once.
                local-env.mjs writes the three local env files from `supabase status`, and makes
                the key connections are sealed with.
                sync-agents.mjs generates agent mirrors, shared blocks in AGENTS.md and hook
                registrations in .claude/settings.json and .codex/hooks.json.
                lint-agent-neutrality.mjs checks that the agent sources read correctly from them.
                check-skills.mjs checks the installed skills against skills-lock.json and the shared
                install commands.
                check-docs.mjs checks local doc links and that the doc map lists every document.
                next-version.mjs computes the version a merge mints; stamp-changelog.mjs writes
                each merge's CHANGELOG.md section from its fragments and tags it; check-changelog.mjs
                checks a branch's fragment and that it changed no section; check-migrations.mjs
                fails a branch that changes a merged migration.
private/        The private companion, when checked out. Ignored here; its own repository.
docs/           architecture.md: how a scan flows, the tenancy model, and known gaps.
                adr/: decisions that are hard to reverse, and why they were made.
                agents/: the settings the agent skills read: the issue tracker and board, labels,
                domain docs, development flow, and the shared skills' settings; merging.md and
                local-runs.md: merging and deploying, and the development machine's traps; and
                each area's own rules, which AGENTS.md points to.
.agents/skills/ Agent skills, as installed. Codex reads these.
.claude/skills/ The same skills, generated for Claude Code. Do not edit.
.codex/         config.toml: the MCP servers Codex shares, the same as .mcp.json's.
.github/        CI, changelog, version and deploy workflows, Dependabot config, pull request template.
.mcp.json       The MCP servers Claude Code shares (AGENTS.md "MCP servers").
AGENTS.md       The rules a change has to follow. CLAUDE.md imports it.
CHANGELOG.md    Every release, one section per merge to main, written when the merge is tagged.
changelog.d/    Each branch's changelog entries, one fragment per branch, until its merge is stamped.
```

## Run it locally

Needs Node 26, pnpm 10, and Docker (for the local Supabase stack).

```sh
# Also installs the Supabase CLI, pinned in package.json, which every command here runs.
pnpm install

# 1. Start Supabase. This applies supabase/migrations and prints the URL and keys.
pnpm exec supabase start

# 2. Write the API, web and Pages env files from the example files and the keys `supabase status` reports,
#    and make this machine's key for sealing connections.
pnpm local:env

# 3. Build the web app once. The Worker's config points at apps/web/dist.
pnpm build

# 4. Run the Worker (port 8787) and Vite (port 5573) together.
pnpm dev
```

Open http://localhost:5573 and sign in with any email address. Locally the sign-in link is not
sent anywhere; read it in the mail catcher at http://127.0.0.1:54334.

The ports are not the tools' defaults, so this stack runs beside other projects' on one machine:
Vite on 5573 (preview 4573), the Supabase stack on 54330–54339 (API 54331, database 54332, Studio
54333), and the Worker's and Pages Worker's devtools inspectors on 41400 and 41401. Vite and both
Workers stop with an error if a port is taken. The full list is in
[`docs/agents/local-runs.md`](docs/agents/local-runs.md#ports).

With `PROVIDER_MODE=mock` (or in a test organization), "Run scan" returns generated results within a few seconds and the
app shows a banner saying so. To fire the daily schedule by hand:

```sh
curl --get --data-urlencode 'cron=0 9 * * *' http://127.0.0.1:8787/cdn-cgi/local/scheduled
```

## Configuration

The Worker reads its settings from `vars` in `apps/api/deployment.json`. Locally,
`cf dev` uses bindings from `apps/api/.dev.vars` instead. In production, set secrets with
`cf workers secrets update` as described under Deploy.

| Name | Secret | What it is |
| --- | --- | --- |
| `SUPABASE_URL` | no | The Supabase project URL. |
| `SUPABASE_PUBLISHABLE_KEY` | no | Used with the caller's own token, so row-level security applies. |
| `SUPABASE_SECRET_KEY` | yes | Bypasses row-level security. Only the scheduler, the scan worker and the Stripe webhook use it. |
| `PROVIDER_MODE` | no | Exactly `mock` serves generated data. Any other value is live. |
| `APP_URL` | no | Where the web app is served. The line a business pastes into its site loads its script from here. |
| `COMMIT` | no | Optional. The commit a deployment was built from, shown in the operator's view. The deploy workflow sets it. |
| `EMAIL_FROM` | no | The sender of scan reports. |
| `EMAIL_REPLY_TO` | no | Optional. Where a reply to a scan report goes, and where the operator is alerted about review requests. Without it, replies go to `EMAIL_FROM` and an alert is only logged, again at every sweep. |
| `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` | yes | Optional. DataForSEO's API sign-in, which buys Google's results. |
| `MAPBOX_TOKEN` | yes | Optional. A Mapbox access token, which finds the point a location's Google results are checked from (permanent geocoding, which needs a card on the Mapbox account). Google is checked in live mode only when all three of these are set, and only for an organization whose allowances include Google results. |
| `OPENAI_API_KEY` | yes | Optional. In live mode, scans check ChatGPT when it is set and skip that surface when it is not. |
| `ANTHROPIC_API_KEY` | yes | Optional. The same, for Claude. It also writes drafts on real data, with instructions for the kind of draft from the private tuning; without the key, or without the instructions, none is written and no task is offered one. |
| `RESEND_API_KEY` | yes | Optional. Without it, scheduled scans finish without sending a report, nobody is emailed when a connection breaks or told what was done for them, the operator's alerts and daily digest about review requests are only logged, a price change cannot be announced, an invitation is saved but not emailed, and no action can be approved (unless the deployment serves sample data, or the organization is a test one). |
| `REVIEW_REQUESTS_FROM` | no | Legacy sender address. Setting it cannot enable review delivery. |
| `RESEND_WEBHOOK_SECRET` | yes | Optional. The signing secret (`whsec_...`) of the webhook at Resend that points at `/api/resend/webhook` and is sent the `email.bounced` and `email.complained` events. Without it, or without `CONNECTIONS_KEY`, that route answers 503, no bounce or complaint stops a review request, and review requests are paused for every business once one is waiting. |
| `REVIEW_LINK_KEYS` | yes | Optional comma-separated list of 32-byte base64 signing keys, newest first. Retain retired keys for at least 32 days after their last use. The original `CONNECTIONS_KEY` remains the fingerprint key and verifies legacy links. |
| `REVIEW_STOP_KEY` | yes | Required for durable stops. Set the Worker secret to 32 random bytes encoded as base64. Store only the lowercase hex SHA-256 digest of that exact encoded string, without a newline, in `review_stop_config`. Missing or mismatched configuration returns 503, and pauses review requests for every business once one is waiting. |
| `STRIPE_SECRET_KEY` | yes | Optional. A Stripe secret key (a test-mode one outside production). Needed with the next one before anyone can subscribe. |
| `STRIPE_WEBHOOK_SECRET` | yes | Optional. The signing secret of the webhook endpoint registered at Stripe, which points at `/api/stripe/webhook`. |
| `WORDPRESS_LOCAL_ORIGIN` | no | Optional, and only on a developer's machine: the one origin of a WordPress run there for testing, such as `http://localhost:8099`, which the Worker may then reach over http. Never set on a deployment. |
| `CLOUDFLARE_HOSTNAMES_TOKEN` | yes | Optional. A Cloudflare API token that may create and remove custom hostnames on the zone below, and nothing else. Without it and the zone ID, no answer subdomain is offered, except on sample data, where nothing is registered anywhere. |
| `CLOUDFLARE_ZONE_ID` | no | The Cloudflare zone answer subdomains are registered on as custom hostnames: `nearcited.com`'s. Set in `deployment.json`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | yes | Optional. This deployment's project at Google, which owners sign in through to connect Google Analytics. Its redirect address is the app's `/google/return`. Without both, no such connection is offered or read. |
| `CONNECTIONS_KEY` | yes | Optional. The key a connection's sign-in is sealed with: 32 random bytes in base64 (`openssl rand -base64 32`). Without it nothing can be connected, no review request is proposed or sent, and no opt-out, bounce or complaint is recorded. Keep this key stable. Changing it makes saved sign-ins unreadable, breaks fingerprint matching and invalidates review form links. Unsubscribe links signed with it stop working too unless it is kept in `REVIEW_LINK_KEYS`. `pnpm local:env` makes one for the local machine. |

The web app reads two values at build time, from `apps/web/.env.local` or the environment. Both
are safe to ship to the browser.

| Name | What it is |
| --- | --- |
| `VITE_SUPABASE_URL` | The same project URL. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | The same publishable key. |

The Pages Worker's `apps/pages/cloudflare.config.ts` reads `SUPABASE_URL` and
`SUPABASE_PUBLISHABLE_KEY` from the same `apps/api/deployment.json`. Neither is secret. Locally,
`apps/pages/.dev.vars` points them at the local stack instead, so `pnpm --filter @nearcited/pages
dev` reads the local database.

The local env files are ignored by Git. `apps/api/.dev.vars.example`, `apps/web/.env.example` and
`apps/pages/.dev.vars.example` are the templates.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Worker and web app with reload. The Pages Worker is not part of it: `pnpm --filter @nearcited/pages dev` runs it on port 8788. |
| `pnpm check` | Lint, typecheck, test and build. Run before pushing. |
| `pnpm lint` / `pnpm format` | Biome check / fix |
| `pnpm typecheck` | `tsc` in every package |
| `pnpm test` | Every unit test, including the row-level security tests |
| `pnpm build` | Build the web app, which also writes `apps/web/dist/third-party-licenses.md` ([License](#license)) |
| `pnpm e2e` | End-to-end tests in a browser (needs `pnpm exec supabase start` and the env files; `pnpm check` does not run them) |
| `pnpm smoke` | Smoke test against a deployment (`E2E_APP_URL`, `E2E_SUPABASE_URL`, `E2E_SUPABASE_PUBLISHABLE_KEY`, `TEST_ACCOUNT_EMAIL`, `TEST_ACCOUNT_PASSWORD`) |
| `pnpm test-account:create` | Make the deployment's test account and grant it the `test` platform role; safe to run again (needs `SUPABASE_SECRET_KEY`, `TEST_ACCOUNT_EMAIL`, `TEST_ACCOUNT_PASSWORD`) |
| `pnpm local:env` | Write `apps/api/.dev.vars`, `apps/web/.env.local` and `apps/pages/.dev.vars` from the examples and `supabase status`, with a newly made `CONNECTIONS_KEY` (`--force` replaces existing files, and so makes a new key) |
| `pnpm billing:check` | Ask Stripe and the deployment whether billing is set up as the app expects (Tax active with a registration, the portal set to cancel only, the webhook registered with the events the app acts on and answering 400 to an unsigned request, each paid plan's prices, stronger ones included, matching, every recorded subscription existing under the key). Reads only; exits 1 when a check fails (needs `STRIPE_SECRET_KEY` and `SUPABASE_SECRET_KEY`) |
| `pnpm cf:deploy` | Build the web app, then build, validate and deploy each Worker with `cf`, API first |
| `scripts/hosted-pages-setup.sh` | A wizard for the Cloudflare setup hosted pages need, run once by the owner after a deploy (see [Deploy](#deploy)) |
| `pnpm db:types` | Write `packages/shared/src/database.types.ts` from the local Supabase database (needs the local stack running: `pnpm exec supabase start`) |
| `pnpm --filter @nearcited/api test` | One package's tests (`api`, `web`, `shared`, `pages` or `db`) |
| `npm run bootstrap:private` | Clone the private companion into `private/` (maintainers) |
| `npm run sync:main` | Fast-forward `main` here and in `private/` |
| `npm run audit:create -- --name ... --city ... --prompt ...` | Create a shareable audit and queue it (owner only; see below) |
| `npm run audit:revoke -- <link or token>` | Make an audit's link stop working |
| `pnpm test:scripts` | Tests for the scripts in `scripts/` |
| `pnpm sync:agents` | Regenerate `.claude/skills` and `.codex/agents` from their sources, shared blocks in `AGENTS.md` and guard hooks in `.claude/settings.json` and `.codex/hooks.json` |
| `pnpm sync:agents:check` | Fail if a generated copy or shared block is stale |
| `pnpm lint:agents` | Fail if an agent or skill source reads wrongly from its generated copy |
| `pnpm changelog:check` | Fail if this branch adds, removes or renumbers a `CHANGELOG.md` section (a backfill for a version already tagged with none aside), adds entries to `Unreleased`, changes a fragment already on `main`, or adds a `changelog.d/` fragment that does not parse |
| `pnpm migrations:check` | Fail if this branch edits, renames or deletes a migration `origin/main` already has (`-- --base <ref>` compares with another) |

`audit:create` takes `--name` and `--city` (required), `--region`, `--country` (default `US`),
`--website`, `--samples` (1 to 5, default 5) and `--prompt` once for each of 1 to 5 prompts. It
prints the link. It needs `SUPABASE_SECRET_KEY`, `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID` in the environment, and reads the Supabase URL, the app URL and the queue
name from `apps/api/deployment.json`. Keep the values out of files in this repository; for
example, run it under `op run` with an env file of 1Password references. `billing:check` is run
the same way; it reads the deployment address and Supabase project from the same file. The operator can make the
same audit from the Audits section of the operator page, with no keys to hand.

## API

Every route is under `/api`, except `/r/:token`, the question a review request's link opens on the
way to the review form. All except `/r/:token`, `/api/review-links/:token`, `/api/health`, `/api/audits/:token`, `/api/plans`,
`/api/visits`, `/api/stripe/webhook`, `/api/opt-out/:token`, `/api/opt-out/:token/cancel`,
`/api/opt-out/:token/marketing`, `/api/privacy-center`, `/api/marketing-stops` and `/api/resend/webhook` need a Supabase
access token in the `Authorization: Bearer` header. Requests run in Postgres as that user, so a row in someone else's
organization reads as missing and normally returns 404. Merchant setup returns null on
read and 409 on a valid attempt to advance an unavailable setup. Payloads are defined in
`packages/shared/src/schemas.ts`.

| Method and path | What it does |
| --- | --- |
| `GET /api/health` | Liveness check. No sign-in needed. |
| `GET /api/audits/:token` | A shareable audit, for anyone holding its token. 404 if the token is unknown, revoked or past its 30 days. Never cached and not indexed. |
| `GET /api/plans` | The price list: every plan on sale, cheapest first, with its prices in US cents, its limits and its allowances. Needs no sign-in. A signed-in member also gets the plan their organization is on if it has been taken off sale. |
| `POST /api/visits` | What the line on a business's own site sends. No sign-in: the key in the body names the location, and the site comes from the request's `Origin` header, never from the body. Takes `{ key, referrer, tag, path }` for a visit that arrived from an assistant, or `{ key, check: true }` for its owner checking the line is there. The route works out the assistant from `referrer` and `tag`, and `record_visit()` counts the visit only for a page on the location's own website, on a plan that includes visits, within a day's ceilings (1,000 visits, under 50 pages). A body over 4,096 characters, or not that shape, is ignored. Always 204 with no body, whatever became of it. |
| `POST /api/stripe/webhook` | Stripe reporting on a subscription. No sign-in: the signature on the request is checked against `STRIPE_WEBHOOK_SECRET` (400 `invalid_signature` if it fails), the subscription is read back from Stripe, and the organization's plan is made to agree with it. The one route that uses the Worker's secret key on a request. 503 `billing_unavailable` when Stripe is not set up. |
| `POST /api/opt-out/:token` | Signed confirmation or one-click unsubscribe. Verification links stop requests across the verified business. Legacy links stop requests across the organization. Returns `{ opted_out: true }` after saving the stop. No login. Invalid signatures return 404 and failed writes return 503. |
| `POST /api/opt-out/:token/cancel` | Signed verification link only. Cancels only the pending request. Returns 204 after recording the choice, 404 for invalid links or 503 on failure. |
| `GET /api/opt-out/:token/marketing` | Signed verification link. Returns `marketing` as `unavailable`, `available`, `pending` or `completed` without changing the choice. Outside mock mode the option is unavailable. |
| `POST /api/opt-out/:token/marketing` | Signed verification link. Saves the business review opt-out first, then requests the broader stop if available in mock mode. Returns the marketing status. A relay failure returns 503 and leaves the saved stop in place. |
| `GET /api/privacy-center` | An HTML page, no sign-in. On a deployment it names the privacy contact and has no form. In a synthetic exercise it asks for a sample address and a business, by website or by the signed link in `?link=`. Shows no record. |
| `POST /api/privacy-center` | Synthetic exercise in mock mode only, otherwise 404. A form whose `step` is `request` or `verify` for the emailed code, then `cancel`, `stop`, `resubscribe`, `access`, `correction` (of one `receipt` or all), `deletion` or `appeal` (with the `request` it is about) for the verified mailbox at the named business. Answers with an HTML page, 503 if the choice was not saved. |
| `POST /api/marketing-stops` | Mock only. A verified merchant uses its own bearer secret. Send `step` of `pickup` for one outstanding stop (`id` and opaque `customer` reference) or null. Report `received`, `failed` or `completed` with the picked-up `id`. |
| `GET /api/opt-out/:token` | The same link opened in a browser by a mail client that does not post the click: 303 to the page at `/opt-out/:token`, where the click is made. Records nothing, as a mail scanner opening it may. |
| `GET /r/:token` | A signed link opens the optional “How did you find us?” page without sign-in or a database read. Only legacy links queue an opening for the deployment. A queue failure leaves the page available. The page has no script, cookie or image. It sets `Cache-Control: no-store`, `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer` and a restrictive content security policy. An invalid signature or missing `CONNECTIONS_KEY` returns the same 404 page. |
| `POST /r/:token` | Checks the signed link and queues the action ID, answer and optional assistant. A signed sample link also marks the answer as `sample_data`. Only the first answer counts. Skip and unknown answers count as `skipped`. Every choice redirects to the same review form with 303 even if the queue fails. |
| `POST /api/resend/webhook` | Checks the Standard Webhooks signature (`svix-id`, `svix-timestamp`, `svix-signature`, within five minutes) against `RESEND_WEBHOOK_SECRET` before reading the event. Only tagged review requests qualify. A permanent bounce or complaint stops future requests across organizations by recipient fingerprint. Synthetic delivery events use a delivery tag and provider message ID. Only recipient mail server acceptance confirmed within 24 hours consumes a reserved unit. Soft bounces, opens and clicks consume none. No address is kept or logged. Invalid signatures return 400, missing configuration or failed writes return 503. |
| `GET /api/me` | The signed-in user, their platform role (`operator`, `test` or none), their organizations, their `roles` (their role in each, by organization) and the `invitations` waiting for the address they signed in with. |
| `GET /api/operator/overview` | The operator's view: totals, what needs attention (an organization held for an untold action included), every organization (test ones apart) and what the deployment runs. 404 to anyone who is not the operator. |
| `GET /api/operator/spend` | What the providers were paid in this calendar month (UTC) and the two before: a total, each organization, audits, and deleted organizations, in US dollars, with any model that has no rate named and left out. 404 to anyone who is not the operator. |
| `GET /api/operator/accounts` | A funnel of how far accounts got, and every account with its stage; test accounts are listed and not counted. 404 to anyone who is not the operator. |
| `GET /api/operator/privacy-requests` | The privacy requests to work, a suspected breach first and then the nearest deadline, with those closed in the last 60 days and any older one whose suspected breach is still to be assessed. Never whose they are. 404 to anyone who is not the operator. |
| `POST /api/operator/privacy-requests/:requestId` | Takes one step (`PrivacyStepSchema`): `acknowledge`, `deadline`, `ask`, `confirm`, `look`, `carry_out`, `close`, `breach` or `assess`. Returns the request and, for `look`, `carry_out` and `close`, counts of what is held. 409 with the reason when the step cannot be taken yet, 404 to anyone who is not the operator. |
| `GET /api/operator/review-suspensions` | Review request suspensions in force and those lifted in the last 30 days, with their appeals, the soonest due first. With `location_id`, only those in force that reach that location, wherever they were made. 404 to anyone who is not the operator. |
| `POST /api/operator/review-suspensions` | Takes one step (`ReviewSuspensionStepSchema`): `suspend` a location, an organization or the service, `reinstate`, or `reject` an appeal, each with a fixed reason. 409 `suspended`, `lifted` or `no_appeal` where it changes nothing, `incident` while the incident behind a suspension is open, and `final` where a repeated breach ended access and the reason isn't an error. 404 to anyone who is not the operator, and for a place or a suspension that is not there. |
| `GET /api/operator/review-monitor` | Review requests over the last 30 days (`ReviewMonitorSchema`): verified locations ready, paused and suspended, counts and rates, open incidents and those closed in the last 30 days, what deserves a look and whether a quarterly review is due. No customer is in it. 404 to anyone who is not the operator. |
| `POST /api/operator/review-incidents` | Takes one step (`ReviewIncidentStepSchema`): `report`, `look`, `owner`, `counsel`, `assess`, `notified`, `fixed`, `retested`, `close`, or `quarter` for the quarterly review. A report suspends or pauses at once, and may name the request it is about. 409 with the reason when the step cannot be taken yet, 404 to anyone who is not the operator, and for a location or an incident that is not there. |
| `GET /api/operator/plans` | Every plan, on sale or not, with its `organizations`, `subscribers`, `monthly_cents`, `price_change` (the open announcement with how many were `told` and `moved`, or null) and `limit_change` (the open reduction with how many organizations were `told` and the names of those `not_told`, or null); test organizations are left out. 404 to anyone who is not the operator. |
| `POST /api/operator/plans/:key/impact` | How many organizations a set of plan settings (`PlanSettingsSchema`) would reach and how many prompts it would set aside. Changes nothing. 404 to anyone who is not the operator. |
| `PUT /api/operator/plans/:key` | Sets a plan's name, on-sale flag, limits, allowances and emailed report, re-applies it to every organization on it, and records the change. Not its prices. Takes an optional `reduce_on` date. Raises, the name and the on-sale flag are saved at once; on a plan with subscribers what is lowered (an allowance taken away or made smaller included) is announced for `reduce_on` instead, and on a plan nobody pays for it is made at once. A kind of allowance this build does not know is put back as it was. 404 to anyone who is not the operator, 409 `needs_notice` for a reduction on a plan with subscribers without `reduce_on`, 409 `limit_reached` for a day less than 30 days out, 422 for a value out of range or a kind of allowance that does not exist, 503 `billing_unavailable` for an announcement without `RESEND_API_KEY`. |
| `DELETE /api/operator/plans/:key/limit-change` | Calls the plan's announced reduction off before its day and tells everyone who was told. 404 to anyone who is not the operator or when there is none. |
| `PUT /api/operator/plans/:key/prices` | Sets what a plan is sold at from now: `price_cents`, `extra_location_price_cents` and `stronger_price_cents` (for each location paid for, on each assistant; the last two nullable, and a `stronger_price_cents` left out keeps what it is), each at least a dollar. Makes new prices at Stripe, since a price cannot be edited: two, and two more for a stronger price, one for each assistant. Then calls `operator_set_plan_prices()`, which keeps the set in `plan_prices`, puts it on the plan and records the change. Touches no subscription: current subscribers keep the price they pay. Answers the plan. 404 to anyone who is not the operator or for an unknown plan, 409 `free_plan`, 409 while a price change is announced, 422 `no_change` or a value out of range, 503 `billing_unavailable` when Stripe is not set up. |
| `GET /api/operator/audits` | Every shareable audit, with its link only while it is neither revoked nor expired. 404 to anyone who is not the operator. |
| `POST /api/operator/plans/:key/price-change` | Announces the plan's present prices to its current subscribers. Takes `effective_on`, a date. Emails each organization's owners (one queue message each) and moves each subscription at its next renewal from that day. Answers the change, 201. 404 to anyone who is not the operator or for an unknown plan, 409 `limit_reached` for a price rise less than 30 days out, 409 when one is already open, 503 `billing_unavailable` without Stripe or `RESEND_API_KEY`. |
| `DELETE /api/operator/plans/:key/price-change` | Calls the plan's open announcement off before its day and tells everyone who was told. 404 to anyone who is not the operator or when there is none. |
| `POST /api/operator/audits` | Makes a shareable audit and queues one message per prompt. Takes `business_name`, `city`, `prompts` (1 to 5) and optionally `website`, `region`, `country_code`, `samples` (1 to 5). 404 to anyone who is not the operator, 409 where scans return sample data, 422 for a bad value. |
| `GET /api/operator/organizations/:organizationId` | One organization, for the operator to read through its pages. 404 to anyone who is not the operator. |
| `PUT /api/operator/organizations/:organizationId/limits` | Sets an organization's four limits (locations, prompts per location, manual scans a month, days between scans) and its allowances, and records the change. A kind of allowance this build does not know is put back as it was. 404 to anyone who is not the operator, 422 for a value out of range or a kind of allowance that does not exist. |
| `POST /api/organizations` | Create an organization; the caller becomes its owner. The name needs a letter. 409 when the account already has one. |
| `GET /api/organizations/:organizationId/terms` | Get the required terms version and the signed-in owner's acceptance history for this organization. |
| `GET /api/organizations/:organizationId/privacy-help` | What privacy requests need the owner's help with: a reference, the business, the kind, the deadline and, for a disputed visit, its day. Names no customer. 404 to anyone who is not an owner. |
| `POST /api/organizations/:organizationId/terms` | Accept the displayed `version`. The database records the owner and time once per version. A stale version returns 409. |
| `PATCH /api/organizations/:organizationId` | Rename an organization. Owners and admins only; anyone else reads it as missing and gets 404. The name needs a letter. |
| `PUT /api/organizations/:organizationId/assistants` | Sets which assistants the organization is checked on, from ChatGPT and Claude, as many as its plan covers. On a one-assistant plan, a stronger line of the subscription moves to the new assistant. Owner only: 404 to anyone else. 409 with the reason when the choice is not one the plan allows. 409 `subscription_ending` when the organization pays for Stronger and cancellation is scheduled. |
| `GET /api/organizations/:organizationId/export` | Organization records, as a ZIP (`application/zip`, `Content-Disposition: attachment`, `Cache-Control: private, no-store`): a `README.txt`, `everything.json` (`AccountExportSchema`, `version` 1) and a CSV for each list (the organization's invitations, and the suspensions of its own review requests with their appeals, included). Excludes customer contacts, receipt senders, dropped receipts, sign-ins, the operator's record of changes or what the providers were paid. Owner only: 403 `owners_only` to anyone else, the operator included. |
| `POST /api/organizations/:organizationId/close` | An owner closes the account. Takes `name`, the organization's name as typed. Answers 202 with no body and queues the worker, which does the closing (see "Closing an account" in `docs/architecture.md`). 403 `owners_only` to anyone else, 409 `not_closable` for the operator, a test account or a test organization, 422 `name_mismatch` when the name is not the organization's. |
| `GET /api/organizations/:organizationId/members` | Who is in the organization (address, role, when they joined), for any member and the operator, and its invitations (the waiting and the declined or expired, the newest 100) for an owner and the operator; `null` for anyone else. 404 to anyone outside the organization. |
| `POST /api/organizations/:organizationId/invitations` | An owner invites an address as an `admin` or a `member` (an owner is made of someone who has joined). The invitation waits 14 days, at most 20 wait at once, and an address is written to at most once an hour. Answers 201 with the invitation and `emailed`: the email goes from this request through Resend, never for a test organization, and `emailed` is false where none went. 409 `limit_reached` for an address already in or invited, past the limits, or sent to within the hour. Owner only; anyone else reads it as missing and gets 404. |
| `POST /api/organizations/:organizationId/invitations/:invitationId/send` | An owner sends an invitation again, for 14 days from now (a declined or expired one included), at most once an hour. Answers with the invitation and `emailed`. Owner only. |
| `DELETE /api/organizations/:organizationId/invitations/:invitationId` | An owner cancels a waiting invitation, or removes a declined or expired one from the list. Answers 204. Owner only. |
| `PATCH /api/organizations/:organizationId/members/:userId` | An owner gives a member another role, `owner` included. Takes `{ role }`. 409 `limit_reached` where it would leave no owner. Answers 204. Owner only. |
| `DELETE /api/organizations/:organizationId/members/:userId` | An owner removes a member, themselves included where another owner stays. Their sign-in stays theirs. Answers 204. Owner only. |
| `POST /api/organizations/:organizationId/leave` | The caller leaves the organization, unless they are its last owner (409 `limit_reached`). Answers 204. |
| `POST /api/invitations/:invitationId/accept` | The person invited joins with the invitation's role. Only someone signed in with the address it was sent to; refused once it has expired, for an organization being closed, for an account with a platform role and while they belong to another organization (409 `limit_reached`). |
| `POST /api/invitations/:invitationId/decline` | The person invited declines. Answers 204. |
| `GET /api/organizations/:organizationId/locations` | List an organization's locations. |
| `POST /api/organizations/:organizationId/locations` | Add a location. The phone is stored as E.164 in the location's country, the website with `https://`, and the postal code, country, place ID, name, city and `what_we_do` (what the owner says the business does, optional, at most 600 characters) are checked, and `time_zone` (optional) must be an IANA name the runtime knows, such as `America/Chicago`, kept as the runtime spells it; a bad value answers 422. |
| `GET /api/organizations/:organizationId/account` | What Account settings shows: `manual_scans_used` this month, `allowance_use` (how much of each counted allowance is used this month, by kind; a kind with none used is absent) and `limit_change` (`lowered`, the limits going down with their `from` and `to`, and the day `at`, or null) for anyone who can read the organization, and `billing` (`available`, `subscribed`, `status`, `has_customer`, `locations` paid for, `renews_at` (null when the plan ends before or at renewal), optional `cancels_at` for a scheduled end, `paying` (the prices the subscription is billed at and its `monthly_cents`, which may be older than the plan's present price), `pending`, a change waiting for the period's end, read live from Stripe, and `stronger_offered`, the assistants a stronger model can be paid for, `paying.stronger_price_cents`, `pending.stronger`, and `price_change`, the `monthly_cents` and day (`at`) an announced change will move it to, absent once moved) for its owner alone. `billing` is null for a member and for the operator. 404 to a stranger. |
| `POST /api/organizations/:organizationId/checkout` | Takes `plan_key`, optional `locations` and `confirmation` with the accepted `terms_version` and the displayed `monthly_cents` before tax. Missing confirmation, a stale amount or no matching current owner receipt returns 409 `checkout_changed`. Returns `{ url }`, Stripe's checkout page. Changes no plan: the plan moves when the webhook reports the payment. Owner only: 404 to anyone else, the operator included. 409 for a test organization or one already subscribed, 422 `plan_unavailable` for a plan that cannot be bought, 503 `billing_unavailable` when Stripe is not set up. |
| `POST /api/organizations/:organizationId/billing-portal` | Answers `{ url }`, Stripe's account pages, where the owner changes the payment method, reads invoices, pays a failed invoice or cancels. Owner only: 404 to anyone else. 409 `no_subscription` for an organization that never subscribed; 503 `billing_unavailable` when Stripe is not set up. |
| `POST /api/organizations/:organizationId/subscription/preview` | What changing to `plan_key` (and optionally `locations` and `stronger`, the assistants to pay a stronger model on) would do: `kind` (`upgrade` or `downgrade`, decided on the server from the plans' prices), the new `monthly_cents`, `due_now_cents` and `effective_at`. Changes nothing. Owner only: 404 to anyone else, the operator included. 503 `billing_unavailable` when Stripe is not set up. 409 `subscription_ending` when cancellation is scheduled. |
| `PUT /api/organizations/:organizationId/subscription` | Makes that change, same body and answer. An upgrade (a higher monthly price, or the same) is made at Stripe now and the prorated difference charged; a downgrade is scheduled at Stripe for the end of the paid period and charges nothing. Changes no plan here: the plan moves when the webhook reports it. Owner only, 404 otherwise. 402 `payment_declined` when the card is refused (nothing changed), 409 `no_subscription`, 409 `payment_due` when the subscription is not `active`, 422 `no_change`, 422 `plan_unavailable`, 422 `stronger_unavailable` (a stronger model the plan does not sell), 503 `billing_unavailable`. 409 `subscription_ending` when cancellation is scheduled. |
| `DELETE /api/organizations/:organizationId/subscription/pending` | Drops a waiting downgrade; 204. Owner only, 404 otherwise. 409 `subscription_ending` when cancellation is scheduled. |
| `GET /api/organizations/:organizationId/connections` | What the Connections page shows: the organization's `connections`, removed ones included, newest first; `available`, the kinds that can be connected here now (empty without `CONNECTIONS_KEY`, and without a kind the organization's allowances leave out); and `can_manage`, whether the caller is its owner or an admin. Never a sign-in. For anyone who can read the organization, the operator included. 404 to a stranger. |
| `POST /api/organizations/:organizationId/connections` | Connects an account. Takes `kind` (`sample`, or `cloudflare` with `token`, a Cloudflare API token, which the request does not try; a `wordpress` one and a `hosted_pages` one are connected from a location, below, and answer 422 `connect_from_location` here; a `google_analytics` one is connected only through Google's sign-in, below, and is not a kind this route takes, nor is `review_requests`, which are turned on from a location, below). The Worker seals the sign-in before it is stored; answers the connection, 201, without it, and queues its first sync. Owner or admin only: 404 to anyone else, the operator included. 422 `connection_unavailable` for a kind not offered here, which includes one its allowances leave out, 503 `connections_unavailable` without `CONNECTIONS_KEY`. |
| `POST /api/locations/:locationId/wordpress/check` | Asks the location's website, with no sign-in, whether it is a WordPress whose REST index offers application passwords. Answers `verdict` (`ready`, `not_wordpress`, `passwords_off`, `unreachable` or `no_website`), `authorize_url` and `site_name`. Owner or admin only: 404 to anyone else, the operator included. 409 `hosted_pages_connected` where the location's pages are hosted. |
| `POST /api/organizations/:organizationId/connections/google-analytics/start` | Where to send an owner or admin to sign in with Google: `{ url }`, for read-only Analytics and nothing else, carrying a `state` sealed to this caller and organization, which lasts ten minutes. Owner or admin only: 404 to anyone else, the operator included. 422 `connection_unavailable` for a kind not offered here (no Google secrets, or an organization without the `visits` allowance), 503 `connections_unavailable` without `CONNECTIONS_KEY`. |
| `POST /api/organizations/:organizationId/connections/google-analytics` | Connects a Google Analytics account with what Google handed back to the app: `code` and `state`. The Worker checks the `state` before asking Google anything, swaps the code, seals the refresh token, keeps the connection and queues its first sync; answers the connection, 201, never the token. Owner or admin only: 404 to anyone else, the operator included. 422 `sign_in_not_started_here`, `sign_in_refused`, `analytics_not_allowed` or `no_lasting_sign_in`, each storing nothing, 502 `google_unavailable`, and as the route above. |
| `POST /api/locations/:locationId/wordpress` | Connects the location's WordPress site with what WordPress handed back after the owner approved: `site_url`, `user_login` and `password`. The Worker signs in, checks the site is the location's website and the account can publish pages, seals the sign-in, keeps the connection made from this location and queues its first sync; answers the connection, 201, never the password. Owner or admin only: 404 to anyone else, the operator included. 422 `not_this_site`, `refused` or `cannot_publish`, 502 `unreachable`, 409 `already_connected`, 503 `connections_unavailable` without `CONNECTIONS_KEY`, 422 `connection_unavailable` where the plan does not include it, 409 `hosted_pages_connected` where the location's pages are hosted. |
| `GET /api/locations/:locationId/hosted-pages` | The location's hosted pages for its Website tab: `barred` (why it cannot have any now: `not_included`, `unavailable`, `no_website` or `wordpress`; null otherwise), `can_manage`, and `subdomain`, its answer subdomain with the name, the target its record points at, what the name last pointed at, when it was registered and when it went live, whether the home page links to it, and when the wait for the record ends. Never anything the worker keeps for itself. For anyone who can read the location. |
| `POST /api/locations/:locationId/hosted-pages` | Sets up the location's answer subdomain. Takes `label`, one word that goes in front of the website's domain; answers the subdomain, 201, and queues the worker's first check. Owner or admin only: 404 to anyone else, the operator included. 422 `connection_unavailable` where the plan does not include it, `no_website`, `bad_label`, or `in_use` for a name that already points somewhere; 503 `hosted_pages_unavailable` where the deployment cannot register one; 409 `wordpress_connected`, `already_connected`, or `taken` for a name another connection holds. |
| `GET /api/locations/:locationId/business-review` | Location Settings shows members only the manual review status (`needs_review`, `verified` or `denied`). The operator also receives the category assessment and revision. A nonmember gets 404. Verification leaves automated delivery disabled. |
| `GET /api/locations/:locationId/merchant-setup` | Returns the verified owner's current step and agreement version, or null when unavailable. Only matching contact details confirmed by that owner appear in previews. |
| `GET /api/locations/:locationId/review-capacity` | Members of test organizations see remaining places for tomorrow's simulation and a `waiting` list with capacity for each pending approval time. Owners see an exhaustion notice. Returns null outside that scope. |
| `POST /api/locations/:locationId/review-links` | Members declare a completed transaction with a random transaction ID. Retrying returns the same token. An outsider, operator or unavailable Google form gets 404. A suspended location gets 409, and so does one that made 60 new invitations in the last hour or 200 in the last day. |
| `GET /api/locations/:locationId/review-suspensions` | Why the location's review requests are suspended, and its appeals. One made against another account says only that the business is restricted. 404 to anyone who is not an owner. |
| `GET /api/locations/:locationId/review-notices` | Whether review requests are paused or ended at the location, and whether its volume or rates need watching. 404 to anyone who is not an owner. |
| `POST /api/review-suspensions/:suspensionId/appeals` | An owner's appeal, in 20 to 2,000 characters with no email address, due an answer in five business days. Answers 201. 409 `open` while another waits, or `lifted` once the suspension has been. 404 to anyone who is not an owner of the suspended organization. |
| `GET /api/review-links/:token` | Public invitation page. Shows the Google form link without recording a visit, consent or contact. Unknown or withdrawn links return 404. |
| `POST /api/review-links/:token` | Returns 404 in the deployed Worker. An isolated test harness can request, verify or cancel a simulated email using an @example.test address. |
| `GET /api/locations/:locationId/merchant-renewal` | Owners see dated verification and agreement progress and the earlier annual deadline. Other members receive null. Nonmembers get 404. Owners see a notice for unfinished setup, 30 days before renewal, on expiry and when details or terms need review. Renewal cannot lift restrictions or enable sending. |
| `PUT /api/locations/:locationId/merchant-setup` | Advances one step for the current review and version. Only an owner can proceed. Multiple owners require the operator to verify every owner's authority. Confirming the Google destination requires a saved review link and a location time zone. The agreement step requires explicit acceptance. Preview approval requires `approved: true` and the current `wording` edition (`CUSTOMER_WORDING_VERSION`). Material wording changes require another approval and simulated test. Invalid input gives 422, rejected or out-of-order steps give 409. The synthetic test leaves activation pending. |
| `PUT /api/operator/locations/:locationId/business-review` | Operator only. Records an audited decision for the current revision and independent business reference. Hold uncertain cases or deny sensitive businesses. Verification requires a legal name, authorized postal address, both email addresses and confirmation of identity, authority, mailbox and site or listing control. Returns the resulting status. Invalid input gives 422, stale or ineligible submissions give 409. |
| `GET /api/locations/:locationId/review-requests` | Live settings return `barred: "disabled"` and `settings: null` while retaining direct site links. On sample data, the location's review requests for its Settings tab: `barred` (why they cannot be turned on now: `not_included`, `no_time_zone`, `confidential` or `no_site`; null otherwise), `can_manage`, `settings` while they are on (the receipt address written out whole and when it was made, the site, where replies go, who turned them on and when, the status and when it paused), `sites`, the sites where the location has a listing with a review form (Google's review link, BBB, Trustpilot), each with the link a customer would be sent and how many answers in the scan window cited it, the most cited first, and `reply_to`, the caller's own address. For anyone who can read the location, the operator included. |
| `POST /api/locations/:locationId/review-requests` | Sample setup only. Live requests return 422 `connection_unavailable` for a manager. Turns the location's review requests on, approving the wording a customer would be sent as it stands. Takes `site`, one of `sites`; `reply_to`, an email address; and `confirmed: true`, the owner's word that the list of customers is not confidential and the customers expect to hear from the business. Answers the settings, 201, with a new receipt address. Nothing is sent to a customer yet. Owner or admin only: 403 `owners_and_admins_only` to a member or the operator, 404 to anyone else. 409 `already_connected`; 422 `connection_unavailable` where the plan does not include them, `no_time_zone`, `confidential`, `no_site`, `not_a_site` for a site not in `sites`, or `validation_failed` without the confirmation. Turned off with `DELETE /api/connections/:connectionId`. |
| `POST /api/locations/:locationId/review-requests/address` | Sample setup only. Live requests return 422 `connection_unavailable` for a manager. Gives the location's review requests a new receipt address; the old one belongs to nobody from then on. Answers the settings. Owner or admin only: 403 `owners_and_admins_only` to a member or the operator, 404 to anyone else and where they are not on or are being turned off. |
| `GET /api/locations/:locationId/receipts` | The location's receipts for its Settings tab: `senders`, each address that has copied a receipt to its receipt address, newest first (its status, `waiting`, `confirmed` or `declined`, when it was first seen, and who decided and when); `contacts`, the latest 200 customer contacts, newest first, each masked as `j•••@gmail.com`, with the day of the job, `held` or `ready`, and `sample_data`, never the full address; `dropped`, how many receipts were dropped in the last 30 days, by reason (`unauthenticated`, `not_on`, `declined_sender`, `no_customer` or `several_customers`, and `allowance_used` for customers not asked because the month's allowance was used); and `can_manage`. For anyone who can read the location, the operator included. |
| `POST /api/receipt-senders/:senderId/confirm` | Confirms a waiting sender as the business's own tool: the contacts it sent that were held become ready. Answers the sender. Owner or admin only: 404 to anyone else, the operator included, and for a sender already confirmed or declined. |
| `POST /api/receipt-senders/:senderId/decline` | Declines a waiting sender: the contacts it sent that were held are deleted, and what it sends from then on is dropped and counted. Answers the sender. Owner or admin only, as for confirming. |
| `DELETE /api/connections/:connectionId` | Asks for a connection to be removed: it becomes `removing` and the worker is queued to take back the access and delete the sign-in, after which it is `removed`. Review requests have none, and are turned off this way: their receipt address is let go. Answers the connection. Asking again changes nothing recorded. Owner or admin only: 404 to anyone else, the operator included. |
| `PUT /api/connections/:connectionId/locations/:locationId` | Says which of the things a connection reaches is a location's, replacing what was said before. Takes `external_id`; answers the match, and queues a sync so the worker can propose actions for the location. Owner or admin only: 404 to anyone else, the operator included, and for a location of another organization. 422 `not_matched_by_hand` for an answer subdomain, which belongs to the location it was set up for, for a Cloudflare zone, which the worker matches to the location whose website it holds, for a Google Analytics property, which it matches to the location whose website the property measures, and for review requests, which belong to the location they were turned on for. 409 `limit_reached` with the reason for a choice the account does not reach, one that is another location's, a location that already has an account of the same kind, or a connection that is not working; 422 for a blank `external_id`. |
| `DELETE /api/connections/:connectionId/locations/:locationId` | Takes a location's match away; 204. Owner or admin only: 404 to anyone else, or when there is none. 422 `not_matched_by_hand` for an answer subdomain, a Cloudflare zone, a Google Analytics property or review requests, as above. |
| `GET /api/locations/:locationId/actions` | A location's actions, newest first, at most 100 in all: `waiting` (those waiting for a yes) and `record` (the rest, including any being carried out), and `held`, true while nothing more is carried out for the organization because its owners have not been told of an action. Also `permissions` (for each kind with any counting toward standing permission or one standing: how many count, up to three, and the permission standing, with who gave it and when), `permission_included` (whether the plan includes standing permission) and `may_change_permission` (whether the caller is an owner or admin). Each action says what it would do, what was there when it was proposed (until it may be kept no longer, and then the day it was dropped, `seen_dropped_at`), its text and whether a rule or a model wrote it, who approved or declined it and when, when an approved review request goes (`due_at`), and how it ended. For simulated invitations, `review_delivery` records the latest delivery outcome separately from the action status. For anyone who can read the location, the operator included. 404 to a stranger. |
| `GET /api/organizations/:organizationId/actions/waiting` | How many actions wait for a yes at each of the organization's locations, as an object by location ID; a location with none is absent. 404 to a stranger. |
| `POST /api/organizations/:organizationId/standing-permissions` | Gives standing permission for one kind of action, for every location of the organization. Takes `kind`; answers the permission, 201. Owner or admin only: 404 to anyone else, the operator included. 409 `limit_reached` with the reason when the plan does not include it, fewer than three actions of the kind were approved as proposed, carried out and not taken back, or one already stands; 503 `actions_unavailable` as for the yes. |
| `DELETE /api/organizations/:organizationId/standing-permissions/:kind` | Ends the standing permission for a kind; answers the permission, now ended. What it approved and is not under way waits for a yes again at once. Owner or admin only: 404 to anyone else, the operator included, and for a name that is not a kind of action. 409 `limit_reached` when none stands. |
| `POST /api/locations/:locationId/review-approvals` | A member posts `{}` to approve all eligible verified sample requests waiting at this location. Returns `{ approved }` with the count. Individual approval is unavailable. Customer consent is still required and nothing is sent. |
| `POST /api/actions/:actionId/approve` | A member's yes, except for verified invitations. Takes an optional `text`, 1 to 5,000 characters, which replaces what was proposed and is kept beside it, for a kind that allows it. Records the yes and queues the worker to carry the action out; answers the action. Any member of the location's organization: 404 to anyone else, the operator included. 409 `limit_reached` with the reason when it is no longer waiting or the plan has no more of its kind this month; 422 for a bad `text`, and 422 `not_editable` for a `text` sent for a kind that is approved as proposed; 503 `actions_unavailable` without `RESEND_API_KEY`, unless the deployment serves sample data or the organization is a test one. |
| `POST /api/actions/:actionId/decline` | A member's no. Verified invitations require Cancelled transaction, Refund, Duplicate or Incorrect recipient. Takes an optional `reason`, up to 200 characters. Answers the action. Any member of the location's organization: 404 to anyone else, the operator included. 409 `limit_reached` when it is no longer waiting; 422 for a longer `reason`. |
| `POST /api/actions/:actionId/take-back` | Asks to have an action that was done taken back: a new action, already approved by the caller, that points at it (`takes_back`) and puts back what the first replaced, or removes what it added. Queues the worker; answers the new action, 201. Any member of the location's organization: 404 to anyone else, the operator included. 409 `limit_reached` for an action that is not done, one of a kind that cannot be taken back (a review request), one whose record of what it replaced was dropped, one with another waiting or on its way for the same thing, or one a later action has changed; 503 `actions_unavailable` as for the yes. |
| `POST /api/actions/:actionId/retry` | Asks for a failed action again: a new action, already approved by the caller, that points at the one that failed; queues the worker. Answers the new action, 201. Any member of the location's organization: 404 to anyone else, the operator included. 409 `limit_reached` for an action that did not fail, when another for the same thing is waiting or on its way, when the plan has no more of its kind this month, for a review request made from a verified invitation, which cannot be asked for again, or for one whose week after the job is over or whose location is suspended, or was since it was proposed; 503 `actions_unavailable` as for the yes. |
| `POST /api/alerts/:alertId/dismiss` | A member's dismissal of an alert: it leaves the location page, and a drop is raised again only once it has ended and begun afresh. Records who and when; answers the alert. Dismissing one already dismissed or cleared changes nothing. Any member of the location's organization: 404 to anyone else, the operator included. Alerts are raised and cleared only by the worker, when a scan finishes. |
| `POST /api/locations/:locationId/tasks/:taskId/draft` | A member's ask for a draft of one task, the first or another. Records the ask and queues the worker, which writes it and takes one from the month; answers the draft as asked, 202 (`status` `asked`, and the `text` last written, if any, which stays until the new one lands). Asking while one is being written is the same ask. Only a member of the location's organization asks: anyone else, the operator included, gets 404, whatever the task. A member gets 404 too for a task that is not there now, such as a page task still to do whose prompt is retired or set aside. 409 `no_draft` for a task with no wording to write, 409 `what_we_do_missing` until the location has said what the business does, 409 `limit_reached` when the plan includes no drafts or the month's are used, 503 `drafts_unavailable` on real data where this build has no instructions for the task's kind of draft (they come with the private tuning) or the deployment has no `ANTHROPIC_API_KEY` (a task is not offered a draft there, so only a request made by hand reaches this); sample text, for a deployment in mock mode or a test organization, is never refused for it. |
| `PUT /api/locations/:locationId/listings/:site` | A member gives the address of the business's own page on a site, the first time or in place of the one before. Takes `url`. Only its shape is checked and nothing is opened: it must be a page on that site or a subdomain of it, over https (an `http://` address, or one pasted without its start, is read as https), not the site's front page, and at most 500 characters once kept without the part after `#`. For `google.com` what is given is the review link Google gives a business, not a page: an address on `g.page` or on `google.com` or a subdomain of either, other than a front page, a search address (the path `/search`) or anything on `business.google.com`, with a sentence that says where the link is. Answers the listing (`site`, `url`, `set_by_email`, `set_at`). `site` is the name on the list of known sites, such as `bbb.org` or `google.com`, and only a site that lets a business ask for reviews has listings: any other name is 404. Any member of the location's organization: 404 to anyone else, the operator included. 409 `limit_reached` when the location already holds listings on 50 other sites, 422 `validation_failed` with a sentence for an address that is not such a page. |
| `DELETE /api/locations/:locationId/listings/:site` | A member takes the listing away; 204. 404 when there is none, for a site no task asks for a listing on, and to anyone who is not a member of the location's organization, the operator included. |
| `GET /api/locations/:locationId/line` | A location's line, for anyone who can read the location, the operator included: `{ line, html, can_replace }`, where `line` is its key, when the key was made and the last day (UTC) the line answered a check from the site, `html` is the line to paste (built from `APP_URL`) and `can_replace` is whether the caller is an owner or an admin. 404 to anyone else. |
| `POST /api/locations/:locationId/line/key` | An owner or an admin gives the location a new site key through `replace_site_key()`. The old key then belongs to nobody, so the line on the site counts nothing until the new one is pasted; what was counted stays, and the new key has answered no check. Answers the same shape as the read above. 404 to anyone who is not an owner or an admin of the location's organization, a plain member and the operator included. |
| `GET /api/locations/:locationId/visits` | A location's visits from assistants over the last 30 days (UTC, today included), added up in the database by `location_visits()`: `{ since, days, pages, other_pages }`. `days` is the count for each day and assistant that had any, `pages` the ten paths with the most visits, and `other_pages` the visits to pages past the fiftieth of their day, which are counted together. For anyone who can read the location, the operator included; 404 to anyone else. It is what the location's site reported: nothing is generated, on sample data or for a test organization. |
| `GET /api/locations/:locationId/analytics-visits` | Sessions from assistants on the location's website over the last 30 finished days, as the worker read them from its Google Analytics property, added up in the database by `location_analytics_visits()`: `{ source, since, through, days, pages, other_pages }`, the last three in the shape of `GET /visits`. `source` says where they come from (`analyticsSource`): `counted` (the property, and whether its connection is broken), `elsewhere` (another location with this website holds the property, named, and no count is sent), or why there are none (`sample`, `not_on_plan`, `no_website`, `not_connected`, `broken`, `not_matched`, `waiting`). Never added to what the line reported. On sample data, and for a test organization, the counts are the made-up ones. For anyone who can read the location, the operator included; 404 to anyone else. |
| `GET /api/locations/:locationId/fetches` | Fetches of the location's own website by known fetchers over the last 30 finished days (UTC), as the worker read them from its Cloudflare zone, added up in the database by `location_site_fetches()`: `{ source, since, through, read_through, days, pages, other_pages }`. `source` says where they come from (`fetchSource`): `counted` (the zone, and whether its connection is broken), `elsewhere` (the zone holding the website is matched to another location, named, and no count is sent), or why there are none (`sample`, `not_on_plan`, `no_website`, `not_connected`, `broken`, `not_in_zone`, `waiting`). `read_through` is the last day the zone was read through, null before its first read; `days` the count for each day and fetcher, `pages` the five pages each fetcher fetched most, and `other_pages` each fetcher's fetches of pages past the fiftieth of their day. On sample data, and for a test organization, the counts are the made-up ones. For anyone who can read the location, the operator included; 404 to anyone else. |
| `GET /api/locations/:locationId/found-answers` | Returns `months` and `sample_data`. Each row counts one answer and optional assistant for a local month over the last six months, including this month. Sample deployments and test organizations show generated answers. When available, `mentions` counts shown checks and those naming the business before and since the first completed invitation, falling back to the date review requests were enabled for older setups. The comparison cannot establish cause. Anyone who can read the location can read the report, including the operator. Others get 404. |
| `PUT /api/locations/:locationId/tasks/:taskId/page` | A member says where the page for a page task is, the first time or in place of the one before. Takes `url`. Only its shape is checked and nothing is opened: https, a page on the location's own website or a subdomain of it, not its home page, at most 500 characters once kept without the part after `#`; 422 otherwise. Answers the page (`recommendation_id`, `url`, `set_by_email`, `set_at`). Any member of the location's organization: 404 to anyone else, the operator included, and for a task that is not a page task. |
| `DELETE /api/locations/:locationId/tasks/:taskId/page` | A member takes the page's address away; 204. 404 when there is none, and as above. |
| `GET /api/locations/:id` | One location with its queries, latest scan, rates over recent scans, the sites those answers cited, the surfaces being checked, recommendations, the latest website check, the action plan, the owner's tasks (each with `draft_kind`, the kind of draft that can be written for it now, `note` for a task about a page somebody wrote and `listing` for one about a directory or a review site that does not let a business ask for reviews, in either case only while the task is still to do and only where this deployment can write one (sample data, which is a deployment in mock mode or a test organization, writes every kind; real data only a kind the build has instructions for, with `ANTHROPIC_API_KEY` set), and otherwise null, and its `draft` once one has been asked for; and `listing`, `{ site, url, review_url }` for a task about asking customers for reviews on a site that has listings, with `url` the business's own page there (on `google.com`, the review link Google gave) or null until a member gives it, and `review_url` where a customer writes a review, null until there is a listing and on a site whose form address is not known, and null for every other task; and `cited_page`, what the latest scan's cited-page check found on the page an answer cited for a directory task's site, null for every other task and until a scan has read it), where the organization's month of drafts stands (`drafts`: `allowed`, null when the plan includes none, `used`, and `resets_on`, the first of next month in UTC), the connected accounts it is matched to (`connections`), its open alerts (`alerts`: not cleared, not dismissed, and, for a drop, not about a prompt since retired or set aside), its page tasks (`page_tasks`: a page to publish for each prompt no answer named the business for, none for a prompt retired or set aside until it is restored but one already marked published, which stays and says which, and that the scans no longer ask it, with the counts of answers before the task was marked done and since, its `draft_kind` and `draft` as a task has them, and where the page is once a member said), and the fix for a page with no structured business details (`details_fix`: whether a member marked it done, whether a scan has looked since, and how many answers cited the business's website before the mark and since; null until the check has found them missing). |
| `PATCH /api/locations/:id` | Replace a location's details with a whole location body, as when adding one; a field left out goes back to blank or its default, except `what_we_do` and `time_zone`, which stay as they are when the body leaves them out (a blank one clears it), so a page opened before the field existed cannot wipe it. The same checks as adding. |
| `POST /api/locations/:id/activate` | Brings a location the plan paused back into use. Takes `instead_of`, the location in use that is paused in its place, when the plan has no room; 409 with the reason without one. 404 to a non-member. |
| `DELETE /api/locations/:id` | Delete a location and its history. |
| `POST /api/locations/:id/queries` | Add a prompt or keyword to track; the text needs letters (three for a prompt). Adding one that was retired or set aside restores it. |
| `PATCH /api/queries/:id` | Retire a tracked query, or restore it. Its results are kept. |
| `PATCH /api/recommendations/:id` | Mark a recommendation open, done or dismissed (`status`), and/or say its work was done or undone (`acted`, a boolean; also how a member marks the structured business details as on the page). 409 `limit_reached` for `acted` on a task an action did: that mark stays. |
| `GET /api/locations/:id/scans` | The last 30 scans for a location. |
| `POST /api/locations/:id/scans` | Queue a manual scan. 409 if one is already under way, which the database enforces. |
| `GET /api/scans/:id` | One scan with its results. |

## Data model

The migrations in `supabase/migrations/` define everything. An organization being closed has `closing_at` set, and from then on the helpers every policy asks answer no for it.

| Table | Holds |
| --- | --- |
| `organizations` | The tenant. Holds its usage limits (locations, active prompts per location, manual scans a calendar month) and its plan settings (which plan it is on, whether a report is emailed, how many days apart it is scanned, on which surfaces, which of them on a stronger model (`stronger_surfaces`), and its allowances). |
| `terms_acceptances` | Each owner’s accepted versions and timestamps. Account settings links to the dated terms. |
| `platform_roles` | What an account is to the product as a whole (`operator` or `test`). A user reads only their own row, the operator reads all; rows are written with the secret key. An organization made by a `test` account is flagged `is_test` and scans on generated data. |
| `memberships` | Which users belong to an organization, as `owner`, `admin` or `member`. No API role writes it: it changes only through the invitation functions, which keep the organization an owner. |
| `invitations` | An owner's invitation of an address as an `admin` or a `member`: who sent it last, when, when it expires (14 days after it was last sent) and how it ended (`accepted`, `declined` or `cancelled`). Read by the organization's owners and the operator; written by no API role, only by the functions that invite, send again, cancel, accept and decline. |
| `locations` | A business at an address, with what its owner says it does in a few sentences (`what_we_do`, at most 600 characters), and the IANA name of its time zone (`time_zone`, such as `America/Chicago`, none until someone sets it; nothing reads it but review requests, which refuse to turn on for a location without one and are timed and sent on its clock). How often it is scanned is its organization's plan's to say, and each read of it carries `next_scan_at`, when the daily run that will next scan it starts, which `next_scan_at()` works out and nothing stores (null when no scheduled run would scan it). It also holds the point its Google results are checked from (`latitude`, `longitude`, `point_source`, `address` or `city`, and `geocoded_from`, what was looked up to find it), which the Worker finds and writes and no API role can change. |
| `tracked_queries` | The prompts and keywords checked for a location. An inactive one, retired by its owner or set aside by the plan (`set_aside_by_plan`), keeps its results and is skipped by scans. |
| `scans` | One run for a location: its trigger, status, whether it ran on sample data, the score over the window it closed, the tier asked on each surface (`tiers`), the check of the location's website it made (`site_check`) and the cited-page check it made for directory tasks (`cited_pages`, written by the Worker alone; a member's insert refuses it). |
| `scan_results` | One row per query and surface: its `tier` (`standard` or `stronger`), named or not, `shown` (false when Google showed nothing for the search), position, who else was named, and the phone numbers the answer gave for the business (`phones`, in international form, read as the scan finishes since only an excerpt of the answer is kept). |
| `recommendations` | What a scan suggested, whether the user has dealt with it, when a member said they did the work, or an action did it (`acted_at`, which no scan changes), and the action that did it (`acted_by_action`, which a member cannot clear). |
| `alerts` | Something measured that changed at a location in a way its owner would want to know, kept from the scan that raised it. Its kind (`drop`; a first sighting, `competitor` or `site`; or `phone`, a number the answers give for the business that is not the one on file), for a drop the prompt, surface and `tier` it is about, the counts it rests on (`facts`), when it began (`since`) and the scan that raised it; whether that scan ran on sample data (`sample_data`), since sample and real alerts are kept apart. The Worker clears it, with a reason (`named_again` or `not_tracked` for a drop, `old_news` for a first sighting, `no_longer_given`, `now_on_file` or `not_tracked` for a phone number), when a later scan shows it has ended or it is no longer news; a member dismisses it, which records who, as the address they had then, and when, and does not clear it (a dismissed phone number is never cleared, so it is never raised again). `subject` is the Worker's bookkeeping, so one alert is current for a thing. `told_at` and `cleared_told_at` are when the organization's owners were emailed that it was raised, and that it ended (only for one they had been told of); no route sends them. Read by whoever can read the location and by the operator; written by no API role directly, only by the Worker's `complete_scan()` and, for a dismissal, `dismiss_alert()`, which answers a member of the location's organization alone, and its secret key alone writes the two told columns. The Worker alone calls `seen_before()`, which reads what a location's earlier scans named and cited, so that a first sighting is said of the whole record. Deleted with its location. |
| `audits` | A shareable audit: the business, its prompts, the results as each prompt finishes, and its token, expiry and revocation. Belongs to no organization; only the operator can read it through the API. |
| `operator_actions` | What the operator changed or made, one row per action, with who and what: an organization's limits before and after, a plan's settings or prices before and after, the audit made, a business verification decision, a step on a privacy request, by its reference, a step on a review request suspension, with the other organizations it reached, a step on a review request incident, or a quarterly review. Written only by the function that does it; only the operator can read it through the API. |
| `plans` | What is on sale: a monthly price for the locations a plan includes, a price for each extra location, its limits and its allowances. Read by everyone; written by no API role. An organization's `plan_key` names its plan, or is null when its limits were set by hand. |
| `allowance_kinds` | The kinds of work a plan can include, each counted (a number a month for each location) or not (included or not). A plan's or an organization's allowances may name only these, and the database refuses any other. Nine exist: `drafts`, counted, which every paid plan includes and the free plan does not (the migration `20261012180000_drafts_on_plans.sql` set the numbers the plans started with, and gave an organization already on one its plan's, leaving a test organization's and any other limit an operator set for it); `visits`, included or not, which every paid plan includes and the free plan does not, and which a Google Analytics connection needs (the migration `20261013220000_visits_shown.sql` put it on the paid plans and gave it to an organization already on one, leaving a test organization, which already had it, and any other limit an operator set for it); `wordpress` and `hosted_pages`, included or not, which the connections of those kinds need; `stronger_models`, included or not, which Enterprise includes (the migration `20261017000000_stronger_models.sql`; the plans' older `stronger_models` column stays until no Worker reads it); and `google_results`, included or not, on no plan, which a scan needs to check the Google surfaces (the migration `20261019000000_google_results.sql`; the operator can give it to one organization); and `standing_permission`, included or not, which Pro, Enterprise and test organizations have (the migration `20261021000000_standing_permission.sql`, which gave it to an organization already on one of those plans); and `fetches`, included or not, which a Cloudflare connection needs and which the migration `20261024000000_cloudflare_kind.sql` put on no plan, leaving it to the operator (test organizations have it); and `review_requests`, counted, which review requests need and which the migration `20261104000000_review_requests_kind.sql` put on no plan, leaving it to the operator (test organizations have it; a review request takes from it when the worker carries it out). Read by everyone; written by no API role. |
| `allowance_use` | How much of each counted allowance an organization has used in a calendar month (UTC). Read by the organization's members and the operator; updated through `claim_allowance()` and `release_allowance()`. For verified sample invitations, `reconcile_sample_delivery()` counts a timely confirmation once against the scheduled UTC month. |
| `plan_prices` | Every set of prices a plan has been sold at (the plan's price, its extra-location price and, optionally, its stronger-model price for each location, in cents, with the Stripe price IDs, one stronger price for each assistant). The newest is also on the plan's row. A subscription is matched to its plan by any of them. Read by anyone signed in, not by a visitor; written by no API role. |
| `price_changes` | One announcement per plan: the price version subscribers move to, the day it takes effect, and when it was reminded, called off or completed. Read by anyone signed in; written by no API role, only by the operator's functions. |
| `closings` | An account being closed: the organization (no foreign key, so it outlives it), how far the worker has got, and until the closing email goes the addresses and notes it needs. After that only a SHA-256 of the owner's email address and the day, kept thirty days so that an organization made from that address starts with its free first scan used. Row-level security is on with no policy and no grant to any API role: only the Worker reads or writes it. |
| `price_change_notices` | One row per organization in an announcement: when it was told, reminded, told it was called off, moved, or skipped. Read by the operator; written only by the Worker. |
| `limit_changes` | One announced reduction per plan: what goes down (each limit's, and each allowance's, `from` and `to`), the day it is made, and when it was reminded, called off or completed. Read by anyone signed in; written by no API role, only by the operator's functions and the Worker's. |
| `limit_change_notices` | One row per organization in an announcement: when it was told, reminded, told it was called off. Read by the operator; written only by the Worker. |
| `subscriptions` | An organization's Stripe customer and subscription IDs and the status Stripe last reported. Also the subscription its owners were last thanked for by email. Written only by the Worker, from the webhook; no API role can write it. The operator reads it directly, an owner through `billing_state()`. |
| `connections` | An organization's standing sign-in to an outside account: its kind (`sample`, `wordpress`, `hosted_pages`, `cloudflare`, `google_analytics` or `review_requests`), a label, the location a WordPress one was made from until its first sync matches it (`for_location`), and its status (`working`, `broken`, `paused`, `removing` or `removed`). Records who connected it and who asked for its removal, as the addresses they had then, and when, and whether it was removed because someone asked or because its plan had not included it for thirty days (120 for an answer subdomain) or, for an answer subdomain, it never started working, or its location was removed, or its account is being closed (`removal_reason`: `asked`, `plan`, `unclaimed`, `location` or `closing`). A broken one records why (`refused` or `failing`), when, and how many days in a row a sync has failed; a paused one records since when. Also when its owners were told it broke and when they were reminded. Also when the Worker last read it (`last_synced_at`) and what its sign-in reaches, as that sync found it (`choices`, a list of `id` and `label`; cleared on removal). The row stays after removal, as the record. Read by the organization's members and the operator; written by no API role directly, only through `create_connection()`, `turn_on_review_requests()` and `request_connection_removal()`, which answer an owner or admin alone, the trigger that starts the removal of a location's review requests when the location is deleted, and the Worker's `record_connection_sync()`, `record_connection_failure()`, `expire_paused_connections()` and `finish_connection_removal()`, and `fit_connections_to_plan()`, which pauses and restores them when an organization's allowances are set. |
| `connection_locations` | Which of a connection's choices is a location's: one account of a kind for a location, and one location for each thing an account reaches. Read by whoever can read the location and by the operator; written by no API role directly, only through `match_connection_location()` and `unmatch_connection_location()`, which answer an owner or admin of the connection's organization alone and refuse a Cloudflare zone and a Google Analytics property, and `turn_on_review_requests()`, which matches review requests to their location as it turns them on, and, for a Cloudflare connection, the Worker's `match_cloudflare_zones()`, which matches each zone to the location whose website it holds (one zone, one location: the one made first where several share the website, the longest zone first), and, for a Google Analytics connection, the Worker's `match_analytics_properties()`, which matches each property to the location whose website a web stream of it measures (one property, one location: the one made first where several share the website, and none where another location with that website already has a property). For a Cloudflare match, `read_through` is the last day (UTC) its fetches were read through, written only by `record_site_fetches()`; for a Google Analytics match, the last day its sessions were read through, written only by `record_analytics_visits()`. Deleted when the connection's removal finishes. |
| `answer_subdomains` | An answer subdomain, one per connection of the `hosted_pages` kind and one per location: its location (removed with the location), the hostname, the target its record must point at (a name of the connection's own under `pages.nearcited.com`), what the name last pointed at, when the worker last checked, when it was registered and when it went live, whether the home page links to it, and the Cloudflare ID of its custom hostname and when the owners were told it was live and when they were told it was paused (`pause_told_at`), which the worker keeps to itself. A hostname is held by one live connection at a time. Read by the organization's members and the operator, on every column but those; written by no API role directly, only through `create_answer_subdomain()` (an owner or admin of the location's organization alone, which also makes the connection and refuses a location without a website), and the Worker's `record_answer_subdomain_check()`, `answer_subdomains_to_check()`, `expire_unclaimed_answer_subdomains()` and `answer_subdomains_paused_untold()`. `create_connection()` refuses the `hosted_pages` kind and a WordPress connection for a location whose pages are hosted; `finish_connection_removal()` lets the name go; deleting the location removes its subdomain. |
| `business_reviews` | Restricted manual decisions, verification evidence and a fingerprint of the business reference. Only the operator can read evidence through user policies. Removed with the organization. |
| `review_links` | Transaction declarations, random tokens, Google forms, local days, zones and optional business review references. Simulations also record verification, the linked action, the reserved time, any release, the provider message ID when known, and when one was withheld because the customer had already been asked. No direct API access. Removed with the location. |
| `review_consents` | Verified sample choices and outcomes for disputes. Only the Worker can match an invitation and mailbox against its keyed fingerprint. The simulated provider keeps a business-specific match and time for duplicate checks, excluded from lookups, and for twelve months a privacy request finds its records by that match. `corrections` lists what the customer had corrected, beside what was first recorded. Evidence survives account deletion and stays out of exports. See [ADR 0037](docs/adr/0037-consent-evidence-outlives-the-customer-contact.md) for the proposed retention term and legal holds. |
| `review_addresses` | The `@example.test` address typed for one simulated review request, by its verification receipt, with its location and the time it is deleted at the latest. Deleted sooner when the request is sent, cancelled, declined or expires, on the fifth wrong code, and when the location's review requests stop or are suspended or its business review no longer stands. No direct API access: only the Worker's winning handoff receives it. Not in the owner's export. |
| `review_stop_config` | A single digest maintained by the database owner. No API role can read or change it directly. The stop function checks it on each write. |
| `review_mail_choices` | Restricted synthetic verification receipts with keyed mailbox fingerprints. The cleanup removes them after 32 days. Cancellation works independently of the offer. |
| `business_review_stops` | Restricted opt-outs matched to verified sample business identities across locations and account recreation. A verified customer's resubscription lifts one. Live retention requires separate approval. |
| `privacy_requests` | What a verified mailbox asked the privacy center for (`access`, `correction` or `deletion`) and each opt-out it lifted (`resubscribe`). Holds a business key, the keyed mailbox fingerprint, a fixed correction subject, the one review request a correction is about, the resubscription wording's version and dates. No direct API access: the Worker's `privacy_center()` adds to it, and only it, `privacy_record()`, `privacy_help()` and the operator's functions read it. Survives account deletion. The cleanup removes a row after three years, a proposed term, unless a documented hold keeps a `resubscribe` row as evidence (`privacy_request_hold()`, service role only). |
| `privacy_cases` | One row per request in `privacy_requests` that needs an answer: its deadlines, jurisdiction, lookups, suspected breach, outcome, what was kept, its appeal, and the receipts and invitations it is about until no appeal can be made and no suspected breach is still to be assessed. No direct API access. Deleted with its request. |
| `privacy_case_help` | Whose help a privacy request needed (the business's owner, Supabase, Cloudflare or Resend), when they were asked and when they answered. No direct API access. |
| `review_suspensions` | Each time review requests were suspended at a location, an organization or everywhere, by the operator or by a failed safeguard: the reason, who and when, whether it ended access for good, and who lifted it, when and why. Keeps the fingerprints of the verified businesses it was made against, so it follows them to another account. Deleted with its organization. No direct API access. The owner's export holds those made against the organization, without the fingerprints or who decided. |
| `review_incidents` | Each failed safeguard around review requests: its kind and severity, where it applies, random references to the requests involved, the suspension it made, and when each step was taken. Outlives its organization and location, without their names. No direct API access. |
| `review_appeals` | An owner's appeal against a suspension, in their own words, when it is due an answer, and the operator's dated decision. Deleted with the suspension. No direct API access. In the owner's export, inside the suspension. |
| `marketing_routes` | Owner-provisioned sample business, merchant secret digest, verification time and completion window. No direct API access. |
| `marketing_stops` | One sample customer reference per business and mailbox fingerprint, with a stable request ID, deadline and progress timestamps. No direct API access. |
| `merchant_setups` | Progress, timestamps and approved email wording edition for each review, owner and agreement version. Removed with the business review. |
| `business_holds` | Separately authorized restriction fingerprints, basis and expiry. Service role only. No automatic retention on closure. Expired entries cease matching and the cleanup removes them. |
| `review_request_settings` | A location's review requests, one row per connection of the `review_requests` kind: its organization, its location (cleared once the location is deleted), the name of its receipt address (32 hex characters, written out as `receipts+<name>@nearcited.com`, never two rows the same) and when that was made, the site a customer is asked to review the business on (`google.com`, `bbb.org` or `trustpilot.com`), the address a reply goes to, and when they were turned off and the address let go (`released_at`). A location has them on once at a time. Read by the organization's members and the operator; written by no API role directly, only through `turn_on_review_requests()` (an owner or admin of the location's organization alone, which also makes the connection and its match, and refuses a plan without the allowance, a location with no time zone or a confidential category, a call without the owner's confirmation, and a site where the location has no listing with a review form) and `replace_receipt_address()` (the same callers), and `finish_connection_removal()`, which lets the address go. `create_connection()` refuses the kind; deleting the location starts its removal. In the owner's export, as `review_requests`. |
| `receipt_senders` | An address that sends receipts to a location's receipt address: its organization and location, the address (shown whole: a sender is not a customer), its status (`waiting`, `confirmed` or `declined`), when it was first seen, who confirmed or declined it, as the address they had then, and when, and `untold`, true while it waits with a receipt held that the owners were not told of. One row for a location and an address. Read by the organization's members and the operator; written by no API role directly, only by the Worker's `receive_receipt()`, which adds a sender as `waiting` the first time it is seen, and `confirm_receipt_sender()` and `decline_receipt_sender()`, which answer an owner or admin of the organization and no one else, the operator included, and only for a sender still waiting. Deleted with its location. |
| `customer_contacts` | A customer's address and the day of their job (in the location's time zone), from one copied receipt: its organization, location and sender, `masked` (a generated column, `j•••@gmail.com`), the status (`held` until its sender is confirmed, then `ready`), `sample_data` for made-up ones and when it was received. One row for a location, an address and a day. `address` is granted to no API role, the operator included: members and the operator read every other column, and no route or wire type carries it ([ADR 0031](docs/adr/0031-a-customer-contact-is-read-only-by-the-worker.md)). Written by no API role directly, only by the Worker's `receive_receipt()`; `confirm_receipt_sender()` makes a sender's held contacts ready, `decline_receipt_sender()` deletes them, and the Worker's `drop_expired_held_contacts()` deletes any held seven days. The Worker's `review_contacts_to_ask()` lists ready contacts with no review request yet, their addresses and their original sample flags, and `propose_review_request()` proposes one or deletes the contact (asked within twelve months, opted out, the week after the job over, or the month's allowance spoken for). A contact is deleted as its request is sent, declined or lapses, and the Worker's `drop_spent_contacts()` deletes one whose request failed, or that nobody was asked about, once the week after the job is over; the request stays, with `contact_id` cleared and "a customer" in place of the masked address in its summary. When a location's review requests are turned off, paused because the plan stops including them, or removed with the location, a trigger on `connections` (`stop_review_requests`) deletes every contact of the location at once, held ones included, and a suspension does the same at each location it reaches; the fingerprints in the next three tables are kept. Not in the owner's export. Deleted with its location. |
| `asked_addresses` | Whom an organization asked for a review: a keyed fingerprint of the address (an HMAC with a key derived from `CONNECTIONS_KEY`, which cannot be read back), when it was last asked and the request that asked it. One row for an organization and a fingerprint; an address asked within twelve months is not asked again by any of its locations. Kept when the contact is deleted. Row-level security is on with no policy and no grant to any API role, the operator included: written only by the Worker's `mark_asked()` once a request went, and read only by its `asking_record()` and `propose_review_request()`. Deleted with its organization. |
| `opted_out_addresses` | Organization-wide stops recorded by `opt_out_address()` using keyed fingerprints. A resubscription lifts one only where it covers that business alone. Deleted with the organization. No direct API access. |
| `stopped_addresses` | Global hard bounces and complaints recorded by `stop_address()`. The first reason survives account deletion. No direct API access. |
| `receipt_drops` | How many receipts copied to a location were dropped on a day (UTC), by reason (`unauthenticated`, `not_on`, `declined_sender`, `no_customer` or `several_customers`), and the customers not asked because the month's allowance of review requests was spoken for (`allowance_used`); nothing else of them is kept. Read by the organization's members and the operator; written only by the Worker's `record_receipt_drop()`, `receive_receipt()` and `propose_review_request()`. Deleted with its location. |
| `found_answers` | How many customers who followed a review request gave each answer to "How did you find us?" at a location in a month (its first day, in the location's time zone): the answer (`assistant`, `search`, `someone_they_know`, `been_before`, `something_else` or `skipped`), for an assistant answer which one (the five of `visits` or `other`) or none where the customer did not say, a count, and `sample_data` for made-up answers. Nothing about who answered. Never added to `visits`. Read by the location's members and the operator; a caller who is not signed in reads nothing and no API role writes it. Written only by the Worker's `record_found_answer()`, and read through `location_found_answers()`, as the caller. Anyone holding a link can tap anything, so nothing is worked out from it. In the account's download; deleted with its location. |
| `found_answered` | The review requests whose found answer was counted, so that a request counts once, and when; nothing of what was answered. Row-level security is on with no policy and no grant to any API role, the operator included: written only by the Worker's `record_found_answer()`. Deleted with the request. |
| `found_question_counts` | For the deployment by month (UTC), how many opened the question on the way to the review form and how many went on to the form, answering or not; made-up answers are not counted. Belongs to no organization. Read by the operator alone; written only by the Worker's `record_found_opened()` and `record_found_answer()`. |
| `hosted_pages` | A page served on an answer subdomain: its connection and location, the page task and action it came from, its address (`slug`, one live page per address on a subdomain), title, the copy as approved (at most 20,000 characters), when it was published and when it was taken back (the row stays, so its address answers that it is gone). Read by the location's members and the operator; no API role writes it directly, and a caller who is not signed in reads nothing from the table. Anyone reads a live page only through `hosted_page(host, path)`, which the Pages Worker calls with the publishable key and which answers only for a live answer subdomain, with what the page shows anyway, or, for a subdomain paused more than thirty days, where to send the visitor instead (the location's website). Written only by the Worker, through `publish_hosted_page()` and `take_back_hosted_page()`, for an approved or taking-back action of the `hosted_page` kind. |
| `hosted_page_fetches` | How often a known fetcher read a hosted page on a day: the page, its location, the day (UTC), the fetcher (one of ten the table's check names, the same as `PAGE_FETCHERS`) and a count of 1 to 1,000; one row for a page, a day and a fetcher. Read by the location's members and the operator; a caller who is not signed in reads nothing and no API role writes it. Counted only by `record_page_fetch()`, which the Pages Worker calls with the publishable key: it takes its own day, counts only a live page on a live answer subdomain and a known fetcher, stops at 1,000 a day for a page and fetcher, and tells the caller nothing. Anyone can claim to be a fetcher, so the count can be padded and nothing is worked out from it. `location_page_fetches()` adds it up for a location, as the caller. |
| `site_fetches` | How often a known fetcher fetched a page of a location's own website on a day, as its Cloudflare zone estimated it: the location, the day (UTC), the fetcher (the same ten as `hosted_page_fetches`), the path (from its first slash, without a query, at most 200 characters, or empty for the fetches of every page past the fiftieth of a day, counted together), a whole count, and `sample_data` for made-up counts. No row is a request: nothing about one is kept. Read by the location's members and the operator; a caller who is not signed in reads nothing and no API role writes it. Written only by the Worker's `record_site_fetches()`, which replaces the days it is given, keeps only known fetchers, bounds a location's pages a day, and for a zone's read writes nothing unless the zone is still matched to the location through a working or failing connection. Read added up, never row by row, by `location_site_fetches()`, as the caller. Anyone can claim to be a fetcher, so nothing is worked out from it. Kept as long as its location. |
| `analytics_visits` | How many sessions an assistant sent to a page of a location's own website on a day, as its Google Analytics property reported: the location, the day (in the property's own time zone), the assistant (the same five as `visits`), the path (from its first slash, without a query, at most 200 characters, or empty for the sessions of every page past the fiftieth of a day and those Google names no page for), a count, and `sample_data` for made-up counts. No row is a session: nothing about one is kept. Never added to `visits`. Read by the location's members and the operator; a caller who is not signed in reads nothing and no API role writes it. Written only by the Worker's `record_analytics_visits()`, which replaces the days it is given, keeps only known assistants, bounds a location's pages a day, and for a property's read writes nothing unless the property is still matched to the location through a working or failing connection. Read added up, never row by row, by `location_analytics_visits()`, as the caller. Nothing is worked out from it. Kept as long as its location. |
| `connection_secrets` | A connection's sign-in, sealed by the Worker. Row-level security is on with no policy and no grant to any API role, the operator included: only the Worker reads it, and the row is deleted when a removal finishes. |
| `connection_kind_allowances` | The allowance an organization needs for a kind of connection; a kind not listed needs none, and the sample kind needs none, `wordpress` needs the `wordpress` allowance, `hosted_pages` the `hosted_pages` one, `cloudflare` the `fetches` one, `google_analytics` the `visits` one and `review_requests` the `review_requests` one. Row-level security is on with no policy and no grant to any API role, the operator included: only the database's own functions read it. |
| `actions` | What the product does outside itself for a location: what it would do, what was there when it was proposed, the text and whether a rule or a model wrote it, and its status (`proposed`, `approved`, `done`, `failed`, `declined` or `lapsed`). Records who approved or declined it, as the address they had then, and when; the text as approved, when a member changed it; how it ended, with the reason for a failure; the failed action it was asked for again from (`retry_of`), and the done action it takes back (`takes_back`). `told_at` and `waiting_told_at` are when the organization's owners were told it had been carried out, and that it was waiting for a yes. What it replaced is dropped once its kind says it may be kept no longer, and when is recorded (`seen_dropped_at`). A receipt-based review request also has `contact_id`, the customer contact it asks (cleared when the contact is deleted), `not_before`, 10:00 in the location's time zone the morning after the job, and `due_at`, which a trigger (`set_action_due_at`) keeps while it is approved: `not_before`, or the next 10:00 when it was approved later. Its `lapses_at` is 10:00 seven days after the job, not fourteen days. A verified invitation instead lapses if unanswered by its reserved time. `review_batch` groups the invitations a member approved together. `review_delivery` tracks the simulated outcome without exposing provider IDs. A lapsed action says why (`lapse_reason`): nobody answered (`expired`), what was there changed (`out_of_date`), or, for a review request still waiting, its location's review requests stopped (`turned_off`) or they were suspended (`suspended`). Five more columns are the Worker's bookkeeping, and no route sends them: `subject` and `basis`, so that one action is open for a thing and a declined one is not proposed again until what it rests on changes; `recommendation_id`, the task it does the work of; `seen_until`, the day what it replaced may be kept until; and `allowance_month`, the month whose allowance it holds one of. An action approved under standing permission has no approver: `approved_under` names the permission, with `approved_under_by_email` and `approved_under_at` for who gave it and when; `always_asks` marks one that waits for a yes whatever permission stands. Read by whoever can read the location and by the operator; written by no API role directly, only through `approve_action()`, `approve_review_requests()`, `decline_action()`, `retry_action()` and `take_back_action()`, which answer a member of the location's organization alone, and the Worker's `propose_action()` (which approves a proposal at once under a standing permission) and `propose_review_request()`, `claim_action()` (which refuses an action before its `due_at`, puts an action back to waiting where the permission that approved it has ended, and refuses an action while `organization_held()`, Worker only, says its owners have gone 36 hours untold of one), `finish_action()` (which gives back what was taken from the allowance when the action ends undone, marks the task when it is done and clears it when a take-back is), `lapse_actions()` and `drop_expired_seen()`, the verification and release triggers on `review_links`, `sample_review_handoff()`, `reconcile_sample_delivery()`, `settle_sample_reviews()`, `lapse_suspended_reviews()` (any suspension lapses waiting requests through `end_suspended_reviews()`), and the `stop_review_requests` trigger on `connections`, which lapses a location's waiting review requests when they stop, and its secret key alone writes the two told columns. Deleted with its location. |
| `standing_permissions` | An owner's or admin's yes in advance to every action of one kind, for the organization: one row each time it is given, with the kind, who gave it (as the address they had then) and when, and when it ended, by whom and why (`end_reason` `switched_off`, `taken_back` or `plan`), and the action whose take-back ended it. One stands at a time for a kind. `given_told_at` and `ended_told_at` are when the owners were told, and no route sends them. Read by the organization's members and by the operator; written by no API role directly, only through `give_standing_permission()` and `end_standing_permission()`, which answer an owner or admin of the organization alone (the operator gets nothing), and by the database itself when a member takes back an action done under one or the plan stops including it; the Worker's secret key writes the two told columns. Deleted with its organization. |
| `action_kind_terms` | What each kind of action is held to: the allowance it takes from, if any, how many days what it replaced may be kept, if limited, and whether it can be taken back (`can_take_back`, false for `review_request`, which `take_back_action()` refuses). Row-level security is on with no policy and no grant to any API role, the operator included: only the database's own functions read it. |
| `sample_listings` | What the sample account's listings say (an opening line): the outside world for the sample kind of action, which has none. Row-level security is on with no policy and no grant to any API role, the operator included: only the Worker reads or writes it. |
| `drafts` | Wording written for one of a location's tasks (a recommendation): one row for a task, and asking again replaces what it holds. Where the ask in hand stands (`status` `asked`, `written` or `failed`; who asked, as the address they had then, and when; why the last ask wrote nothing, as `failure`), and the draft last written, which stays while another is being written and when that fails: its `kind` (`note`, `listing` or `page`), its `text` (up to 4,000 characters), when it was written, whether it is sample text (`sample_data`), and the model that wrote it, null for sample text, which no route sends. `writing_since`, `attempts` and `allowance_month` are the Worker's bookkeeping, and no route sends them: whether a worker is on it, which try this is, and the month whose allowance it holds one of. Read by whoever can read the location and by the operator; written by no API role directly, only through `ask_draft()`, which answers a member of the location's organization alone (the operator and the Worker get no row), and the Worker's `claim_draft()`, which takes one from the month's allowance, and `finish_draft()`, which keeps what was written or gives the allowance back when nothing was. Deleted with its task and with its location. |
| `prompt_pages` | Where the page for one of a location's page tasks is, as a member gave it: one row for a task (`recommendation_id`, unique), an https address of at most 500 characters, who set it (as the address they had then) and when. That it is on the location's own website is the API's to check, and nothing opens it. Read by whoever can read the location and by the operator; written by no API role directly, only through `set_prompt_page()` and `remove_prompt_page()`, which answer a member of the location's organization alone and, for the first, only for a `page:` recommendation (the operator and the Worker get no row). `action_id`, when the page is one the product published: the action that did it, which keeps the link until that action is taken back (taking it back deletes the row). `keep_published_page()` writes that row and is called by the Worker alone; it keeps https addresses of at most 500 characters only, and `set_prompt_page()` clears `action_id`, since an address a member gives is theirs. Deleted with its task and with its location. |
| `listings` | The address of a location's own page on a site, as a member gave it (on `google.com`, the review link Google gives a business): one row for a location and a site, kept for the location and not for the task that asked for it. `site` is the name on the list of known sites in lower case (`bbb.org`, never `www.bbb.org`), `url` is an https address of at most 500 characters, and who set it (as the address they had then) and when are kept. A location holds at most 50. The database holds to the address's form and the count; that the site is one a task asks for a listing on, and that the address is a page on it (on `google.com`, a link of Google's), are the API's to check, and nothing opens the address. Read by whoever can read the location and by the operator; written by no API role directly, only through `set_listing()` and `remove_listing()`, which answer a member of the location's organization alone (the operator and the Worker get no row, and a call to remove one answers false). Deleted with its location. |
| `visit_lines` | A location's line: the `key` the line on its own site carries (32 characters of hex, made with the location by a trigger, and no secret, since it is in the site's source), when it was made (`key_made_at`, which an owner or admin replacing the key resets) and the last day (UTC) the line answered a check from the location's own site (`checked_on`). Read by whoever can read the location and by the operator; written by no API role directly: a trigger makes it with the location, and only `check_visit_line()`, which answers anyone holding the key, and `replace_site_key()`, which gives the location a new key (and a new `key_made_at`, with `checked_on` cleared) and answers an owner or an admin of the location's organization alone, change it. Deleted with its location. |
| `visits` | The visits from an assistant that a location's own site reported: one row for a location, a day (UTC), an assistant (`chatgpt`, `gemini`, `perplexity`, `copilot` or `claude`) and a page, with how many (`count`). The page is a path of at most 200 characters without what follows a question mark, or empty for the visits to every page past the fiftieth of a day, which are counted together. No row is a visit: there is no time of day and nothing about the visitor. Read by whoever can read the location and by the operator; no caller who is not signed in can read it, and no API role writes it directly, only `record_visit()`, which answers anyone holding a location's key. A location can hold up to 255 rows a day, so the counts are read added up and never row by row, by `location_visits()`: a plain function that runs as the caller, so it adds up only what the caller may read (a member's own location, or everything for the operator) and is callable by no one who is not signed in. Deleted with its location. |
| `provider_usage` | What the providers used for a scan or audit prompt, or for writing a draft, per surface and model: calls, input, cached input and output tokens, searches. A draft's use names the draft and the organization and no surface, which is null. Outlives the scan, audit, draft or organization it describes. Written only by the Worker; only the operator can read it through the API. `GET /api/operator/spend` prices it and the operator's view shows it, a draft's under its organization. |

Usage limits are enforced by database triggers, so they hold for the API and for anyone calling
the database directly. Going over one returns 409 `limit_reached` with a message that names the
limit and its value.

Row-level security policies on every table are the authorization layer. Signed-in users can
insert one kind of scan row, a queued manual scan for a location they can see; results, scores,
recommendations and alerts are written only by the worker, through `complete_scan()`. A member may
change two things on a recommendation and nothing else: its status, and whether its work was done
(not once an action did it). The one thing a member may do to an alert is dismiss it, and the one
thing a member may do to a draft is ask for it. The two things a member may do to a listing are give
it and take it away, each through a function. A visit from an assistant is counted by
`record_visit()` for whoever holds the location's site key, signed in or not, and no member writes
the count; it is read added up, by `location_visits()`, as the signed-in caller. Only an owner or an
admin can give the location a new key, through `replace_site_key()`. Fetches of a location's own
site are written only by the Worker, through `record_site_fetches()`, and read added up, by
`location_site_fetches()`, as the signed-in caller, and a location's sessions from assistants, as its
Google Analytics property reported them, the same way, through `record_analytics_visits()` and
`location_analytics_visits()`. A found answer is counted only by the Worker, once a request,
through `record_found_answer()`, and read added up by `location_found_answers()`, as the
signed-in caller.

`audits` is the exception to "every row belongs to an organization". Its table is closed to
signed-in and anonymous users alike, except that the operator can read it; the Worker and the owner's script use the secret key, and a
reader gets one audit only by its token, through the `get_audit()` function.

## Tests

- **`packages/shared`**: name matching, mention detection, scoring, recommendation rules,
  the operator's overview (what needs attention, each organization's last scan and the accounts),
  plans (subscribers, charges and the effect of a lower limit), input
  validation, the tuning schema (a file without the draft settings included), its defaults and prompt rendering, audits, cited sources, the
  on-page check, the `robots.txt` reading (which group applies, longest rule wins), the cited-page check (which pages are read, what a page shows for the phone and address, and the sentences for it), the action plan, the structured business details block (what it states, what it leaves out, and that no detail can close its script element) and the fix for a page without it (unmarked, marked, and the answers that cited the business's website before and since), and the alert rules (when a drop, a first sighting or a phone number is raised and when it clears), and which phone numbers an answer gives for the business (none read from a link's address), and an answer read as its words (a Markdown link as its words, and the quote cut from them), and the draft rules (which tasks have a draft and of which kind, which of those a task is offered where only some kinds can be written, what one is written from, the check for a number, web address or email address in a draft that nobody gave, and where a month of drafts stands), and the listing rules (which sites a task asks for a listing on, Google among them; which pasted addresses are kept, which are changed to https and which are refused, and for Google which are taken as its review link; and which tasks carry one), and the request an owner sends a customer (its wording, that it asks for no good review and offers nothing, the name each review site goes by, held to the list of sites a task asks for reviews on, and the business's name tidied of stray spaces and not closed with a full stop twice), and the words on the card an owner prints (the business's name, the site named, how to use the code, and that it asks for no good review and offers nothing), and which assistant a visit came from (the site the browser names decides, a tag only where none is named, no search counts, and what the line sends is a visit or a check and nothing else), the line an owner pastes for a key (one script tag, loaded from where the product is served) and the address that opens the website on file as a check (none where what is on file is not an address), and fetches of a business's own site (the `fetches` allowance and the token a Cloudflare connection takes, the hosts read, which zone holds a host, the days a read takes, first and after, never past what the zone keeps, a day's counts bounded to fifty pages, the made-up sample counts, and where a location's fetches come from or why there are none), and sessions from Google Analytics (which assistant a source is, what Google is asked for, the days a read takes, first and after, the made-up sample counts, that the kind needs the `visits` allowance and is never made from something pasted, and where a location's sessions come from or why there are none), and review requests (the sites they may ask for, the one cited most first, which categories are confidential, the receipt address, and the email a customer would be sent), and copied receipts (that one counts only when Cloudflare's own result passes DKIM or SPF for its sender's domain, the one customer picked out of `To:` or none, the day of the job in the location's time zone, how a header's addresses are read, and the masked address), and suspensions of review requests (what an owner's appeal may hold, and that everyone is suspended only for an incident).
- **`packages/db`**: applies the real migrations to in-process Postgres (PGlite) and checks, as
  different users, that one organization cannot read or write another's rows, that users cannot
  forge scan results or grant themselves a platform role, that worker-only functions and the `audits`, `provider_usage`, `connection_secrets`, `connection_kind_allowances`, `sample_listings` and `action_kind_terms` tables are closed to them, that only an owner or admin can connect, match or remove an account, that only an owner or admin of a location's organization can set up its answer subdomain, that a name is held by one connection and a location publishes to one place, that the worker's columns of an answer subdomain are unreadable to members and the operator and no API role writes it, that a connection breaks and is paused as it should, that only a member of a location's organization can approve, decline or ask again for an action and only the worker can propose or carry one out, that only an owner or admin can give or end standing permission (not the operator) and only once the plan includes it and three actions of the kind count, that a proposal is approved under it as it is made unless it always asks, that ending it, taking back what it did or leaving a plan that includes it puts back what it approved, and that it is in the export, that an organization is held once its owners have gone 36 hours untold of an action, that what an action replaced is dropped on its day, that a task an action did stays marked, that an action of a counted kind takes from the month's allowance once and gives it back unless the thing is done, that only the worker can ask that of an organization and a stranger is told nothing of a location's, that only the worker raises or clears an alert, reads what a location's earlier scans named and cited, or keeps that its owners were told of an alert, and only a member of a location's organization can dismiss one, that a result sent without phone numbers is kept with none, that only a member of a location's organization can ask for a draft (not the operator, not the worker) and only the worker can take one from the month's allowance or keep what was written, that a draft takes one from the month once and gives it back when nothing was written, that the draft from before stays while another is written or fails, that only the worker records what a draft used (for no surface; the operator's spend counts it and it outlives the draft), that only a member of a location's organization can give or take away a listing (not the operator, not the worker), that a location holds one listing for a site and no more than 50, that a listing is only an https address, that every location has a line from the moment it is made, that a visit is counted for whoever holds the key and only for a page on the location's own site, on a plan that includes visits, for an assistant the shared list names, with a path cut at a question mark and a length, within a day's ceilings on visits and on pages, that a check is noted and counts nothing, that only an owner or an admin can replace a location's key (a plain member, the operator, the worker and a caller who is not signed in get nothing), that the new key has answered no check, the old one counts nothing and what it counted stays, and that no API role writes the counts or calls what decides a visit, that a location's visits are read added up, by day and assistant and by page (the ten with the most, the visits kept under no page apart), over the days asked for and no more than a year, for a member of its organization and the operator and with nothing for anyone else, and that a caller who is not signed in may not ask, that only the worker matches a Cloudflare zone (to the first location whose website it holds, a subdomain's zone first, taking away a match that no longer holds, and never by an owner's hand) and writes a site's fetches (replacing the days read, keeping only known fetchers and fifty pages a day, and nothing for a location the zone is not matched to), that a location's fetches are read added up for a member and the operator and nothing for anyone else, and that they stay when the connection goes and go with the location, that only the worker matches a Google Analytics property (to the first location whose website a stream of it measures, one property to one location, taking away a match that no longer holds, and never by an owner's hand) and writes a location's sessions (replacing the days read, keeping only known assistants and fifty pages a day, leaving what the line counted as it was, and nothing for a location the property is not matched to), that they are read added up for a member and the operator and nothing for anyone else, and that they are in the owner's export, stay when the connection goes and go with the location, and that only an owner can ask to close an organization and only the worker can close it, that a closing puts the organization out of reach of its members at once, that the closing record outlives the organization and keeps only a fingerprint of the address, that an organization made from that address meanwhile starts with its free first scan used, and that the operator reads every organization and changes only an organization's limits or a plan's settings or prices, each through one function that records it (announcing and calling off a price change or a reduction included). A further test runs every migration before the one that puts drafts on the plans, makes an organization on each plan, runs that one, and checks what each plan and organization then holds: each paid plan its number and the free plan none, an organization already on a plan its plan's number, and a test organization's number and a limit set for one organization left as they were. Another does the same for the migration that puts visits on the paid plans: each paid plan has them beside what it had and the free plan does not, an organization already on a plan has them and its visits are counted, a test organization and the rest of what an organization had are left as they were, and an organization gets them by joining a plan and loses them by leaving it. Another does it for the migration that gives customers' wording a new edition: an owner who approved the earlier one is back at the previews with the agreement accepted when it was, that approval stays on record, and only an approval of the new edition counts. Review requests are turned on only by an owner or admin, on a plan that includes them, and refused without a time zone, for a confidential category (held to the shared package's list), without the owner's word and for a site with no listing; their settings are read by members and the operator and written by no one directly, a replaced receipt address is nobody's, and removing them or their location lets the address go. Customer contacts are received only by the worker, held from a new sender until an owner or admin confirms it and deleted when one declines it, deleted after seven days held, not received for review requests that are off, and read masked by members and the operator and in full by no API role; each reason a receipt is dropped is counted, no API role writes the three tables directly, the mask matches the shared package's, and contacts are left out of the export and go with their organization, a closed account's included. A contact is deleted as its request is sent, declined or lapses, and one whose request failed or was never made once the week after the job is over and not before; an address typed for a simulated request goes by its own deadline, when the request ends, when the location stops or its business review no longer stands, and after a restore; turning review requests off, or a plan that stops including them, lapses every request still waiting and deletes every contact of the location at once, and turning them on again asks nobody twice. A review request is one proposal for a contact, due at 10:00 the morning after the job or at the next 10:00 when approved later and not taken before then, lapsing a week after the job and not asked for again after it; nobody the organization asked within twelve months from any location, or who opted out of it (at every location of it and at no other organization), is asked, nor an address that bounced hard or complained, by any organization, nor anyone once the month's allowance is spoken for, which is counted; it cannot be taken back, keeps its own week when asked for again or put back to waiting, and its fingerprints, the stopped addresses among them, are closed to every API role, the operator included. The privacy center answers only the worker, shows one mailbox its own requests at the one business it named, identifies a website and names a business only as currently reviewed, lifts one business's opt-out and no other restriction, revives no request, and keeps what was filed without the account until it expires. A privacy request opens a case with its deadlines, only the operator can list or step one, each step recorded without the customer's mailbox or its fingerprint, an owner is told only of one that needs their help, it closes only when a second lookup agrees with the answer, never while help or a suspected breach is outstanding, what the mailbox asked for since is left alone, the customer can appeal once within 60 days, and which records it was about are let go after that. A suspension of review requests ends what waits at each location it reaches, for good, and deletes the addresses; it follows the verified business to another account or a location added again, and reaches no other business; nothing but the operator's own step lifts it, a new plan, verification or account and a restore included; only an invitation made after that counts; opt-outs and privacy requests work throughout; and only an owner of the organization can appeal it, with no email address in the words. A failed safeguard opens an incident: a critical one suspends every business, a handoff the checks should have refused is undone, any other pauses where it happened and cancels nothing, each fault is found at its threshold and not below it, an incident closes only in order and once the fault is gone, a repeated confirmed breach ends access unless it was an error, a location's invitations are limited by the hour and the day, and only the operator reads or works any of it but the owner's own notice. Found answers are counted only by the worker, the first for a request and no later one, made-up ones kept apart, read by the location's members and the operator and the deployment's counts by the operator alone, and written by no API role. A location's next scan is the moment of the first daily run still to come that is due to take it (for one already due, today's until 09:00 UTC and tomorrow's from then on), never one past, and null when no run would; `next_scan_on()`, the date it replaced, is gone and the functions the rule is made of are kept; that run's time is the Worker's daily cron's, and the locations due for a scan are the same set as before the due rule moved. No Docker needed. It
  also checks `private/tuning.json` against the tuning schema where that file exists.
- **`apps/api`**: every route against an in-memory store, the scan runner (success, retry,
  permanent failure, reporting, scoring with given weights, refusing live scans on default tuning),
  the ChatGPT, Claude and Google (DataForSEO) providers against responses in the shape the real APIs return, the
  scheduler, reading every row of a list that reaches across organizations a page at a time (the
  helper against a stand-in server: a server that answers with fewer rows than asked, a list that
  shrinks meanwhile, a page that fails), actions (proposing after a sync, a member's yes and no, carrying one out once, trying again, lapsing, telling the owners, holding back while they are untold, dropping what they replaced, marking a task, and counting against an allowance), review requests (no live proposals or delivery even after approval, retry or a mode change, sample simulations, legacy links exercised with a test outbox, the consent page saying what happens to an address before it asks for one, each earlier consent wording still found for a dispute, an address typed for a simulated request stored only to verify it and forgotten with the fifth wrong code or when no place is left, no masked address left in the history once a request is sent or declined, an address in an error kept out of the history and the logs, and a customer who opted out as their request was being sent forgotten), the schedule deleting an address past its deadline every five minutes and doing the rest only on each quarter of an hour, when it logs how many privacy requests are late or a suspected breach, in counts alone, opting out (`POST /api/opt-out/:token` from the page and from the one-click unsubscribe, legacy links stopping the whole organization, verification links supporting cancellation or a business stop, 503 when the write fails, 404 for a link not signed here, and `GET` sending a browser to the page and recording nothing), the privacy center (nothing shown before a code, and the same page for a mailbox or business not on file, wrong, reused and late codes, the limits on codes, resubscribing only on its confirmed form, filing a request once, 503 when a choice is not saved, and no form on a deployment or on live data), answering a privacy request (each step and the answer shown to the mailbox that filed it alone, what was kept, a late answer said to be late, one appeal, a correction of the one request picked, 409 with the reason for a step that cannot be taken yet, free text refused, the requests 404 to anyone but the operator and what needs help 404 to anyone but the owner, and a suspected breach logged by its reference alone), suspending review requests (what waits ended and nothing handed to the sender, a new invitation refused, one organization or everyone stopped and the others left alone, the operator's routes 404 to anyone else, the owner told why with one appeal at a time and a dated answer, a new transaction needed once it is lifted, nothing else lifting it, and the privacy center working throughout), incidents (looked for every five minutes even when the deletion before it fails, a pause while bounces and complaints cannot be taken in, the operator alerted once and again after a failed email, one digest a day and none with nothing to say, no business named in either, each step refused out of order, and no suspension lifted while its incident is open), bounces and complaints (`POST /api/resend/webhook` stopping an address at every organization for a signed hard bounce or complaint about a review request, and changing nothing for a soft bounce, an email that is not a review request, or a report that is unsigned or signed with another secret), alerts (raising a drop, a first sighting or a phone number, keeping each answer's numbers with its result, clearing them, reading the whole record only when a scan holds something that might be new, keeping a dismissed one from being raised again, leaving sample data apart, and telling the owners once in the scan report, or not telling them when the report goes to nobody), drafts (asking, which records the ask and writes nothing; refusing a task with no wording, a location that has not said what the business does, a plan with none and real data; writing sample text once and counting it, for a note and for a listing's description against the one month; throwing away a draft that states what nobody gave, and not counting one that was not kept; writing it again in place of the first; recording what each write used, kept or not; refusing real data where the build has no instructions for the task's kind of draft or no key, and offering a task a draft only where one could be written (every kind on sample data, and on real data only a kind with instructions and a key); and queueing again an ask nobody is writing), listings (giving one, which keeps the address a browser would follow and takes the place of the one before; refusing an address that is not a page on the site, and on Google one that is not its review link; the tasks that carry one; taking it away; who the routes answer; and the bound on how many a location holds), the Claude draft writer against recorded responses (what it is sent, with the instructions for the kind it is asked for, set out one detail to a line and with no tools, and what it reports having used), visits (`POST /api/visits` for a caller who is not signed in: the assistant worked out from what the visit carried and not taken from the body, the site taken from `Origin`, the same 204 whatever became of the visit, a body that is too long ignored, the ceilings, and a check that counts nothing; and a location's line, read by anyone who can read the location with the line to paste built from `APP_URL` and whether the caller may replace the key, and replaced by an owner or an admin and by no one else, after which the old key counts nothing and the new one counts on top of what was kept; and a location's visits, added up for the last thirty days, with the pages that had the most listed and the visits to the rest of a day's pages said apart, empty before anything is reported, a 404 for anyone else and a sign-in asked for), fetches of a business's own site (Cloudflare against a stand-in: listing a token's zones, a refused token or one reaching none, and a day's read for the website's host and the known fetchers; a Cloudflare connection made by an owner with a sealed token on a plan that counts fetches, its first read of up to thirty days and the daily ones after, replacing rather than adding, never past what the zone keeps, breaking at once on a refused token or analytics it may not read and after reads that keep failing, never matched by hand; a location's fetches saying why there are none; and a sample scan's made-up counts where the plan counts fetches, asked of nobody), sessions from Google Analytics (Google against a stand-in: listing a sign-in's properties and hosts, a report asking for sessions from assistants alone, what counts as refused, no sign-in sent on through a redirect, and taking one back; starting a sign-in and coming back from Google, as an owner or admin only, with a `state` made for someone else, another organization, expired or changed refused, and storing nothing where Google gave less than was asked; the first read of thirty days and the ones after, replacing rather than adding, breaking at once on a refused sign-in and after reads that keep failing, never read for a test organization or without the deployment's Google secrets, never matched by hand, proposing no action, and removal taking the access back at Google, or saying it could not; and a location's sessions saying why there are none, made up on sample data), billing (checkout, the portal and the Stripe webhook, against a stand-in for Stripe), review requests (live setup and address replacement disabled, the sites offered, turning sample requests on as an owner or admin and the refusals, replacing the receipt address, turning them off and on again, and never matched by hand), found answers (the question's page made from the signed link alone, running nothing, a link it did not sign answered the same and queuing nothing, every tap going on to the form, counted once a request and anything unknown as a skip, and made up for a test organization or on sample data), receipts (inbound mail rejected before reading headers, legacy test receipts held from a new sender until it is confirmed, deleted when it is declined and dropped after, dropped and counted when they cannot be read with certainty or review requests are off, refused for an address that is nobody's, never received for a test organization or on sample data and made up when its review requests sync, who reads a location's receipts, a drop counted on them for 30 days and not after, and the daily notice naming a waiting sender once), the audit runner, the site fetch (what it refuses and how it follows redirects), and
  the mock providers.
- **`apps/pages`**: the Pages Worker's front door against a stand-in database: a page as plain HTML (the name linking to the site, the copy as text, the closing line, the structured details), a taken-back page, a page never there, the list, `robots.txt`, the sitemap, the IndexNow key file, a host that is not served, the zone's own names handed on, http sent to https, methods that write refused, and the database being unreadable. `hosted_page()` itself is attacked in `packages/db`.
- **`apps/web`**: the direct Google forms that can go on a printed card, rejection of redirects
  and lookalike domains, the invitation lines, whether there is another owner, members' initials,
  the logic that lays results out as a grid, the logic behind the chart of the
  score over time, the logic behind the audit page, how a quote is shown (a link as its words, and AI Mode's highlight markers and what is left of a link a stored excerpt was cut inside left out), the sites a quote's sources line names (each once, with every page of it cited, and nothing that is not a web link), what the opt-out page says at each step, the logic that fills the location edit form,
  the locations table's summary figures and what a row says of a location no run will scan (paused by the plan, or nothing to scan), the locations page's tiles (the actions waiting and the alerts added up across the locations and at how many, left out for one, a dash until every count has loaded, and the next scan's day in the viewer's own time zone with how many of the locations, paused ones counted, it takes), the onboarding suggestions, the location page's tabs and the counts beside them, which of the latest scan's answers the Answers tab shows for its chips (a surface, Named or Not named, or a surface and a naming together, never quoting a search Google showed nothing for), the chips it offers and which are pressed, and its intro, the words for a site's kind, which a task and the Sources tab share (a review site saying whether it lets a business ask), what kind the Sources tab says each cited site is (the business's own site as its website, a site on no list as not known) and the cards under it (one for each kind the table shows, in the order of the words, and none for the business's own site), what the Overview's score says it was counted over (the scans, and the surfaces checked with Google named once), what its Waiting for your yes card lists (left out where nothing was ever proposed) and what its From your website card shows (the line's visits, the assistants' fetches and the checks passed, each only where the Website tab shows it, and nothing where there is none), what the Overview says once no prompt or keyword is active (that scanning has stopped, the last scan's date where there is one, and a retired prompt offered back only where one was retired, not set aside by the plan), what the page's header says while a scan runs, how often it says the location is scanned or that it is not being scanned while nothing is active (left out while the plan pauses it, before the organization loads and where nothing is checked), what
  the Connections page and its app bar link show, what the location switcher reads on a location's page and elsewhere, how a theme choice is kept (Device as nothing kept), what the Actions tab says of each action and the questions it asks first, what a task says when an action did it, what a task's card offers for its draft and what the page says of the month's drafts and of who wrote one, what a task shows of the business's listing and the words it asks for one in, Google's steps to its review link included, what a task hands its owner to ask customers with (nothing for a task that asks for no listing or has none kept, else the review form where its address is known and otherwise the listing) and the words round the request, how the code to print is drawn (black on white with clear space round it), where the card for a site is (inside the account being read), what the card is made from (nothing for a site with no link kept) and the name the picture is saved under, and what the structured details' card says before a scan has looked and after, and where an organization stands with having visits counted (its plan includes them, another plan does, or none on sale does), how a location's visits are laid out for its page (by assistant, the one with the most first; by day, newest first, with who each day's visits came from; a day marked only once it has reached the most counted in a day; an assistant this build does not know named as the database names it), the words round the counts (the singular for one visit, what the count leaves out and that it can be padded, claiming no cause, and the most counted in a day as the database holds it), the day the line last answered, the words around the line and the four site builders' steps, how a location's fetches are laid out (the assistants' fetchers and the search engines' crawlers apart, each with its days and pages fetched most, every count "about"), the steps for making a Cloudflare token with its two permissions, how a location's sessions from Google Analytics are laid out beside what the line reported (when the section shows, what it says of where they come from, why the two differ, never a sum), coming back from Google (the code taken off the address at once, believed only in the tab that started it), and the line a business pastes into its site (`apps/web/public/line.js`, run against stand-in pages: it reports a visit from each assistant on the product's list, which the test holds to the shared list, and nothing for any other visit, sends the host and the path and nothing around either, counts an arrival once, does nothing in a frame or without a key, reports a check and never a visit for it, and keeps nothing in the browser), and what the review requests card says of why they cannot be turned on, of the wording a customer would be sent, of where each sender of receipts stands and of why receipts were dropped, the question it asks before turning them off and the "On" beside its title only while they are working, what the Settings tab says deleting a location removes, on its card and in the question asked first, what the found answers block counts, when it shows, and what it says it is not, which version of the privacy policy is shown on a day (one with no approval, or approved too late, never), the owner's previews holding the words of the consent page and both emails, the operator's legal drafts marked as not in effect, and what an owner is told of a suspension (what stopped, why and what to correct, nothing of another account's, and that a lifted one starts from a new link), of a pause, ended access and unusual volume or rates, and which step of an incident the operator is offered next.
- **`apps/e2e`**: `pnpm e2e` drives the real web app and Worker in Chromium against the local
  Supabase stack, in mock mode: sign-in by the emailed link, onboarding through the first scan
  (including a retry after acceptance fails), renewed acceptance after a terms change, links to
  dated versions in Account settings, the request to reload when the browser has older terms,
  opening Settings from an owner's renewal notice on the Overview tab, creating separate
  invitations for consecutive transactions while the permanent QR code keeps the Google link,
  opening the invitation with email disabled, the owner's notice when simulated capacity
  runs out, and the direct Google link for a second customer after the first takes the
  last place. The two-customer exercise uses an isolated form handler and fake outbox.
  The Actions test excludes a duplicate, checks the returned place and approves the
  remaining verified sample requests together before the next morning's cutoff.
  The browser suite checks the score chart by pointer, keyboard and touch, including a tap that stays on
  the same scan when the history refreshes, and both labels on a keyword the plan set aside.
  The suite also checks the
  locations page's tiles (a dash until what they add up has loaded, the next scan counting a paused location among them, and none once the last location is deleted) and a paused location's row, the
  location page (switching tabs by click, arrow key and address, highlighting the business’s name in an answer, adding and retiring prompts, checking the details, ticking off a plan step, pausing a location on a smaller plan, the score first on the Overview, the Sources tab saying of the sample's sites that their kind is not known, the Answers tab's chips filtering the answers by surface and by whether they named the business, alone and together, and a location's visits and fetches read once for the Overview and the Website tab), a location with every prompt retired said not to be scanned in its row, its header and on its Overview, and scanned again once a prompt is restored from the Overview's notice, deleting a location and turning its review requests off from its Settings tab, each only once its question is answered, backed out of first with Cancel and with Escape, the same space above every label in the Settings tab's Business details form, under a field with a hint or not, at a desktop width and at one with room for three columns, account settings, the app bar (moving between locations from the switcher, and the account menu: what it holds, the theme following the device until Light or Dark is chosen and kept for the next visit, Escape closing it, and signing out from it), connecting a sample account, its card headed by its kind and saying it works once it has been read, matching a location to it and removing it, a connection refused on the return from WordPress and from Google saying why and linking back to the location or to Connections, closing the account once its question is answered, backed out of first with Keep it and with Escape and starting again with nothing typed, what waits for a yes named on the Overview and leading to the Actions tab, approving a proposed action with its text changed and declining another, each question the Actions tab asks first (taking a done action back, giving standing permission and switching it off) backed out of with Cancel and with Escape before it is answered, a customer's actions shown to the operator with nothing to answer or take back, a drop shown on the Overview, in the locations table and in its Alerts tile and then dismissed, a business named for the first time shown with a link to the answers, adding a Google review link in Settings without a task and turning requests on, the listing editor hidden from the operator reading through an account and a location with no time zone asked to set it first, the sample banner lined up with the logo on wide and narrow screens in both themes, a listing pasted on a review task, refused when it is on another site, then copied, changed and removed, Google's review link asked for with the steps to it, refused when it is a search address, then kept and copied, a request to send handed over once the link is kept, copied whole and ending on the link, on the site the task is for and with its review form where that is known, taken away with the listing, offered for no site that forbids asking and none whose kind is unknown, and shown to the operator with nothing to change, the link drawn as a code that a QR reader (jsQR, which had no part in drawing it) reads back as that link, from the task, from the picture saved and from the card as it prints, and for the longest address a listing may have, the card page being the card alone on paper, staying black on white on a dark screen, and offering none for a site with no link kept, the code and the card shown to the operator inside the account being read, saving a code marking nothing done, a phone number the answers give shown and dismissed as the business's own, the structured business details offered where a page has none, copied, marked done, kept with the location and taken back, a draft asked for once the business has said what it does, written, copied and written again, a listing's description written, and none offered on the free plan, which says so and links to the plans that list drafts, or for a task whose work is asking customers for reviews, one offered with the month's number for the locations covered on a plan that includes them, the operator's view and reading through an account, the public pages and every section each policy has, the current privacy policy at its own date and a date with no published version said to have none, the legal drafts shown to the operator and to nobody else, the shareable audit page read from a report the test serves in the API's place, since the local stack makes none (every cited link shown and followable, the intros, the sources table's three columns, and a closing line that says the questions are asked on a schedule, never every day), the opt-out page distinguishing pending and completed sample marketing stops, keeping review opt-out available during a stalled request, waiting for confirmation and offering cancellation of one request from a verification link, leading from there to the privacy center, run in the test over an in-memory store since no deployment installs it (a code before any record, one business's requests, cancelling, opting out, resubscribing by its own checkbox and filing requests), a deletion worked from the operator page, with a notice asking the owner for help, to the answer the customer reads and appeals, refusing a link nobody sent and saying the business won't ask again once the click is taken, a location's review requests suspended by the operator from its Settings tab, the owner's appeal refused while it holds an email address, turned down once, sent again and granted, and a new invitation made after that, an incident the operator reports at one location pausing it, the owner told so, and each step worked through until the pause ends, a location that could not be loaded saying so and linking back to the locations, the licence file served beside the app, the line a business pastes into its site served with its cache and cross-origin headers, a made-up site carrying the line and visited as if from an assistant (the browser is allowed to reach the product on this machine from a site that is public to it; a visit from ChatGPT, one out of ChatGPT's app by its tag and one from Perplexity are counted for the page they landed on; none is counted for a search, a typed address, a reload or the next page of the site, nor for a copy of the line on another site or on a plan that leaves visits out; nothing sent holds the address a visitor came from or what follows a question mark; and a check is noted without counting a visit), the card that hands the line over (copied, shown with where it goes, checked from a made-up site until the page says the day it answered, and the line as copied then counts a visit), the key replaced after the page's question, backed out of first with Cancel and with Escape, so that the line with the old key counts nothing and the new one does, a location with no website asked for it first, an owner on a plan without visits told so with the way to the plans (the price list showing visits on each paid plan and not on the free one), what was counted still readable after a plan stops counting while the line adds nothing more, what the site reported shown by assistant, by day and by page with what the count leaves out and that it can be padded, a day that reached the most counted in a day said to have, the visits to pages past the fiftieth of a day counted together, and the operator shown a customer's line and counts with no way to replace its key, and ten phone-sized runs: reading a score by touch, keeping the selected scan through a refresh, displaying both labels for a keyword the plan set aside, a suspension notice holding a long appeal kept inside the page, the operator's incidents kept inside it too, the app bar folded into its menu with the tables stacked, the counts and the line fitting the screen, the same space above every label in the Business details form, and a quoted answer holding an address with no break in it kept inside its card, on the Answers tab and on the shareable audit, with the page not scrolling sideways. It starts the Worker
  and web app itself, or reuses them if `pnpm dev` is up. The licence file and the line are read from the
  Worker, which serves the web app as it was last built, so if the Worker was already running, stop
  it, run `pnpm build` and start it again: a build under a running Worker can crash it
  ([`docs/agents/local-runs.md`](docs/agents/local-runs.md#stopping-and-rebuilding-the-worker)). `pnpm smoke` is a separate run against a
  real deployment. It checks the sign-in page and the privacy policy first, then signs in as the test account, refuses to go on unless that account's
  organization is a test one, then adds a location and a prompt, runs a scan (generated data), reads
  the results and deletes the location, answering the question the page asks first.
- **`scripts`**: `pnpm test:scripts` runs the tests for the private-companion, tuning,
  local-env, audit-creation, test-account, billing-check and branch-sync scripts.

### Integration tests

`apps/api/test/supabase-store.integration.test.ts` runs the real Supabase store against Postgres
and PostgREST, which is what a Supabase project is underneath. It also reads each list that
reaches across organizations one row to a page and checks that it is the list the whole read gives.
The test skips unless `POSTGREST_URL` is set. The `integration` job in
`.github/workflows/ci.yml` shows a working example.

1. Start Postgres on port 5833 with an empty, disposable database.
2. Run the setup script. It creates the roles PostgREST needs, applies the migrations and loads
   the test users.

   ```sh
   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5833/postgres scripts/integration-db.sh
   ```

3. Once the script finishes, start PostgREST on port 41402. Connect to the same database as
   `authenticator` (password `postgres`) with `anon` as the anonymous role. Set `PGRST_JWT_SECRET`
   to a local test secret.
4. Once PostgREST is ready, run the test from a shell where `PGRST_JWT_SECRET` has the same value.

   ```sh
   POSTGREST_URL=http://127.0.0.1:41402 POSTGREST_JWT_SECRET="$PGRST_JWT_SECRET" \
     pnpm --filter @nearcited/api exec vitest run test/supabase-store.integration.test.ts
   ```

For the Windows Docker setup, see [the store integration test](docs/agents/local-runs.md#the-store-integration-test).

## Deploy

1. Create a Supabase project and apply the migrations: `pnpm exec supabase link`, then
   `pnpm exec supabase db push --remote`. Without `--remote` the CLI acts on the local stack. Both
   need a Supabase access token (`SUPABASE_ACCESS_TOKEN`) and the project's database password
   (`SUPABASE_DB_PASSWORD`). After this first time, the Deploy workflow applies each merge's new
   migrations (below). Under Authentication, URL Configuration, set the site URL to your
   deployed URL and add `<that URL>/**` to the redirect URLs, or the emailed sign-in link will not
   return to the app.
2. Create the queues:
   ```sh
   cd apps/api
   pnpm exec cf queues create --queue-name nearcited-scans
   pnpm exec cf queues create --queue-name nearcited-scans-dlq
   ```
3. In `apps/api/deployment.json`, set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `APP_URL` and
   `EMAIL_FROM`. To serve it on your own domain, set `domains` in
   `apps/api/cloudflare.config.ts`. Also update `scripts/check-worker.mjs` to expect that domain.
   The DNS zone must belong to the Cloudflare account. Replace the corresponding URLs in the web setup. `EMAIL_FROM`
   has to be an address on a domain verified with Resend.
4. Deploy. From the repo root, with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` set in
   the environment: `pnpm cf:deploy`. It deploys the Worker, then the Pages Worker
   (`nearcited-pages`, from `apps/pages`). Both use the Supabase settings from step 3. The
   Pages Worker holds no secret. The
   Cloudflare API token needs permission to edit Workers and Queues.
5. Set the secrets on the Worker the deploy created, from `apps/api`.
   Supply each value on standard input from a secret manager. Never put the value on the command line.
   ```sh
   pnpm exec cf workers secrets update SUPABASE_SECRET_KEY --worker nearcited --type secret_text
   pnpm exec cf workers secrets update RESEND_API_KEY --worker nearcited --type secret_text   # optional: emailed reports and notices
   pnpm exec cf workers secrets update RESEND_WEBHOOK_SECRET --worker nearcited --type secret_text   # optional: bounces and complaints stop review requests; the signing secret of the webhook at Resend
   pnpm exec cf workers secrets update OPENAI_API_KEY --worker nearcited --type secret_text   # optional: live ChatGPT checks
   pnpm exec cf workers secrets update ANTHROPIC_API_KEY --worker nearcited --type secret_text   # optional: live Claude checks and drafts
   pnpm exec cf workers secrets update DATAFORSEO_LOGIN --worker nearcited --type secret_text   # optional: Google checks, with the next two
   pnpm exec cf workers secrets update DATAFORSEO_PASSWORD --worker nearcited --type secret_text
   pnpm exec cf workers secrets update MAPBOX_TOKEN --worker nearcited --type secret_text
   pnpm exec cf workers secrets update STRIPE_SECRET_KEY --worker nearcited --type secret_text   # optional: subscriptions, with the next
   pnpm exec cf workers secrets update STRIPE_WEBHOOK_SECRET --worker nearcited --type secret_text
   pnpm exec cf workers secrets update CLOUDFLARE_HOSTNAMES_TOKEN --worker nearcited --type secret_text   # optional: answer subdomains; may create and remove custom hostnames on the zone only
   pnpm exec cf workers secrets update CONNECTIONS_KEY --worker nearcited --type secret_text   # optional: connecting accounts; `openssl rand -base64 32` makes one
   pnpm exec cf workers secrets update REVIEW_STOP_KEY --worker nearcited --type secret_text   # required for opt-outs, cancellations and delivery reports
   pnpm exec cf workers secrets update REVIEW_LINK_KEYS --worker nearcited --type secret_text  # optional signing keys, newest first
   pnpm exec cf workers secrets update GOOGLE_CLIENT_ID --worker nearcited --type secret_text   # optional: Google Analytics connections, with the next
   pnpm exec cf workers secrets update GOOGLE_CLIENT_SECRET --worker nearcited --type secret_text
   ```
   Until `SUPABASE_SECRET_KEY` is set, the app serves and sign-in works, but no scan can run.
   Without `CONNECTIONS_KEY` nothing can be connected. Without `CLOUDFLARE_HOSTNAMES_TOKEN`, no
   answer subdomain is offered on real data. Without both `GOOGLE_CLIENT_*`, no Google Analytics
   connection is. Changing `CONNECTIONS_KEY` later makes every sign-in
   already kept unreadable and every review request fingerprint and link to the review form stale, so
   keep a copy of the value. Links to opt out go on verifying only while the key that signed them is
   still set, as `CONNECTIONS_KEY` or in `REVIEW_LINK_KEYS`. Keeping the old key in
   `REVIEW_LINK_KEYS` does not make old fingerprints match again: they are made from
   `CONNECTIONS_KEY` alone. To change only the key that signs links, add one to `REVIEW_LINK_KEYS`.

Google results need their accounts opened once: `scripts/google-results-setup.sh`, a wizard that
you run. It opens DataForSEO and Mapbox, has you keep the API sign-in and the token in 1Password,
sets `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` and `MAPBOX_TOKEN` on the Worker from there and
deploys. It then measures one scan on an organization of your own that you give the
`google_results` allowance, from DataForSEO's balance before and after, and writes the reading to
the private pricing notes.

Hosted pages need one more step, once, after a deploy that includes the Pages Worker:
`scripts/hosted-pages-setup.sh`, a wizard that you run and that walks you through the Cloudflare
dashboard. It adds the fallback origin record, turns on custom hostnames (Cloudflare for SaaS), adds
the wildcard record owners' records point at, adds a route with no Worker on `nearcited.com/*` and a
route on `*/*` for `nearcited-pages`, in that order, and makes the API token for
`CLOUDFLARE_HOSTNAMES_TOKEN` and sets it on the Worker. The Pages Worker's deploy makes no routes,
so deploying it changes no traffic until the setup is done.

Forwarded receipts are rejected. Keep receipt forwarding off. Existing opt-outs and provider
reports still need their signing keys. Before deploying the Worker, set `REVIEW_STOP_KEY` and
provision its digest as the database owner. If migrations run automatically on merge, first run
[the configuration table setup](supabase/migrations/20261220010000_review_stop_config.sql)
in the SQL editor. Running it again during deployment preserves the configured value.
Replace the placeholder below with the 64 lowercase hexadecimal characters from Configuration.
Never enter the Worker secret in SQL.

```sql
insert into public.review_stop_config (digest)
values ('<digest>')
on conflict (singleton) do update set digest = excluded.digest;
```

Verify the saved value in a separate query with the same digest. Expect one row with `true`.

```sql
select digest = '<digest>' as matches from public.review_stop_config;
```

No role changes or connection restart are required. Keep the Resend webhook at
`<APP_URL>/api/resend/webhook` for `email.bounced` and `email.complained` with
`RESEND_WEBHOOK_SECRET` configured. Other transactional email continues independently.

**Checking review request exposure.** An authorized operator with full database visibility can run
[the inventory](scripts/review-request-inventory.sql) in a read-only transaction. Record the time
and counts only. It compares effective organization allowances to plan defaults and counts working
locations, unreleased receipt routes, non-sample contacts and pending review actions. Setup and
action totals include simulations. Approved actions include scheduled work and retries, with
in-flight claims shown separately. These are database counts. Check routing rules, queue backlog
and prior provider acceptance separately using aggregate reports without opening messages.

If unexpected activity appears, keep the rejecting Worker in place, stop upstream receipt copies
and pause any separate review sender. Preserve signed opt-outs, complaint processing and cleanup.
Do not remove plan allowances or disconnect locations as a pause, since that can delete contacts.
For an incident, "Suspend everyone" on the operator page stops review requests at once. It also
cancels what waits, for good, and deletes its addresses and contacts. Reporting a critical incident
there does the same and keeps a dated record of each step until it is closed.
Escalate unexpected intake or delivery to the owner and privacy responder immediately. Preserve
restricted evidence and verify containment with counts and synthetic checks only.

Every merge to `main` is a release. `.github/workflows/version.yml` writes its `CHANGELOG.md`
section from the branch's `changelog.d/` fragment (or its pull request's title, with none) and tags
it, and `.github/workflows/deploy.yml` then deploys that merge commit, not the stamp commit that
carries the section: it runs the tests, lists the migrations the hosted project has not applied
(`pnpm exec supabase db push --remote --dry-run`, with the CLI the lockfile pins), applies them,
and only then does step 4. A failed migration stops the deploy, and the Workers already live keep
running. GitHub lists that run under the stamp commit's SHA, `main`'s tip when Version finished,
not the merge's. The workflow can also be run by hand, which deploys the tip of the branch it is
run on: on `main`, usually a stamp commit, whose code is its merge's. It reads its credentials
from the 1Password `Nearcited` vault at run time, so the one secret GitHub holds for it is
`OP_SERVICE_ACCOUNT_TOKEN`, for a service account that can read only that vault. The vault items
it expects are named at the top of that file: the Cloudflare token and account, the deploy key for
the private companion, and the `Supabase` item's `access_token` and `database_password`. Its two
repository variables, `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`, are the project's
public address and key, which the build and the smoke test read; the project's ref comes from
`VITE_SUPABASE_URL`. GitHub's runners have no
IPv6 and the project's direct database address has nothing else, so the workflow reaches the
database through the project's shared pooler in session mode, whose host it asks the Supabase
Management API for with the access token.

The same workflow can smoke-test what it deployed. To set that up: add a 1Password item `Smoke test`
to the vault with the test account's `username` (an email) and `password`; run
`pnpm test-account:create` with `SUPABASE_SECRET_KEY`, `TEST_ACCOUNT_EMAIL` and
`TEST_ACCOUNT_PASSWORD` in the environment; then set the repository variable `SMOKE_TEST` to `on`.

`PROVIDER_MODE` in `apps/api/deployment.json` is `live`, so the deployed Worker runs real checks.
Exactly `mock` serves generated data instead, which is what `.dev.vars.example` sets for local
development. Any other value means live. A live build needs the private
tuning file, so the deploy has to run where `private/` is checked out, which the workflow does.
Without the file, live scans fail with a message saying so. With it, a live scan checks each
surface whose key is set (ChatGPT with `OPENAI_API_KEY`, Claude with `ANTHROPIC_API_KEY`, Google
with `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` and `MAPBOX_TOKEN` together) and skips the rest; with
no key set at all, scans fail with "No data provider is configured". A draft is another matter:
Claude writes it, so it needs `ANTHROPIC_API_KEY` and, in the private tuning, instructions for its
kind. Without either, on a live deployment, no task is offered a draft and asking for one by hand
answers 503 `drafts_unavailable`, except for a test organization, whose drafts are sample text.

## Repository automation

- **CI** (`.github/workflows/ci.yml`) runs on every pull request and on `main`. On a pull request it
  also runs `Merged migrations are unchanged` (`scripts/check-migrations.mjs`), which fails a branch
  that edits, renames or deletes a migration already on `main`. All five jobs are required checks:
  that one, `Lint, typecheck, test, build` (including a check of each Worker's built settings
  and a dry run of both deploys), `Store against Postgres and PostgREST`,
  `Verify generated agent config`, which also checks that the installed skills match their lock
  and install commands (`scripts/check-skills.mjs`), that the agent sources read correctly from
  their generated copies (`pnpm lint:agents`), and that local doc links resolve and the doc map
  lists every document (`scripts/check-docs.mjs`); and `End-to-end in a browser`, which runs
  `pnpm e2e` against a local Supabase stack.
- **`main` is protected by a ruleset.** Changes arrive by pull request with the required checks
  passing on an up-to-date branch and review threads resolved, merged with a merge commit. Force
  pushes and deleting the branch are blocked. The release GitHub App is the one bypass actor, so
  that Version can push its stamp commit. A CodeQL security alert of medium severity or higher blocks the merge, and
  so does any other alert that is an error or a warning. Copilot reviews each push.
- **Dependabot** (`.github/dependabot.yml`) checks npm and GitHub Actions versions every day at
  05:00 US Eastern. Minor and patch updates arrive as one pull request per ecosystem; majors
  arrive separately. A newer Supabase CLI arrives only this way, since CI, Deploy and the local
  commands all run the version the lockfile pins. Dependabot alerts and security updates are on.
- **Secret scanning with push protection** and **private vulnerability reporting** are on. See
  [SECURITY.md](SECURITY.md) for how to report a problem.
- **CodeQL** runs through GitHub's default setup, with no workflow file here: on pull requests
  and every push to `main`, and weekly. A Dependabot commit can show a neutral check, while a
  maintainer push to that branch can run both Analyze jobs. It ignores `[skip ci]` on stamps.
- **Changelog Version** (`.github/workflows/changelog.yml`) runs on every pull request:
  `Changelog names the version this merge mints`, a name kept from before the move to fragments,
  fails a branch that adds, removes or renumbers a `CHANGELOG.md` section, adds entries to
  `Unreleased`, changes a fragment already on `main`, or adds a `changelog.d/` fragment that does
  not parse. A branch with no fragment passes, Dependabot's included. It is a required check.
- **Version** (`.github/workflows/version.yml`) runs on every merge to `main`: it writes the merge's
  dated `CHANGELOG.md` section from its fragments, or from its pull request's title when it has
  none, tags the merge `v<major>.<minor>.<build>`, pushes both in a `[skip ci]` commit with the
  release GitHub App's token (the `main` ruleset's bypass actor), and creates the GitHub release with
  the section as its notes
  ([ADR 0034](docs/adr/0034-a-merges-changelog-section-is-written-when-it-is-tagged.md)). The
  release line is the root `package.json`'s `version`; each merge on the line counts the build up by
  one. The App's client ID is the repository variable `RELEASE_APP_CLIENT_ID` and its private key
  the secret `RELEASE_APP_PRIVATE_KEY`, an environment secret of the `release` environment, which
  the job declares. The environment's deployment-branch policy admits only `main`, so a workflow on
  another branch cannot read the key, as it could a repository secret; the environment, its policy
  and the secret are set in repository settings, not in code. When `main` moves during a run, the
  run still succeeds and tags nothing, its merge deploys, and the next run tags it.
- **Deploy** (`.github/workflows/deploy.yml`) runs when Version succeeds, and by hand. After a
  merge it deploys the merge the Version run was for, not the stamp commit, though GitHub lists the
  run under the stamp commit's SHA; run by hand, it deploys the tip of the branch it runs on, on
  `main` usually a stamp commit whose code is its merge's. It applies the hosted project's
  pending migrations, then deploys both Workers (see [Deploy](#deploy)). When
  the repository variable `SMOKE_TEST` is `on`, a second job, `Smoke test the deployment`, runs
  `pnpm smoke` against the result.

## Private companion

Some of the product is kept out of this repository: provider prompts, sampling and scoring
values, pricing, and anything about a real customer. It lives in a separate private repository
that maintainers check out at `private/`, which this repository ignores.

Nothing here needs it. A public clone installs, passes `pnpm check` and runs on sample data
without it.

The one thing the build takes from it is `private/tuning.json`: prompt wording, score weights and
the instructions a draft is written from, and how Google results are checked, as data. All the code
that uses those values is here,
with placeholder defaults in `packages/shared/src/tuning.ts`. The API package runs
`scripts/prepare-tuning.mjs` before `cf dev` and `cf build`. Vite also prepares the alias on
startup. Deploy uses that checked build, which bundles the private file
when it is present and the defaults when it is not. Live scans refuse to run on the defaults, so a
build without the private file cannot store placeholder results as measurements, and no draft is
written on real data from the placeholder instructions. A tuning file without the draft settings
still loads and writes none. The reasoning is in
[docs/adr/0001-private-tuning-as-data.md](docs/adr/0001-private-tuning-as-data.md).

Maintainers with access restore it with one command, which reads the repository's location from
1Password (the `op` CLI, signed in) and clones it with the GitHub CLI:

```sh
npm run bootstrap:private
npm run sync:main        # fast-forward main in both checkouts; refuses a dirty tree
```

`npm run bootstrap:private -- --url <owner/name or GitHub URL>` skips 1Password.

## Working with coding agents

The repository is set up for Claude Code and Codex.

- [`AGENTS.md`](AGENTS.md) holds the rules a change has to follow, and points to the files under
  `docs/agents/` that hold each area's own. Codex reads it directly, and
  [`CLAUDE.md`](CLAUDE.md) imports it for Claude Code.
- The flow skills are from [mattpocock/skills](https://github.com/mattpocock/skills) (MIT; see
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)) and are pinned in `skills-lock.json`. Among
  them: `/triage`, `/to-spec`, `/to-tickets`, `/implement`, `/tdd`, `/diagnosing-bugs`,
  `/code-review`, `/grill-me` and `/improve-codebase-architecture`. `/ask-matt` picks one for you.
- The rest are from [jwh3times/skills](https://github.com/jwh3times/skills) (MIT), shared with
  other repositories and pinned the same way; the `shared-skills` block in `AGENTS.md` lists them.
  `/open-pr` checks a branch against the rules in `AGENTS.md`, refreshes the docs and opens the pull
  request; `/land` merges a pull request you name and confirms its release and deploy;
  `/dependabot` reviews the open Dependabot pull requests and hands the ones you name to `/land`;
  `/end-session` records what a session learned, files new work and human follow-ups as issues,
  and cleans up; `/handoff` and `/lets-go` pass a session between machines; `docs-updater`, which
  `/open-pr` and `/end-session` run, keeps these documents true to the code; `/what-next` ranks the
  open issues and pull requests and recommends what to pick up next, changing nothing.
  `/test-prover` checks that tests catch a broken fix. `/ci-triage` reads failed checks and
  `/records-audit` compares the trackers, board, wiki and changelog. `/memory-audit` compares what
  agents remember about this project with these documents, and changes neither. `/tldr` sums up the
  session.
  These skills are never edited here because reinstalling overwrites a local edit, so a fix goes upstream.
- `/deliver`, from the same source, is installed but not turned on here. Only a person starts it, by
  typing it with a spec or a list of ready tickets. It shows its plan and asks its questions first.
  The delivery run then implements the tickets one at a time, opens their pull requests and merges
  them without stopping to ask. It leaves open any that change a path held for the maintainer, and
  sets aside a ticket it cannot finish alone. It refuses to start until the maintainer opts in on
  `main`, by writing both lists of held paths in `docs/agents/delivery.md` and allowing runs in
  `docs/agents/merging.md`. This repository has done neither, so every merge still waits for the
  maintainer's word. `.agents/skills/deliver/settings/delivery.md` says what opting in takes.
- `.agents/skills/` is the installed source. `.claude/skills/` is generated from it by
  `pnpm sync:agents`, and CI fails if the two differ. The same command registers `scripts/guard.mjs`
  in `.claude/settings.json` and `.codex/hooks.json`. In Codex, review and trust the entry in
  `/hooks` after installation and whenever it changes. Untrusted hooks are skipped.
- `.mcp.json` and `.codex/config.toml` give both the same MCP servers, Context7 and Cloudflare's
  documentation; `AGENTS.md` "MCP servers" says what else may join them.
- `docs/agents/` tells the skills where issues live (GitHub Issues and a project board), which
  triage labels to use, where the glossary and decision records go, and how work reaches a
  change through the skills (`.agents/skills/open-pr/settings/dev-flow.md` and `docs/agents/dev-flow.md`). It also holds the settings the
  shared skills read: `workspace.md`, `issue-tracker.md`, `human-follow-up.md`, `docs.md`
  (which document owns which fact), `releases.md`, `open-pr.md`, `handoffs.md`, `dependabot.md`
  (what reviewing a Dependabot pull request takes here), `test-proof.md` (how `test-prover` runs
  one test on its own here) and `merging.md` (from an open pull
  request to a finished merge and deploy, which `/land` reads), and a guide agents read directly:
  `local-runs.md` (the development machine's traps).

To add or update skills, use the [Shared skills commands in AGENTS.md](AGENTS.md#shared-skills)
for both sources, including the pinned snapshot, then regenerate the copy with `pnpm sync:agents`.
Avoid `npx skills update`, which links the generated copy to the source.

## What is not built

- **Most real data providers.** ChatGPT, Claude and Google's four surfaces are implemented
  (`chatgpt.ts`, `claude.ts` and `dataforseo.ts` in `apps/api/src/providers/`, with `mapbox.ts`
  finding the point). Perplexity and Gemini are not;
  `apps/api/src/providers/live.ts` has notes on what each needs.
- **Google results on a plan.** The `google_results` allowance is on no plan. The operator can
  give it to one organization with the limits editor.
- **Undoing a closing.** An owner can close the account from Account settings, and it cannot be
  reopened: there is no waiting period and no undo. What an owner added to a WordPress site stays
  there. A Cloudflare token is deleted here, but stays at Cloudflare, and the closing email does
  not tell the owner to delete it.
- **Switching organizations.** An account has one organization, and accepting an invitation is
  refused while the person belongs to another, so the app shows the first of a user's organizations
  and there is no way to switch.
- **Most kinds of allowance.** A plan and an organization carry allowances, and the operator can set
  them, and the database counts use of one against its number. Nine kinds exist (see
  `allowance_kinds` under [Data model](#data-model)). `drafts` and `review_requests` are counted,
  and the others are included or not and have no number. `fetches` and `review_requests` are on no
  plan until the operator puts them on one; a review request takes from `review_requests`.
  The `wordpress`, `hosted_pages`, `cloudflare`, `google_analytics` and `review_requests` kinds of connection name an allowance, and so does each kind of
  action but the sample one, and nothing else is held to one
  ([#133](https://github.com/jwh3times/Nearcited/issues/133)).
- **Visits beyond the last 30 days.** The card shows the last 30 days of the visits a site reported,
  and of the sessions read from Google Analytics. Older counts are kept and shown nowhere, and a day
  of the line's is a day in UTC, since the counts do not read a location's time zone. How the line's reading is limited (the builders' menus, what each assistant sends) is in
  the known gaps of [docs/architecture.md](docs/architecture.md).
- **Google Analytics beyond one website's sessions from assistants.** A report asks only for sessions
  from the sources on the line's list, and it is not split by host, so a property that measures two
  websites counts them together. A property is matched only by the worker, and a sign-in that reaches
  more than a hundred properties has the rest left out. The tests answer from Google's documentation:
  nothing has been read from a real property, and the sign-in screen has not been through Google's
  review ([#145](https://github.com/jwh3times/Nearcited/issues/145)). More is in the known gaps of
  [docs/architecture.md](docs/architecture.md).
- **Most kinds of draft.** There are three: the note to the author of a page, the description for
  a listing, and the copy for a page on the business's own site. The product publishes that page only on a
  connected WordPress site, on approval; elsewhere the owner does it and says where it is. A task about asking
  customers for reviews has no draft. The simulation uses wording composed by rule.
  A real draft needs instructions for its kind in the private tuning, so a deployment writes none
  on real data until it has them, and one that has them for a note and not for a listing writes
  only notes and offers no task a listing's description; without them only sample text is written,
  for a deployment in mock mode and a test organization.
- **A review-form link on every review site.** A task about asking customers for reviews links
  straight to the review form on bbb.org and trustpilot.com, the two sites whose form address was
  read on their own pages. On the other review sites it links to the listing. On Google it gives the
  review link the owner pasted from Google's own steps; no page of Google's that could be read says
  how its form's address is made from a place ID, so none is built from the one a location holds.
  Nothing looks for a listing or a review link or opens one, so an address is only checked for its
  form, and Google's help does not show what its link looks like, so what is taken for one is where
  accounts of it put it.
- **Who fetched a page, beyond a user agent.** Fetches of a hosted page and of a business's own
  site are counted by the word a fetcher's user agent carries, for ten known fetchers, and each
  shows the last 30 days. A fetcher that names itself otherwise, or not at all, is not counted, and
  one that is not who it says is.
- **Fetches of a site not served through Cloudflare.** A business's own site's fetches are read
  only from its Cloudflare zone, and only for the website's host with or without `www.`. A site
  elsewhere has no other source: no plugin, host's logs or builder's figures. A zone's first read
  goes back only as far as Cloudflare keeps its figures, about a week on its Free and Pro plans.
- **Anything that works from a connection.** An owner or admin can connect a sample account, a
  location's WordPress site, a Cloudflare account or a Google Analytics account, set up an answer subdomain, or simulate a location's review requests, and remove any of them. Beyond the WordPress site itself (its one
  choice) and the front page it reads before proposing, a Cloudflare token's zones and their
  request counts, and a Google sign-in's properties and their sessions from assistants, nothing reads
  anything from an account, and nothing is done through a Cloudflare or a Google Analytics one. A
  page task's copy is also published on an answer subdomain. The
  things published to a WordPress site are the business details block on a home page that is a
  page and a page task's copy as a new page; the owner still puts anything else on their site
  themselves. There is no other real kind
  of connection (a Google profile or a live customer source). The other thing done through a connection is
  the sample kind of action, which sets the opening line of a made-up listing. The sample kind never fails and needs no allowance;
  a WordPress connection breaks when the site refuses its password, a Cloudflare one when Cloudflare
  refuses its token, a Google Analytics one when Google refuses its sign-in, and any of them pauses
  when a plan stops including it. Signing in
  again to a connection that refused its sign-in, without removing it, is not built: it is removed
  and connected again.
- **Automated review email.** Only sample setup and simulation are available. The Worker rejects
  forwarded receipts and cannot send real review requests. Opt-out links, hard bounce and complaint
  processing, direct links and printable review codes remain available
  ([#295](https://github.com/jwh3times/Nearcited/issues/295)). The privacy center's form works only
  in a simulation, and a request sent to the privacy contact by email is not tracked in the app.
- **Most real kinds of action.** Three are built, the business details on a WordPress home page,
  a page task's copy published as a new page there and the same copy served on an answer subdomain
  ([ADR 0014](docs/adr/0014-only-the-worker-carries-out-an-action.md) and
  [ADR 0018](docs/adr/0018-on-a-business-site-the-product-changes-only-what-it-made.md)). All take
  from an allowance, which counts nothing but for a review request, and nothing limits how long
  what they replaced is kept.
  A page is not proposed where a page already sits at the address its title makes, and one
  that is taken back goes to WordPress's trash. A site whose front page shows the latest posts is offered nothing, and a page builder or caching
  plugin may keep the block from showing. The sample kind is given 30 days to keep what it
  replaced, so that dropping can be seen, and does no task's work.
- **A comparison of the structured details with what is on file.** The on-page check passes for a
  JSON-LD block that names this business and gives an address. What else the block says, such as a
  phone number or street address, is not compared with what is on file, so one that differs
  passes. Opening hours are not held, so the block has none.
- **An alert about a wrong address.** A drop, a business named for the first time, a site read for
  the first time and a phone number the answers give that is not the location's are built, shown
  on the Overview tab, counted on the locations table and emailed to the owners in the scan
  report. The address an answer gives is not compared, and there is no plan to: an answer gives
  part of one, abbreviated differently each time.

More detail, and the open product questions, in [docs/architecture.md](docs/architecture.md).
What is planned, in order, is in [Build order](https://github.com/jwh3times/Nearcited/issues/15).

## Contributing and security

Issues are welcome; outside pull requests are not being accepted yet. See
[CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities privately, as described in
[SECURITY.md](SECURITY.md).

## License

Copyright (C) 2026 Jerry Holland.

Nearcited is free software: you may use, modify and share it under the terms of the
[GNU Affero General Public License, version 3](LICENSE). If you let other people use a modified
version over a network, that license requires you to offer them its source. It comes with no
warranty.

The packages the web app is built from keep their own licences, which ask that their notice go
wherever a copy does. So the web build writes `third-party-licenses.md` into `apps/web/dist`, with
one section for each package the bundle includes: its name, version, licence identifier and the
licence's text. The Worker serves it with the rest of the build, at `/third-party-licenses.md` and
without signing in, and a comment in the app's `index.html` says where it is. The build also keeps,
in the bundled JavaScript, the short licence notices those packages carry in their own code, which
a minified build would otherwise drop; some name code inside a package that its licence file does
not. Both cover the web app's bundle, which is what a browser is sent, and not the Worker's own
packages, which run on the server.
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) covers the files kept in this repository under
their own licence.
