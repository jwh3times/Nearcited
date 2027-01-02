# Docs

## Doc map

- `README.md` — anyone arriving: what the product is and its status, stack, layout, local setup,
  configuration, commands, API table, data model, tests, deploy, repository automation, private
  companion, working with coding agents, what is not built. **When:**
  - a route is added, removed or changed (the files the Routes drift probe below reads): the API
    table, and the paragraph above it naming the routes that need no sign-in;
  - a migration is added (`supabase/migrations/`), or a usage limit or plan setting changes: Data
    model, and the sentence naming the migration files;
  - a wire type adds or removes a surface, query kind, status or frequency value it names
    (`packages/shared/src/schemas.ts`);
  - an environment variable or binding changes (`apps/api/src/env.ts`, `apps/api/deployment.json`, `apps/api/cloudflare.config.ts`,
    the Pages Worker's `Env` in `apps/pages/src/index.ts`, `apps/pages/cloudflare.config.ts`, the
    `.example` files): Configuration, and Deploy when a deploy step changed;
  - the user-visible scan flow or scoring changes (`apps/api/src/scans/`,
    `packages/shared/src/scoring.ts`): "How it works";
  - the tuning schema or its bundling changes: "Private companion";
  - a provider is added or changed (`apps/api/src/providers/`): the status line, "What is not
    built", the `PROVIDER_MODE` notes under Deploy;
  - a known gap closes or opens: "What is not built" — what exists today; planned work lives in
    issues;
  - a command, script or package is added (`package.json` files, `scripts/`): Commands and Layout,
    and "Private companion" for a script that manages `private/`;
  - CI, Dependabot, the ruleset or a workflow changes (`.github/`), or a repository variable or
    secret a workflow reads (`vars.`, `secrets.`): "Repository automation", and Deploy for one the
    Deploy workflow reads;
  - a skill is added, removed or replaced (`.agents/skills/`, `skills-lock.json`): "Working with
    coding agents" and Layout;
  - delivery runs are turned on or off (`docs/agents/delivery.md`, or the sentence in
    `docs/agents/merging.md` that allows them): "Working with coding agents", its `/deliver` entry;
  - the app's navigation, where a page is linked from, or the theme choice changes
    (`apps/web/src/components/Shell.tsx`, `apps/web/src/lib/theme.ts`): "How it works", where it
    says what the app bar holds and where each page is linked from;
  - a location tab, a component it uses or the web app's logic changes
    (`apps/web/src/components/*Tab.tsx` and the components they use, such as `Quote.tsx`;
    `apps/web/src/lib/`, such as `answers.ts`): "How it works", where it describes that tab, and
    the `apps/web` and `apps/e2e` lists under Tests, which say what each part is tested for.
  - what a page or component shows or says changes (`apps/web/src/pages/*.tsx`, including
    `Locations.tsx`, or `apps/web/src/components/*.tsx`, including `LocationHeader.tsx`).
    Check "How it works" and the matching sections of `docs/architecture.md`.
  - a browser or smoke test changes in `apps/e2e/tests/` or `apps/e2e/smoke/`. Check Tests
    under `apps/e2e`.
  - a page task, its draft or its publishing changes (`packages/shared/src/pages.ts`,
    `apps/api/src/actions/`, `apps/api/src/drafts/`, `apps/api/src/tasks.ts`). Check "How it works"
    and the API rows for `POST /api/locations/:locationId/tasks/:taskId/draft` and
    `GET /api/locations/:id` (`page_tasks`).
- `docs/architecture.md` — developers: how a scan flows, failure handling, tenancy, Worker limits,
  known gaps, open product questions, and how each provider bills a check (a vendor's published
  rate may be quoted; never what a check was measured to use or cost). **When:**
  - a page task, its draft or its publishing changes (files above). Check "Tasks", "Actions"
    and "Drafts".
  - what reads `next_scan_at` or how the app explains scan timing changes
    (`apps/web/src/lib/location-tiles.ts`, `location.ts`, `overview.ts`). Check "How a scan runs"
    where it names those readers.
  - who can read or write a row, or a usage cap, changes (`supabase/migrations/`): Tenancy;
  - scan behaviour changes (`apps/api/src/scans/`, `apps/api/src/index.ts`, the queue or cron
    settings in `apps/api/deployment.json` or `apps/api/cloudflare.config.ts`): "How a scan runs", its failure handling, "Limits to
    design around";
  - which paths reach the Worker, or what is mounted beside the API, changes (the `proxy` in
    `apps/web/vite.config.ts`, the `assets` block of `apps/api/cloudflare.config.ts` and its
    `runWorkerFirst`, the `root.route(` lines in `apps/api/src/app.ts`, `apps/api/src/found.ts`):
    "One Worker, four entry points", its `fetch` paragraph;
  - a queue message type is added, removed or reshaped (the `SCAN_QUEUE` message union in
    `apps/api/src/env.ts`, and each `*MessageSchema` it takes from
    `packages/shared/src/schemas.ts`): "One Worker, four entry points", its `queue` paragraph;
  - the tuning schema or bundling changes (`packages/shared/src/tuning.ts`,
    `scripts/prepare-tuning.mjs`, `apps/api/src/tuning.ts`, `scripts/check-worker.mjs` or
    `apps/api/vite.config.ts`): "Tuning";
  - counting or scoring changes (`packages/shared/src/scoring.ts`, the window in
    `apps/api/src/scans/runner.ts`): "Rates over a window of scans";
  - a provider is added or changed: "Live providers", how it bills a check and which tuning values
    move the cost;
  - a known gap closes (only once the code confirms it) or opens: "Known gaps";
  - what the operator reading through an account sees or is offered on a page changes
    (`apps/web/src/pages/`, `useViewing` in `apps/web/src/lib/viewing.tsx`): the section that
    describes that page, and the read-through in "Tenancy".
  "Open product questions" is the owner's: report a change that appears to answer one and leave the
  text as it is.
- `AGENTS.md` — coding agents: the rules every change follows and a pointer to each area's rule
  file, the commands agents run, the development-flow gate, the private-companion rules, the skill
  and agent setup. Codex reads at most 32 KiB of it: keep it under 30,000 bytes by putting an
  area's rules in its file. **When:** a project rule is added or changed: Rules, or the area file
  it points to (and `docs/agents/open-pr.md`'s `## Rule triggers`, and the PR template's checklist
  line); an area gets a rule file: its line under Rules "Area rules"; a command agents run: Commands; a skill or agent is added, removed or
  replaced: Agent skills; an MCP server is shared or dropped: MCP servers. The text between each
  pair of `shared:<name>` markers is generated by `pnpm sync:agents` from
  `.agents/skills/open-pr/settings/agents-md.md`: `frozen` here, fixed upstream and reinstalled.
- `docs/agents/billing.md`, `docs/agents/accounts.md`, `docs/agents/connections.md`,
  `docs/agents/actions-and-drafts.md`, `docs/agents/scan-results.md`,
  `docs/agents/sites-and-pages.md`, `docs/agents/review-requests.md`, `docs/agents/ui.md` — coding
  agents: each area's project rules, which bind like the rules in `AGENTS.md`, whose "Area rules"
  list says when to read each. **When:** a rule in that area is added or changed (and
  `docs/agents/open-pr.md`'s `## Rule triggers`, and the PR template's checklist line), or a file
  it names is renamed.
- `CLAUDE.md` — the `@AGENTS.md` import and Claude Code-only mechanics; never project rules.
  **When:** the skills mirror or subagent mechanics change.
- `SECURITY.md` — security reporters: how to report, and which reports matter most. **When:** a
  route becomes reachable without sign-in or uses the admin client, or a function, table or
  secret is added whose misuse would be a report.
- `CONTRIBUTING.md` — how to raise a bug or idea, the outside pull request policy, the pre-push
  command. **When:** that policy or `pnpm check` changes.
- `GLOSSARY.md` — settled terms, written through `/domain-modeling`. `frozen` for this skill:
  report a term a change settles or contradicts instead of editing it.
- `docs/adr/*.md` — accepted decisions. `frozen`: a changed decision is a new record, made through
  `/domain-modeling`; report a contradiction between an ADR and the code.
- `docs/agents/dev-flow.md` — what this repository adds to the shared development flow: commit
  subjects, bump and release details, and how a slice that finishes its own ticket links both.
  **When:** one of those changes; the PR template's first line follows the shared flow's linking
  rule.
- `docs/agents/merging.md`, `docs/agents/local-runs.md` — from open PR to finished merge and
  deploy and the development machine's traps. `land` reads `merging.md` for Dependabot catch-up
  and Deploys and uses the defaults for Merge command, Catch-up and Release workflow.
  **When:** the trigger, checkout ref or deployment of `deploy.yml` or `version.yml` changes,
  the Dependabot catch-up command changes, a
  merge, deploy or local-run lesson is learned that no check enforces, or a command they quote
  changes; a host port is set or reserved anywhere (`supabase/config.toml`, a `package.json` `dev`
  script, `vite.config.ts`, `.github/workflows/ci.yml`): `local-runs.md` "Ports".
- `docs/agents/dependabot.md` — what reviewing a Dependabot PR takes here: the install to
  reproduce, where each dependency is used, the stack facts a review must not get wrong, and the
  known fix for each kind of bump that has broken before. Read by the `dependabot` skill. **When:**
  `.github/dependabot.yml`, a workflow's actions or `with:` inputs, a toolchain pin (`.nvmrc`,
  `packageManager`) or a package's major dependencies change, or a fix to a Dependabot PR or alert
  is confirmed.
- `docs/agents/issue-tracker.md`, `docs/agents/triage-labels.md`, `docs/agents/domain.md` — where
  issues live, the board and its fields, the label vocabulary, where the glossary and decision
  records live. **When:** a tracker, a board field or option, or a label changes.
- `docs/agents/workspace.md`, `docs/agents/human-follow-up.md`, `docs/agents/docs.md`,
  `docs/agents/releases.md`, `docs/agents/open-pr.md`, `docs/agents/handoffs.md`,
  `docs/agents/test-proof.md` — the settings the shared skills read. **When:** a required check or
  CI job changes (`.github/workflows/ci.yml`, the ruleset): `open-pr.md` `Fast checks`; a project rule
  changes: `open-pr.md` `## Rule triggers`; a build or test output path, an ignored local file or a
  dev-stack command changes: `workspace.md`; a test runner, a package's `test` script or a test
  folder changes: `test-proof.md`; a document is added, renamed or retired: this `Doc map`.
- `docs/agents/guard.md` — the commands and paths `scripts/guard.mjs` stops here, on top of its
  shared rules. **When:** a **Never run** command, a dev-stack command or a never-remove path in
  `workspace.md` changes, or a production step in `merging.md` or a trap in `local-runs.md`.
- `.github/pull_request_template.md` — the issue line it opens with and the before-merging
  checklist, a short subset of the rules in `AGENTS.md`. **When:** the linking rule changes, or the
  rule a checklist line names changes.
- `apps/api/.dev.vars.example`, `apps/pages/.dev.vars.example`, `apps/web/.env.example` — every
  string variable each app reads. **When:** an `Env` interface or an `import.meta.env.VITE_` read
  changes. `.dev.vars.example` lists every string variable in `Env`, defaults included, and leaves
  out the bindings (`ASSETS`, `SCAN_QUEUE`).
- `.agents/skills/*/**` — skills, mirrored to `.claude/skills/`. The `mattpocock/skills` set in
  `skills-lock.json`, and the skills from `jwh3times/skills` that the `shared-skills` block in
  `AGENTS.md` installs: `frozen` here, fixed upstream and reinstalled. **When:** a skill is added,
  removed or replaced: `AGENTS.md` "Agent skills", README "Working with coding agents", and report
  the change to the owner-only `THIRD_PARTY_NOTICES.md` when a skill's source changes.
- `CHANGELOG.md` — every release, one dated section per merge to `main`, naming the version it
  minted. `frozen`: `.github/workflows/version.yml` stamps each section after the merge; a branch
  edits only the policy at the top, or backfills a section for a version tagged before the move to
  `stamp-on-tag` with none.
- `changelog.d/*.md` — one fragment per branch, its changelog entries, which `version.yml` stamps
  into the merge's section and deletes. `ship-owned`: `open-pr` writes the branch's own; a fragment
  already on `main` belongs to the merge that added it.
- `changelog.d/README.md` — how a fragment is named and written. **When:** the fragment format or
  the stamping changes.
- `LICENSE`, `THIRD_PARTY_NOTICES.md`, the copyright line — `owner-only`.
- `private/README.md` — the companion's index: what belongs there, each file's class (living,
  reference snapshot, historical evidence) and what it owns, and its rules. **When:** a private file
  is added, moved, finished or retired, or a living file's review state changes.
- `private/pricing/*.md` — dated reference snapshots of measured costs and pricing decisions.
  `amend-only`.
- `private/ops/audits.md` — every shareable audit created. `append-only`: a row per `audit:create`.
- `private/ops/hand-test.md` — the hand test's protocol and one record per business. **When:** the
  hand test advances.

**Never in public docs:** provider prompt text, sampling and score weights; pricing, plan design,
vendor quotes and comparisons; what any check, draft or other work was measured to use or to cost,
or how models compared on cost (a provider's published rate is public; a recorded response in a
test carries made-up usage numbers); any real customer's or prospect's name, audit output or
outreach; security review findings and exploit-level detail; deployment runbooks and resource
names; the companion's name or locator, and any reference to a private issue; key values.

## Docs validation

`node scripts/check-docs.mjs`

## Generated-config check

`node scripts/sync-agents.mjs --check && node scripts/check-skills.mjs`

## Drift probes

- Routes: `grep -rE '\b(app|[a-z][A-Za-z]*Routes)\.(get|post|patch|put|delete|on)\('` over
  `apps/api/src/app.ts`, `apps/api/src/found.ts`, `apps/api/src/routes/` and any other file a
  `.route(` line in `app.ts` mounts — one README API-table row per method and path, counting
  each method in an `.on(...)` call separately.
  It matches the call, so a route whose path is on the next line counts. A router mounted under
  a name the pattern misses adds its name to the pattern
- Environment: the `Env` interface in `apps/api/src/env.ts` against README Configuration and
  `apps/api/.dev.vars.example`; the Pages Worker's `Env` in `apps/pages/src/index.ts` against the
  same table and `apps/pages/.dev.vars.example`; `import.meta.env.VITE_` in `apps/web/src` against
  `apps/web/.env.example`
- Workflow variables and secrets: `grep -rhoE '(vars|secrets)\.[A-Z_]+' .github/workflows/` —
  each name in README Deploy or "Repository automation", called a repository variable or secret
  there, not only mentioned
- Tables: `create table` in `supabase/migrations/*.sql` against the README Data model
- Commands: `scripts` in the root `package.json` against the README Commands table
- Surfaces and enums: `SURFACES`, `QUERY_KINDS` and the `z.enum` lists in
  `packages/shared/src/schemas.ts`
- Required checks: the `name:` of each job under `jobs:` in `.github/workflows/ci.yml` and
  `.github/workflows/changelog.yml`, and
  `gh api repos/jwh3times/Nearcited/rules/branches/main` (required checks, pull request, code
  scanning, Copilot review), against README "Repository automation" and `docs/agents/open-pr.md`
- Schedules and limits: `crons` in `apps/api/deployment.json`, `maxRetries` and `maxBatchSize` in `apps/api/cloudflare.config.ts`;
  `HISTORY_LIMIT` in `apps/api/src/routes/scans.ts`
- Generated copies: `pnpm sync:agents:check`
- Internal links: every relative link and `#anchor` in the documents touched resolves
