### Changed

- `docs/agents/merging.md` no longer tells every Dependabot pull request to catch up with
  `@dependabot rebase`. That still holds for one carrying only Dependabot's commits. One carrying
  someone else's commit, a fix pushed to its branch or a merge of `main`, catches up with
  `gh pr update-branch <n>`: Dependabot no longer rebases it, and `@dependabot recreate` would
  overwrite the fix. If such a pull request conflicts or goes red, the maintainer posts
  `@dependabot recreate` and the fix is pushed again, as the `land` and `dependabot` skills already
  say (#348).
