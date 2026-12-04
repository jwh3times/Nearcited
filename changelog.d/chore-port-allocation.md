### Changed

- The local stack runs on ports of its own, so it can run beside other projects on one machine:
  Vite on 5573 (preview 4573), the Supabase stack on 54330–54339 (API 54331, database 54332,
  Studio 54333, mail catcher 54334), and the Worker's and Pages Worker's devtools inspectors on
  41400 and 41401. The Worker stays on 8787 and the Pages Worker on 8788. Vite now stops with an
  error when its port is taken instead of moving to the next one. The store integration test's
  Postgres and PostgREST, run by hand, go on 5833 and 41402. `docs/agents/local-runs.md` "Ports"
  lists every port, and the env file examples, the browser tests and the README use the new ones.
  An existing local Supabase stack takes the new ports on its next `supabase stop` and
  `supabase start`, which keep its data, and env files written before need their URLs moved to
  54331 and 5573 (`pnpm local:env` writes them for a new checkout).
