# Workspace

## Running pnpm

Every command below is the repository's `pnpm` form. Where `pnpm` is not on `PATH` (Node 26 ships
no Corepack), `npx pnpm@10.28.0 <args>` runs the same command — the version in `packageManager`.

## Private companion

`private/` — an independent Git repository (not a submodule), ignored by this one (`/private/` in
`.gitignore`) and restored by authorized maintainers with `npm run bootstrap:private`, which reads
its locator from 1Password. Repository: `discover: git -C private remote get-url origin` — this
repository never names it (`AGENTS.md`, "Private companion"). `private/README.md` is its index. A
public clone has no companion, and everything here installs, passes `pnpm check` and runs in mock
mode without it.

## Companion commit checks

- A file added, moved or retired has its row in `private/README.md`'s "Document authority" table in
  the same commit.

## Safe-to-remove paths

- `apps/web/dist/` — `pnpm build` output; the Worker's assets point at it, so `pnpm dev` needs
  `pnpm build` again afterwards
- `apps/api/dist/` — the Worker bundle check's `--outdir`
- `apps/api/.wrangler/`, `apps/pages/.wrangler/` — `wrangler dev` local state
- `apps/api/.tuning/` — written by `scripts/prepare-tuning.mjs` before every dev session and
  deploy; may hold private values, so removing it is never a loss
- `apps/e2e/playwright-report/`, `apps/e2e/test-results/` — end-to-end test output
- `coverage/`, `*.tsbuildinfo`

## Never-remove paths

- `private/`, in any form — an independent repository; `git clean -X` would take it
- `apps/api/.dev.vars`, `apps/pages/.dev.vars`, `apps/web/.env.local`, and any other `.env`/`.env.*`
  but the tracked `.env.example` — local keys, including this machine's `CONNECTIONS_KEY`; a new
  key makes the sign-ins sealed under the old one unreadable
- `supabase/.temp/` — the `supabase link` state for the hosted project; recreating it needs the
  maintainer's access token and database password
- `supabase/.branches/`
- `node_modules/` — every check runs from it
- `.claude/settings.local.json`
- never `git clean -x` or `-X`

## Dev stack

- **Show:** `pnpm exec supabase status` (the local stack, `project_id = "nearcited"`; containers
  `supabase_*_nearcited` in `docker ps`); `docker ps --filter name=postgrest` for a store
  integration-test PostgREST; listeners on 8787 (Worker), 5573 (Vite) and 8788 (Pages Worker)
  (`ss -ltn` on Linux).
- **Stop:** `pnpm exec supabase stop` — keeps the local data; the stack stays up unless the user
  asks. `pnpm dev` and `wrangler dev` from the terminal that started them. A Postgres or PostgREST
  container the session started for the store integration test: `docker rm -f <name>`.
- **Never run:** `supabase stop --no-backup`, `supabase db reset`, or `docker volume rm`/`prune` on
  the `supabase_*_nearcited` volumes — they delete the local database; `supabase link` or
  `supabase db push --remote` — they act on the hosted project (README "Deploy"); a bare
  `supabase db push` — it acts on a local database, which on this machine can be another
  project's; `pnpm cf:deploy`,
  `wrangler deploy`, `wrangler secret put` or the Deploy workflow — production, which a merge to
  `main` also deploys, migrations first;
  `pnpm local:env --force` — it rewrites the env files with a new `CONNECTIONS_KEY`.

## Hook: after sync

1. When the sync changed `pnpm-lock.yaml`, run `pnpm install --frozen-lockfile` before any check:
   `node_modules` keeps the old packages until then, and a stale Supabase CLI fails
   `scripts/local-env.test.mjs`, which holds the CLI to the version the root `package.json` pins.
2. When the sync brought new files under `supabase/migrations/` and the local stack is running, say
   so and offer `pnpm exec supabase migration up` (applies only the pending migrations, keeping the
   data). Never `supabase db reset`.
3. When `apps/api/.dev.vars`, `apps/pages/.dev.vars` or `apps/web/.env.local` is missing and the
   stack is running, offer `pnpm local:env` (never `--force`).
