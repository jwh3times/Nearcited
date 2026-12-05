### Changed

- `docs/agents/dependabot.md` records what to do with a security alert that has no pull request,
  on a package another one pins exactly, as `miniflare` pinned `ws` (#424):
  - **Spotting it:** Dependabot's security update for it fails, listed in
    `gh run list --event dynamic` as "npm_and_yarn in /. for <package>", and its log ends by naming
    the latest version that can be installed and the earliest fixed one.
  - **The fix:** a release of the parent that pins a patched version, bumped by hand, without
    waiting for the version run's cooldown, and with no override forcing the child past the pin.
- `docs/agents/local-runs.md` "Adding a dependency" says how to bump a package already in the
  lockfile on Windows: run the install, put back each `libc:` line from `main`'s lockfile, and
  confirm with `pnpm install --frozen-lockfile`.
- The Doc map in `docs/agents/docs.md` sends a fixed Dependabot alert, as well as a fixed pull
  request, to `docs/agents/dependabot.md`.
