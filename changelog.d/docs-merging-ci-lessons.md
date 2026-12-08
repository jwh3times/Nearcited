### Changed

- `docs/agents/merging.md` records three more lessons from merging. Dependabot answered neither
  `@dependabot rebase` on #451, as on #412, and the maintainer's merge of `main` into its branch
  landed it again. A regular expression that can match one text in many ways fails the `CodeQL`
  check (`js/polynomial-redos`, as on #463), and the fix is a pattern whose class leaves out its
  own delimiters, tested on a long run of them. The slow apt mirror that timed out Deploy's smoke
  test came back for v1.7.91, and CI's "End-to-end in a browser" spends its slow runs in the same
  browser install, which #464 tracks making both stop waiting on.
