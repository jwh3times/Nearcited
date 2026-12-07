### Changed

- The Routes drift probe in `docs/agents/docs.md` now finds every route: the `app.post(` routes in
  `apps/api/src/app.ts`, the `/r/:token` routes in `apps/api/src/found.ts`, and a route whose path
  is on the line after the call, one match for each of the README API table's 94 rows.
- The Doc map sends a change to which paths reach the Worker (the Vite proxy, `run_worker_first`,
  what `app.ts` mounts beside the API) and to the queue's message types to their paragraphs in
  `docs/architecture.md`, and a change to a location tab or to `apps/web/src/lib/` to README's
  "How it works" and its test lists.
