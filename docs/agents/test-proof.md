# Test proof

How `test-prover` runs one test on its own here, and how it tells a run that tested nothing from a
pass. See [local runs](local-runs.md#running-tests-on-windows) for the Git Bash shim trap.

## Test commands

- From `apps/api/`, `apps/web/`, `apps/pages/`, `packages/shared/` or `packages/db/`, run
  `node node_modules/vitest/vitest.mjs run <file>` for a file under `test/`. For one test use
  `node node_modules/vitest/vitest.mjs run <file> -t "<name>"`.
- The API's `test/supabase-store.integration.test.ts` skips without Postgres, PostgREST and
  `POSTGREST_URL`. Follow [the integration setup](local-runs.md#the-store-integration-test).
  Database tests use in-process Postgres. The database's `test/private-tuning.test.ts` needs
  the companion linked at `private`. A skip proves nothing.
- From the root use `node --test <file>` for `scripts/*.test.mjs` or
  `node --test --test-name-pattern="<name>" <file>` for one test.
- In a scratch worktree with **no linked dependency folders**, run
  `pnpm install --frozen-lockfile` at its root. This gives the API, web, Pages and database
  their own links to the worktree's `packages/shared`. Linking the checkout's package
  `node_modules` instead would hide mutations to shared code. Never install through those links.
- Browser tests need a local Supabase stack and Chromium. In the worktree run `pnpm local:env`
  for the local env files. Unset `CI` and all `E2E_*` variables and start with the project's
  [ports](local-runs.md#ports) free so Playwright cannot reuse another checkout's servers.
  From `apps/e2e/` run `pnpm exec playwright test <file> --project=desktop -g "<name>"`
  (use `--project=phone` for `@phone`). Playwright builds the web app and starts the worktree's
  Worker on 8787 and Vite on 5573. The smoke test needs a deployment and its `E2E_*` and
  `TEST_ACCOUNT_*` values and runs separately.

In every Vitest command, `<name>` is the test's own name, the string its `test` or `it` call is
given, without the `describe` names around it: under Vitest 5.1.2,
`-t "<describe> <test name>"` matched no tests and `-t "<test name>"` matched the one test.

## Guide

none
