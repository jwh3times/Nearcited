### Changed

- `docs/agents/local-runs.md` records that most of the web app's dates are written in the browser's
  own locale and time zone, so a browser test that asserts one passes or fails by the machine it
  runs on. Such a
  spec pins both with `test.use({ locale: "en-US", timezoneId: "UTC" })`, as
  `apps/e2e/tests/audit.spec.ts` does.
