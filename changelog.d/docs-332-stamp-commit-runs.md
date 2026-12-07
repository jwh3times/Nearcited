### Changed

- README, `docs/agents/merging.md` and the Deploy and Version workflows' comments say what runs on
  and against a stamp commit as GitHub shows it: a release's Deploy run deploys the merge but is
  listed under the stamp commit's SHA, where `gh run list --workflow deploy.yml --commit <stamp
  sha>` finds it; a Deploy run by hand on `main` deploys its tip, usually a stamp commit whose code
  is its merge's; and CodeQL's default setup, which ignores `[skip ci]`, analyses each stamp commit,
  as well as pull requests (Dependabot's skipped) and a weekly run.
- README names the Deploy workflow's two repository variables, `VITE_SUPABASE_URL` and
  `VITE_SUPABASE_PUBLISHABLE_KEY`, and the Doc map in `docs/agents/docs.md` sends a repository
  variable or secret a workflow reads to README, with a drift probe for each name.
- ADR 0034 keeps its text and gains a dated correction note under "Nothing deploys a stamp
  commit", for the hand-run Deploy and the CodeQL run.
- `docs/agents/local-runs.md` says to run `pnpm install --frozen-lockfile` after a pull by hand
  that changed the lockfile: until then a stale Supabase CLI fails `scripts/local-env.test.mjs`.
