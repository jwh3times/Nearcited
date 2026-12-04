# Local runs

Traps on a development machine, most of them seen on the maintainer's Windows machine.

## Other projects share the machine

Other projects run their own local Supabase stacks and Workers on the same machine. Another
project's stack has held 54321 and 54322, and `taskkill /F /IM workerd.exe` once stopped every
project's `workerd`, not only Nearcited's.

- Stop a Worker by the PID listening on its own port (8787, 8788), never by image name.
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
| 54330–54339 | The Supabase stack: shadow DB 54330, API 54331, DB 54332, Studio 54333, mail catcher 54334 (SMTP 54335, POP3 54336), analytics 54337, edge-function inspector 54338, pooler 54339 | `supabase/config.toml`; the URLs in the env files and `apps/e2e/support/stack.ts` |
| 5833 | Postgres for the store integration test, run in Docker | below, `scripts/integration-db.sh` |
| 41400 | The Worker's devtools inspector | `apps/api/package.json` `--inspector-port` |
| 41401 | The Pages Worker's devtools inspector | `apps/pages/package.json` `--inspector-port` |
| 41402 | PostgREST for the store integration test, run in Docker | below |

Reserved for slot 4 and unused: 5832 (Postgres), 5834 (end-to-end Postgres), 5450 (pgAdmin), 8084
(an app or container). Never use 9229, the default inspector port, or another project's port.
Vite and both Workers fail on a taken port rather than move to the next one.

## Looking at a page without a browser session

To screenshot a page of the web app headlessly on Windows:

- Serve the **built** app (`apps/web/dist`, from `pnpm check` or `pnpm build`) and canned `/api/*`
  responses from one small Node server on its own port. The dev server plus a separate stand-in API
  produced "could not be loaded" pages.
- Run Edge with `--headless=new --user-data-dir=<a fresh folder each run> --virtual-time-budget=7000
  --screenshot=<Windows path>`. Without a fresh profile it often exits without writing a file, so try
  two or three profiles and stop at the first that writes.
- Edge won't lay out narrower than about 500 px, so a phone width can't be checked this way. Say so
  when a view (a phone width, a signed-in page) wasn't seen.

## The store integration test

README "Integration tests" runs `scripts/integration-db.sh` with `psql` on the host and PostgREST
on the host network, as CI does. The Windows machine has neither, so run both in Docker:

- Make a user-defined Docker network and start `postgres:17` (`POSTGRES_PASSWORD=postgres`) on it,
  with its port mapped to 5833 (`-p 5833:5432`, [Ports](#ports)).
- Load what `scripts/integration-db.sh` loads, in its order, by piping each file to `psql` inside
  the container (`docker exec -i <pg> psql -U postgres -v ON_ERROR_STOP=1 < <file>`):
  `packages/db/test/supabase-shim.sql`, every file in `supabase/migrations/` in name order, then the
  script's closing insert of the three test users.
- Then start `postgrest/postgrest:v13.0.4` on the same network, with its port mapped to 41402
  (`-p 41402:3000`), `PGRST_DB_URI=postgres://authenticator:postgres@<pg>:5432/postgres`
  (`<pg>` is the Postgres container's name), `PGRST_DB_SCHEMAS=public`, `PGRST_DB_ANON_ROLE=anon` and a
  `PGRST_JWT_SECRET`. It needs the roles the migrations make, so it starts after them.
- Run the test with a longer timeout:

  ```sh
  POSTGREST_URL=http://127.0.0.1:41402 POSTGREST_JWT_SECRET=<the same secret> \
    pnpm --filter @nearcited/api exec vitest run test/supabase-store.integration.test.ts --testTimeout 120000
  ```

  Without `--testTimeout`, Vitest's 5-second default times out the round-trip test through Docker,
  and the paging test then fails on the rows it left.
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

## Adding a dependency

On Windows, `pnpm install` drops the lockfile's `libc:` lines, so a plain install after adding a
dependency rewrites entries the change has nothing to do with. Start from `main`'s
`pnpm-lock.yaml`, add only the new package's entries (its importer, its `packages:` entry and its
`snapshots:` entry), and confirm with `pnpm install --frozen-lockfile`, the install CI runs.

## The companion's wiki

The private companion's wiki is turned on but has no pages yet, so cloning `<repo>.wiki.git` answers
"Repository not found" while the main repository answers with the same credentials. Report it as
empty, not unreachable. The first human follow-up whose steps go there creates the page in GitHub's
web interface before a push can work.
