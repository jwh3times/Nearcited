### Changed

- `docs/agents/local-runs.md` records a trap in running the browser tests locally. A stopped
  Supabase stack restarts from its backup without the migrations added since it last ran, and the
  tests then fail on a missing column. List the migrations before the tests, and apply what is
  pending with `supabase migration up`, which keeps the data.
