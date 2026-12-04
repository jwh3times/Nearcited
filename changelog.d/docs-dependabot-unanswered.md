### Changed

- `docs/agents/merging.md` records what to do when Dependabot answers no command on a pull request
  that is behind `main`:
  - **Whether a command started anything:** a Dependabot job is listed in
    `gh run list --event dynamic` as "npm_and_yarn in /. - Update #<n>". No such run after the
    command means Dependabot has not picked it up.
  - **The fallback:** when Dependabot ignores every command, as it did with two rebases and a
    recreate on #412, `gh pr update-branch` is a fallback only the maintainer chooses for that pull
    request. The agent asks first, and merges as soon as the required checks pass on the new head.
    Catching up with `@dependabot rebase` stays the default.
  - **A misleading message:** `gh pr update-branch` can print "PR branch already up-to-date" after
    it has pushed a merge commit, so the pull request's head is read afterwards, not the message.
