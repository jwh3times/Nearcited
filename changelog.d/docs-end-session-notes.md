### Changed

- `docs/agents/local-runs.md` says how to screenshot the operator's pages locally. The local stack
  keeps every account the browser tests made, so a screenshot spec trims the operator's lists with
  `page.route`, says in the PR that it did, and takes a tall page in chunks.
- The Doc map in `docs/agents/docs.md` sends a change to what the operator reading through an
  account sees or is offered to `docs/architecture.md`, and a host port reserved in
  `.github/workflows/ci.yml` to `local-runs.md` "Ports".
