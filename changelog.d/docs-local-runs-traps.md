### Changed

- `docs/agents/local-runs.md` records three more of the development machine's traps: running the
  store integration test through Docker with a longer timeout, the shell's `E2E_SUPABASE_URL`
  sending a local `pnpm e2e` to the deployment, and `pnpm install` dropping the lockfile's `libc:`
  lines when a dependency is added. `AGENTS.md` names those as times to read it.
- The focus-ring rule in `docs/agents/ui.md` names its two exceptions, which change only the
  ring's colour or offset: the audit's dark footer and the count stepper.
