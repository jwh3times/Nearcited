### Security

- `wrangler` 4.169.1 → 4.171.0, in `apps/api` and `apps/pages`. It brings `miniflare`
  5.20261201.0-beta, which takes `ws` from 8.21.0 to 8.23.1, past GHSA-37g9-w4hg-h9qr (memory
  exhaustion through unbounded pong responses). `ws` ran only in the local dev server, CI and the
  bundle check, never in a deployed Worker. The earlier `miniflare` pinned `ws` exactly, so
  Dependabot's security update could not move it.
- `@cloudflare/workers-types` 5.20261129.1 → 5.20261203.1, the range `wrangler` 4.171.0 asks for.
