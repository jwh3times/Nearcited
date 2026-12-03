### Changed

- `docs/agents/merging.md` records another red that isn't the code. A slow package mirror can stop
  the deploy's smoke test at its 10-minute limit while it installs the browser, after the deploy
  itself has succeeded. Re-running the failed job clears it, and the maintainer runs that, not an
  agent.
