# Merging

From an open pull request to a finished merge and deploy. A merge to `main` deploys production,
migrations first; what an agent may never run is in [workspace](workspace.md#dev-stack).

## Merging

- **The maintainer says when to merge**, and `gh pr merge <n> --merge` is allowed when asked. The
  merge's Version tag and Deploy run follow on their own; watching them and reading the Deploy log
  is the agent's part. Running a hosted push or the Deploy workflow directly is not: hand those to
  the maintainer.
- **Open PRs merge in any order.** No branch names a version: each carries a `changelog.d/`
  fragment, and the Version workflow stamps the merge's section and tags it
  (`docs/agents/releases.md`), so catching up never touches the changelog.
- **`main` requires up-to-date branches**, so every other open PR then shows `BEHIND`:
  `gh pr update-branch <n>`, wait for its checks to pass again (about five minutes), then merge.
  Merge it once the previous merge's stamp commit, `chore(release): v<x.y.z> [skip ci]`, is on
  `main` (`git log -1 origin/main`): an update made before it lands leaves the PR behind again.
- **A Dependabot PR with only Dependabot's commits catches up with `@dependabot rebase`**, never
  `gh pr update-branch` or a merge of `main`: a merge commit pushed to its branch stops Dependabot
  from rebasing it later. Comment `gh pr comment <n> --body "@dependabot rebase"`, wait for the head
  sha to change and CI to rerun, then merge. It writes no fragment, and its merge gets a section from
  its PR title. The one exception, when Dependabot answers no command, is the maintainer's to choose
  (below).
- **A Dependabot PR carrying someone else's commit catches up with `gh pr update-branch <n>`**,
  never `@dependabot rebase`. Tell the cases apart by the PR's commits
  (`gh pr view <n> --json commits`): one not authored by `dependabot[bot]`, such as a fix pushed to
  the branch (#239, `docs/agents/dependabot.md`) or a merge of `main`, means Dependabot no longer
  rebases the PR, and `@dependabot recreate` rebuilds the branch from Dependabot's own commit,
  overwriting those commits. Updating cannot clear a conflict, which GitHub refuses. If such a PR
  conflicts or has gone red, the maintainer posts `@dependabot recreate`, and the fix is pushed
  again onto the recreated branch (the `dependabot` skill's "Push a known fix").
- **`@dependabot rebase` can go unanswered.** Dependabot reacts to a command it takes within about a
  minute; with no reaction after a few minutes, post it once more. Whether a command started
  anything shows in `gh run list --event dynamic`, where a Dependabot job is listed as
  "npm_and_yarn in /. - Update #<n>": no such run after the command means Dependabot has not picked
  it up. It may instead close the PR ("Looks like these dependencies are updatable in another way")
  and open a replacement that is already current with `main` and may carry more bumps: merge the
  replacement, after reading its diff again for new packages.
- **Dependabot can ignore every command.** On 2026-12-04 it answered none of three on #412
  (`@dependabot rebase` at 17:24 and 17:29 UTC, `@dependabot recreate` at 18:04): no reaction, no
  replacement PR, and no Dependabot run in `gh run list --event dynamic` after the scheduled one
  that opened the PR, while githubstatus.com reported all systems operational. The PR sat `BEHIND`
  with green checks for about 50 minutes. Then `gh pr update-branch <n>` is a fallback the
  maintainer may choose for that PR; an agent asks first and never takes it by default. Its merge
  commit costs something only while the PR stays open (CI goes red after the update), since
  Dependabot will not rebase it again, so merge as soon as the required checks pass on the new head.
  On #412, with the maintainer's word, that landed it with no problem. It recurs: on 2026-12-08
  Dependabot answered neither `@dependabot rebase` on #451 (at about 16:58 and 17:03 UTC), and the
  maintainer's merge of `main` into its branch landed it the same way. On 2027-01-01 it answered
  neither on #567 (17:35 and 17:39 UTC), and `gh pr update-branch` landed that one too.
- **`gh pr update-branch` can report that it did nothing when it did.** On #412 it printed
  "✓ PR branch already up-to-date" although it had just pushed a merge commit (new head `d0c565a`,
  whose parents are the old head and `main`'s tip). Read the PR's head sha and commits afterwards
  (`gh pr view <n> --json headRefOid,commits`), not the message.

## Reading CI

- **A check can stick at pending after its run finished.** The required changelog check sat at
  `pending` for 15 minutes while `gh run view <id>` said the run had succeeded. Read
  `gh run view <id> --json status,conclusion,jobs` and the log before waiting longer; if the job
  finished, `gh run rerun <run-id>` gives a real result within a minute. To wait for a release, watch
  for the tag (`git tag --points-at <merge sha>`) and the Deploy run, not the Version run's listed
  status. A Version run that found `main` moved succeeds with the notice "main moved during this
  run" and tags nothing: its merge still deploys, and the run after it tags it.
- **A release's Deploy run is listed under the stamp commit's SHA, not the merge's.** It is a
  `workflow_run` run, which GitHub records against `main`'s tip when Version finished, though it
  checks out and deploys the merge. `gh run list --commit <merge sha>` shows no Deploy; find it
  with `gh run list --workflow deploy.yml --commit <stamp sha>`, the stamp being the
  `chore(release):` commit above the merge (`land.mjs release` lists it under `main.stamps`).
  `-L 1` alone finds a later merge's run once one has landed. A CodeQL run on the stamp commit is
  expected too: GitHub's default setup ignores `[skip ci]`.
- **Check who pushed the current commit.** A Dependabot push can show a neutral CodeQL check
  with no Analyze jobs. Both jobs ran on the maintainer's fix to the same branch on #550.
- **The same `packages/db` tests failing on every open PR can be the date, though `main` last ran
  green.** Those tests run on the real date unless the file fixes `Date`, which PGlite's `now()`
  follows (#568). Run the failing file on `main` today: if it fails there too, a re-run or rebase
  won't help, and the fix is its own PR. To find other files a later date will break, run the
  package's Vitest suite with `NODE_OPTIONS=--import=file:///<path>` naming a small module that moves
  the global `Date` to that day (#569).
- **A regular expression that can match one text in many ways fails `CodeQL`.** On #463 a new
  pattern in `packages/shared/src/analysis.ts` raised the high-severity `js/polynomial-redos` alert
  ("Polynomial regular expression used on uncontrolled data"), which failed the check and blocked
  the merge. In `\[([^\]\n]+)\]` the class also matches `[`, so a text of many `[` is read from
  each one to its end, in time the square of its length. The fix is in the pattern, not a
  dismissal: keep the delimiters out of the class (`[^\][\n]+`) so each pattern matches in one way,
  with a test that feeds it a long run of the delimiter (#463's are 200,000 characters). A new
  pattern run on answer or page text is written that way from the start.
- **A failure before any test ran is the runner's.** "End-to-end in a browser" failed at
  `supabase start` with `failed to bind host port 0.0.0.0:<port>/tcp: address already in use` on
  54324 (#280), then on 54334 and 54332 (#413), and passed on `gh run rerun <id> --failed`. The
  stack's ports sat inside the runner's ephemeral range, so an outgoing connection, an image pull
  or one closed in the minute before, could be handed one. Since #414 the job reserves 54330-54339
  (`net.ipv4.ip_local_reserved_ports`) before the stack starts, and when `supabase start` fails it
  lists every socket on the block, in any state. If it comes back, read that listing in
  `gh run view <id> --log-failed`, then re-run the failed jobs once.
- **A slow apt mirror can still delay a browser job if Chromium fails to launch.** CI's
  "End-to-end in a browser" and Deploy's "Smoke test the deployment" share "Set up Chromium".
  Each job caches Playwright's browser directory separately by Ubuntu release, architecture and
  installed Playwright version. A miss downloads the headless shell and its tools. Even on a hit,
  Playwright checks the installed revision and takes a screenshot of a blank page on the runner.
  Only a failed probe calls `playwright install-deps chromium` and retries the probe once.
  A cache miss alone needs no apt downloads.
  Check the whole setup step, including restore, against the one-minute warm-run target (#464).
  If the log shows the fallback warning, check package fetch times before blaming the tests.
  Before the launch check, a slow `azure.archive.ubuntu.com` took most of CI's 20-minute limit
  on #463 and exhausted the smoke job's 10 minutes on v1.7.91. When deployment succeeded and only
  smoke timed out installing packages, give the maintainer `gh run rerun <id> --failed` for that
  Deploy run. An agent never runs it.
- **No pull request check runs the smoke test.** `apps/e2e/smoke/deployment.spec.ts` runs only in
  Deploy, after the release, so a class, label or phrase a change removes from the web app can
  break it unseen: #419 removed the Overview's `.score-card` class, and the smoke test after the
  v1.7.66 deploy failed although the deploy had succeeded (#420). A change to a page the smoke
  spec reads changes the spec with it, finding elements by role and name as the browser tests do.
  To run it before merging, against the local stack: `pnpm build`, the Worker on 8787 (it serves
  the built app), a local test account from `pnpm test-account:create` with `SUPABASE_URL`,
  `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` set to the local stack's, then `pnpm smoke`
  with `E2E_APP_URL=http://127.0.0.1:8787`, `E2E_SUPABASE_URL` and `E2E_SUPABASE_PUBLISHABLE_KEY`
  from the local stack, and `TEST_ACCOUNT_EMAIL` and `TEST_ACCOUNT_PASSWORD` set.
- **Under load, different tests can hit Vitest's five-second limit on successive runs.** This
  happened in `packages/shared/test/drafts.test.ts`, in `apps/api/test/review-verification.test.ts`
  on “throttles across invitations by mailbox, network and location and challenges bursts” and
  “enforces ten minutes, five mistakes, three sends and the local midnight cutoff”, and in
  `apps/api/test/review-requests.test.ts` on “verifies a requested sample code once without
  collecting an address on deployed routes”. Run the affected file and package alone. If they pass,
  run `npm_config_workspace_concurrency=2 pnpm check` in Bash for the whole check, with `1` if a
  test still times out at `2` (#573), or `pnpm -r --workspace-concurrency=1 test` for tests alone.
  Record the timeout and rerun in the PR. A test that fails alone or in CI is a bug.

## Production steps

Before rolling a Worker back, compare values written since the release with the older Worker's
schemas. Check existing rows as well as the migrations. For example, a suspension can now lapse
a waiting request with reason `suspended`. Before v4.8.0, `ActionSchema` rejects that value and
the affected location's actions list fails. Choose a compatible revision or fix forward.

When a task needs a hosted change (a migration push, a Deploy run), run what is read-only yourself
(`pnpm exec supabase db push --dry-run --remote`, `pnpm exec supabase migration list --remote`),
then give the maintainer the exact commands to run, one short command per block so a wrapped paste
or a failed first step can't run the rest, then verify the result and record it on the issue. Always
pass `--remote` to a hosted command, and read the `Target:` line of any Supabase command before
believing its output: a bare command targets a local stack, which on a shared machine can be another
project's. A login stored on the machine means a hosted command can act with no credentials in the
environment, so a missing variable is no safeguard.

## Dependabot catch-up

`gh pr comment <n> --body "@dependabot rebase"` — never `gh pr update-branch`, whose merge commit
stops Dependabot from rebasing the PR later (see "Merging" above). This holds only while every
commit on the PR is Dependabot's: one carrying someone else's commit catches up with
`gh pr update-branch <n>` instead, and goes to `@dependabot recreate` from the maintainer once it
conflicts or has gone red. When Dependabot answers no command, `gh pr update-branch <n>` is the
maintainer's fallback for that PR: ask first, and merge as soon as the required checks pass on the
new head.

## Deploys

- `deploy.yml` — runs on `workflow_run` of Version, so its run lists `main`'s tip when Version
  finished, normally the stamp commit's sha, not the merge's; it still checks out and deploys the
  merge. It applies the merge's migrations, then deploys both Workers.
