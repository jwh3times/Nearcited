# Local runs

Traps on a development machine, most of them seen on the maintainer's Windows machine.

## Other projects share the machine

Other projects run their own local Supabase stacks and Workers on the same machine. Another
project's stack has held 54321 and 54322, and `taskkill /F /IM workerd.exe` once stopped every
project's `workerd`, not only Nearcited's.

- Stop a Worker by the PID listening on its own port (8787, 8788), never by image name, after the
  `wrangler` that started it ([below](#stopping-and-rebuilding-the-worker)).
- Before touching a container or port, check its name is `supabase_*_nearcited`; ask about anything
  else.
- Read a Supabase command's `Target:` line before believing its output: a bare `db push --dry-run`
  and `migration list` once read another project's database and reported a migration history that
  looked badly wrong.

## Ports

So every project can run at once, each holds its own host ports. Nearcited has slot 4 (the
standard web-stack ports), Supabase block 54330–54339 and private block 41400–41499. Use only
these. A new port takes the lowest unused number in the private block and is added here in the
same change. On the maintainer's Windows machine the machine-wide map is `C:\dev\PORTS.md`; other
checkouts may not have it, and this list stands on its own.

| Port | What | Set in |
| --- | --- | --- |
| 5573 | Vite dev server (`apps/web`) | `apps/web/vite.config.ts` (`strictPort`), `supabase/config.toml` `site_url` and redirect URLs, `apps/e2e`, `APP_URL` in `apps/api/.dev.vars` |
| 4573 | Vite preview (`apps/web`) | `apps/web/vite.config.ts` (`strictPort`) |
| 8787 | The Worker, `wrangler dev` | `apps/api/package.json` `dev`, Vite's proxy, the redirect URLs |
| 8788 | The Pages Worker, `wrangler dev` | `apps/pages/package.json` `dev` |
| 54330–54339 | The Supabase stack: shadow DB 54330, API 54331, DB 54332, Studio 54333, mail catcher 54334 (SMTP 54335, POP3 54336), analytics 54337, edge-function inspector 54338, pooler 54339 | `supabase/config.toml`; the URLs in the env files and `apps/e2e/support/stack.ts`; the block CI reserves before the stack starts, in `.github/workflows/ci.yml` |
| 5833 | Postgres for the store integration test, run in Docker | below, `scripts/integration-db.sh` |
| 41400 | The Worker's devtools inspector | `apps/api/package.json` `--inspector-port` |
| 41401 | The Pages Worker's devtools inspector | `apps/pages/package.json` `--inspector-port` |
| 41402 | PostgREST for the store integration test, run in Docker | below |

Reserved for slot 4 and unused: 5832 (Postgres), 5834 (end-to-end Postgres), 5450 (pgAdmin), 8084
(an app or container). Never use 9229, the default inspector port, or another project's port.
Vite and both Workers fail on a taken port rather than move to the next one.

## Stopping and rebuilding the Worker

`pnpm dev` and `pnpm --filter @nearcited/api dev` run `wrangler dev`, a Node process that starts
the `workerd` listening on 8787 and starts it again when it exits. Stopping only the PID on 8787
leaves the `wrangler` processes running, and a new runtime is soon listening on 8787 again.

- Stop the `wrangler` node processes first, found by a command line that names this checkout's path
  and `wrangler` (on Windows, `Get-CimInstance Win32_Process -Filter "Name = 'node.exe'"` and its
  `CommandLine`), never every `node`. Then stop the PID still listening on the port, and confirm the
  port is free before starting anything on it.
- Stop the Worker before rebuilding the web app it serves. Running
  `pnpm --filter @nearcited/web build` while the Worker served `apps/web/dist` crashed it ("The
  Workers runtime crashed unexpectedly and is being restarted"), and the restarted runtime stopped
  answering. Stop it, build, then start it again.

## Running tests on Windows

The local stack retains test organizations. Loading thousands of rows on `/operator` can time
out a browser test, including `review-suspensions.spec.ts` or the Plans test in `operator.spec.ts`.
Run the affected test alone before diagnosing a failure.

In Git Bash the `npx vitest` and `npx tsc` shims can pass Node a path under
`/proc/cygdrive/` that it cannot open. From a package folder use
`node node_modules/vitest/vitest.mjs run <file>` and `node ../../node_modules/typescript/bin/tsc`.

The Windows clipboard can return CRLF for a request copied with LF. In `asking.spec.ts` the
two tests that compare the whole request to send can fail on that difference alone.

## Checking phone layouts

In every `@phone` test measure sideways overflow with
`document.documentElement.scrollWidth - document.documentElement.clientWidth`.
On an emulated phone `window.innerWidth` can grow with overflowing content and hide the spill.

## Looking at a page without a browser session

Two ways to screenshot a page of the web app headlessly on Windows. To see a signed-in page or a
phone width, use Playwright against the local stack; Edge with canned responses suits a page
whose responses are easier to write by hand.

### Playwright against the local stack

It needs the local stack running, the env files written and the shell's `E2E_*` variables unset
([below](#the-shells-e2e_-variables)).

- Write a throwaway spec in `apps/e2e/tests/` and delete it after the run. Set up with
  `createAccount`, `withScannedLocation`, `signIn` and `api` from `apps/e2e/support/account.ts`.
- For a phone, `test.use` Playwright's `devices["Pixel 7"]` without its `defaultBrowserType`; for
  dark, `colorScheme: "dark"`. Leave `@phone` out of the test's title, as the `desktop` project
  skips those.
- Catch a state that a mock scan passes through too fast with `page.route`, rewriting the
  response that shows it.
- Run it alone: `pnpm exec playwright test <file> --project=desktop`, from `apps/e2e`.
- The local stack keeps every account the browser tests ever made (more than 3,000 organizations on
  the maintainer's machine in December 2026), so `/operator` renders thousands of rows and a
  full-page shot of it is tens of thousands of pixels tall. Trim its lists with `page.route` on
  `/api/operator/overview`, `/api/operator/accounts`, `/api/operator/spend` and
  `/api/operator/audits`: fetch the real response (`route.fetch()`), slice its lists, and
  `route.fulfill` with the result. Say in the PR that the figures shown were trimmed.
- Keep each image openable: take a tall page in chunks, `page.screenshot` with `fullPage: true`,
  `scale: "css"` and a `clip` of 1500 px of height per chunk, and cap how many chunks are taken.

### Edge with canned responses

- Serve the **built** app (`apps/web/dist`, from `pnpm check` or `pnpm build`) and canned `/api/*`
  responses from one small Node server on its own port. The dev server plus a separate stand-in API
  produced "could not be loaded" pages.
- Run Edge with `--headless=new --user-data-dir=<a fresh folder each run> --virtual-time-budget=7000
  --screenshot=<Windows path>`. Without a fresh profile it often exits without writing a file, so try
  two or three profiles and stop at the first that writes.
- Edge won't lay out narrower than about 500 px, so a phone width can't be checked this way; use
  Playwright above. Say so when a view wasn't seen.

## The store integration test

README "Integration tests" runs `scripts/integration-db.sh` with `psql` on the host and PostgREST
on the host network, as CI does. The Windows machine has neither, so run both in Docker:

- Make a user-defined Docker network and start `postgres:17` (`POSTGRES_PASSWORD=postgres`) on it,
  with its port mapped to 5833 (`-p 5833:5432`, [Ports](#ports)).
- Load what `scripts/integration-db.sh` loads, in its order, by piping each file to `psql` inside
  the container (`docker exec -i <pg> psql -U postgres -v ON_ERROR_STOP=1 < <file>`):
  `packages/db/test/supabase-shim.sql`, every file in `supabase/migrations/` in name order, then the
  script's closing SQL: the fixed `review_clock()`, the stop key's digest and the test users. The
  SQL shim creates the roles PostgREST needs before the migrations run.
- Then start `postgrest/postgrest:v13.0.4` on the same network, with its port mapped to 41402
  (`-p 41402:3000`), `PGRST_DB_URI=postgres://authenticator:postgres@<pg>:5432/postgres`
  (`<pg>` is the Postgres container's name), `PGRST_DB_SCHEMAS=public`, `PGRST_DB_ANON_ROLE=anon` and a
  `PGRST_JWT_SECRET`.
- Run the test with a longer timeout:

  ```sh
  POSTGREST_URL=http://127.0.0.1:41402 POSTGREST_JWT_SECRET=<the same secret> \
    pnpm --filter @nearcited/api exec vitest run test/supabase-store.integration.test.ts --testTimeout 120000
  ```

  Without `--testTimeout`, Vitest's 5-second default times out the round-trip test through Docker,
  and the paging test then fails on the rows it left.
- That `review_clock()` gives the same time all day, so rows a test files one after another share it
  and a list sorted by time falls back to its random id. Compare such a list without its order: an
  assertion on it passed here three times and failed 5 of 10 runs on fresh databases (#531).
- Remove both containers (`docker rm -f`, as `docs/agents/workspace.md` "Dev stack" says) and the
  network afterwards.

## A stack started from its backup

`pnpm exec supabase start` on a stack that was stopped says it starts the database "from backup",
and applies no migration added since it last ran. On 2026-12-03, after another project's stack had
held its ports, it came up without that day's three migrations, and the browser tests failed with
`column locations.next_scan_at does not exist` (a 500 from creating a location).

- Before the browser tests on a restarted stack, run `pnpm exec supabase migration list` (reading
  its `Target:` line, above). A local migration with no applied entry is pending: apply it with
  `pnpm exec supabase migration up`, which keeps the data, as `docs/agents/workspace.md`
  "Hook: after sync" offers. Never `supabase db reset`.

## The shell's `E2E_*` variables

The maintainer's shell exports `E2E_SUPABASE_URL`, `E2E_SUPABASE_ANON_KEY`, `E2E_TEST_EMAIL` and
`E2E_TEST_PASSWORD`, for runs against the deployment. The end-to-end tests take `E2E_SUPABASE_URL`
over `apps/web/.env.local` (`apps/e2e/support/stack.ts`), so a local `pnpm e2e` signs in against
the deployment with the local key and fails with 401 "Invalid API key".

- Run local end-to-end tests with them unset:
  `env -u E2E_SUPABASE_URL -u E2E_SUPABASE_ANON_KEY -u E2E_TEST_EMAIL -u E2E_TEST_PASSWORD pnpm e2e`.
- Never print their values.

## An env file with no `CONNECTIONS_KEY`

`pnpm local:env` makes a `CONNECTIONS_KEY` only in a file it writes, and it leaves a file that is
already there alone (`scripts/local-env.mjs`). An `apps/api/.dev.vars` written before the example
had the line has no key, and every browser test that connects something fails in its setup with
503 `connections_unavailable` ("Nothing can be connected here: this deployment has no key to keep
a sign-in with."): the tests in `actions.spec.ts` and "connects a sample account…" in
`connections.spec.ts`.

- Never `--force` it: that rewrites every env file with a new key (`docs/agents/workspace.md`).
- Give the file a key only when it has none, no line or a blank `CONNECTIONS_KEY=`: 32 random
  bytes in base64, on that blank line or as one added line, written straight into the file
  without printing it. That loses nothing, since no sign-in could be sealed without a key.
  The file is a protected path (`docs/agents/guard.md`), so ask the user first.

## Clipboard reads on Windows

On the maintainer's Windows machine, a browser test that copies text of more than one line and
reads it back with `navigator.clipboard.readText()` gets four extra spaces at the end of each line,
and fails. A single-line copy reads back as written, and the same tests pass in CI on Linux. Four
fail this way locally, which is not a regression:

- `asking.spec.ts`: "hands over a request to send once the link is kept, and copies it whole" and
  "asks on the site the task is for, with its review form where that is known";
- `drafts.spec.ts`: "writes a draft for a task once the business has said what it does, and keeps
  it";
- `pages.spec.ts`: "writes the copy for a page that answers a prompt, and counts the answers once
  it is up".

## Dates in the browser's locale and time zone

Most of the web app's dates are written with `Intl.DateTimeFormat(undefined, …)`, in the browser's
own locale and time zone: `formatDate` (`apps/web/src/lib/format.ts`) and the shareable audit's
dates (`apps/web/src/pages/Audit.tsx`) among them. A few pin `"en-US"` and UTC, such as
`formatMonth`. A browser test that asserts a date in the browser's locale passes or fails by the
machine it runs on: a local run on the maintainer's machine, which is not on UTC, read back a
different day than the spec expected.

- Pin both in the spec, as `apps/e2e/tests/audit.spec.ts` does:
  `test.use({ locale: "en-US", timezoneId: "UTC" })`.

## Adding a dependency

On Windows, `pnpm install` drops the lockfile's `libc:` lines, so a plain install after adding a
dependency rewrites entries the change has nothing to do with. Start from `main`'s
`pnpm-lock.yaml`, add only the new package's entries (its importer, its `packages:` entry and its
`snapshots:` entry), and confirm with `pnpm install --frozen-lockfile`, the install CI runs.

Bumping a package already there takes too many entries to write by hand: run `pnpm install`, then
put back each `libc:` line from `main`'s lockfile in the same package entry, after its `os:` line
(34 lines in #424). The lockfile's diff then touches no `libc:` line; confirm with
`pnpm install --frozen-lockfile`.

## A pull that changed the lockfile

`node_modules` keeps the old packages until `pnpm install --frozen-lockfile` runs, and a stale
Supabase CLI then fails `scripts/local-env.test.mjs`, which holds the CLI to the version the root
`package.json` pins (after the Dependabot merge #330). `end-session` and `lets-go` install from a
changed lockfile after their sync; after a pull by hand, run it before any check.

## The companion's wiki

The private companion's wiki is turned on but has no pages yet, so cloning `<repo>.wiki.git` answers
"Repository not found" while the main repository answers with the same credentials. Report it as
empty, not unreachable. The first human follow-up whose steps go there creates the page in GitHub's
web interface before a push can work.
