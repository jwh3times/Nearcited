### Changed

- `docs/agents/local-runs.md` records three more traps of running the app on the maintainer's
  machine:
  - **Screenshots:** a signed-in page or a phone width is screenshotted with a throwaway Playwright
    spec against the local stack, in light and dark. Edge with canned responses stays for a page
    whose responses are easier to write by hand, and can't lay out a phone width.
  - **A missing key:** an `apps/api/.dev.vars` written before the example had a `CONNECTIONS_KEY`
    line has no key. Every browser test that connects something then fails in its setup with 503
    `connections_unavailable`. `pnpm local:env` leaves an existing file alone, so the file is given
    a key by hand, and only when it has none.
  - **The clipboard on Windows:** text of more than one line read back from the clipboard gains
    four spaces at the end of each line. Four copy tests fail locally that way, and pass in CI.
- `docs/agents/test-proof.md` says that Vitest's `-t` takes the test's own name, without the
  `describe` names around it, which matched no tests.
