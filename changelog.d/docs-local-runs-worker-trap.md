### Changed

- `docs/agents/local-runs.md` records how to stop the local Worker and rebuild what it serves:
  - **Stopping:** `pnpm dev` and `pnpm --filter @nearcited/api dev` run `wrangler dev`, which
    starts a new runtime on 8787 when the one there stops. Stop this checkout's `wrangler`
    processes first, found by a command line naming the checkout, then the PID still on the port,
    and confirm the port is free.
  - **Rebuilding:** building the web app while the Worker served it crashed the runtime, and the
    restarted one stopped answering. Stop the Worker, build, then start it again.
  - README's browser-test paragraph and the guard's reason for refusing to stop `workerd` by image
    name say the same.
