# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues in `jwh3times/Nearcited`. Use the `gh` CLI for all operations.
Sequencing lives on the [project board](#project-board).

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..."`. Use a heredoc for multi-line bodies.
- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate `--label` and `--state` filters.
- **Make an issue a sub-issue of a parent**: `gh issue create --parent <parent> ...`, or `gh issue edit <parent> --add-sub-issue <child>` afterwards (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>` (database id, as in **Blocking** below). Without sub-issues, put `Part of #<parent>` at the top of the child body.
- **Blocking**: GitHub's **native issue dependencies**, the canonical, UI-visible representation. Add an edge with `gh issue create --blocked-by <n>,<n> ...` or `gh issue edit <child> --add-blocked-by <blocker>` (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`, where `<blocker-db-id>` is the blocker's numeric **database id** (`gh api repos/<owner>/<repo>/issues/<n> --jq .id`, _not_ the `#number` or `node_id`). Where dependencies aren't available, fall back to a `Blocked by: #<n>, #<n>` line at the top of the child body. A ticket is unblocked when every blocker is closed.
- **Count open blockers**: `gh api repos/<owner>/<repo>/issues/<n> --jq .issue_dependencies_summary.blocked_by` (open blockers only; 0 means startable). `gh issue view <n> --json blockedBy` also lists closed blockers, so filter it: `--jq '[.blockedBy.nodes[] | select(.state == "OPEN")] | length'`.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **Close**: post the explanation with `gh issue comment <number> --body "..."`, then `gh issue close <number>`. On an already-closed issue, `gh issue close --comment` drops the comment and still exits 0.

Infer the repo from `git remote -v`; `gh` does this automatically when run inside a clone.

File issues only into the user's own repo. Never file into `mattpocock/skills` (the repo these skills come from) unless the user owns it. In a fork, `gh` can default to the upstream parent, so before the first `gh issue create` of a session, check the target with `gh repo view --json nameWithOwner` and confirm it with the user if it is not their repo.

## Which tracker

Route by **whether the text is safe in public history**.

|                      | Repository                       | Holds                                                                                          |
| -------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Public** (default) | `jwh3times/Nearcited`            | Anything a public pull request closes: engineering work, bugs, architecture questions          |
| **Private**          | the private companion repository | Work whose description needs prompts, weights, pricing, vendor terms or a real business's name |

`gh` infers the public repository from the clone. For the private tracker, run `gh` from inside
the `private/` checkout so it infers that one the same way. This tree never names the private
repository.

Required human follow-ups go to the private tracker too (`human-follow-up.md`).

**Never reference a private issue from a public issue, pull request or commit.** The reference
leaks that it exists. A private issue may cite public work freely.

Work from a ready private issue needs no public issue: see `Private work` in
`.agents/skills/open-pr/settings/dev-flow.md`.

## Project board

[Nearcited](https://github.com/users/jwh3times/projects/10) (project 10, owner `jwh3times`) holds every
open issue from both trackers. The issue is the record; the board is a view of all of them with four fields that
carry the sequencing, and its items are kept in `Priority` order. The board is private. [Build order](https://github.com/jwh3times/Nearcited/issues/15)
shows the same order to public readers, so move an issue in its task list when its `Stage` changes.

| Field    | Options                                                                                                                                                              | Meaning                                                                    |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `Status` | Todo, In Progress, Done                                                                                                                                              | Closing an issue sets Done. Set In Progress by hand when work starts.      |
| `Stage`  | 1 - Make it real, 2 - Find out whether anyone wants it, 3 - Safe for someone else to use, 4 - Does the work for the owner, 5 - Sellable, 6 - Rounding out, Decisions and upkeep | The order to build in. Lower stages first.                                 |
| `Gate`   | None, Owner decision, Owner action, External                                                                                                                         | What must happen outside the code before the item can finish.              |
| `Priority` | P0 - Now, P1 - Next, P2 - Soon, P3 - Later                                                                                                                         | How much it matters now, set whether or not it is blocked. The tracking issue #15 has none. |

- **P0 - Now**: on the critical path of what is being built, or an owner step that holds it up.
- **P1 - Next**: the next slices of that work, and owner steps that protect revenue or prove the
  product.
- **P2 - Soon**: worth doing once P0 and P1 clear, including tracks waiting on a long outside wait.
- **P3 - Later**: deferred, speculative, or waiting on volume or adoption.

- **Owner decision**: the owner has to choose something first (a vendor, a price, where code lives).
- **Owner action**: the owner has to do something an agent cannot (create an account, set a secret,
  change a repository setting).
- **External**: waiting on a third party.

What blocks what is recorded as native issue dependencies, described under
[Wayfinding operations](#wayfinding-operations), and never in a board field. The `blocked` label
mirrors them in issue lists (`docs/agents/triage-labels.md`).

**The frontier**, what to build next: open items with no open blocker and a `Gate` of None, highest
`Priority` first, then the lowest stage.

When an issue is added, closed or unblocked, move the items so the board still reads in `Priority`
order: `gh api graphql` with the `updateProjectV2ItemPosition` mutation (`projectId`, `itemId`, and
`afterId`, the item it goes after, left out for the top).

Commands. Read field and option IDs each time; they are not stable enough to write down.

- **List items**: `gh project item-list 10 --owner jwh3times --format json`
- **Fields and option IDs**: `gh project field-list 10 --owner jwh3times --format json`
- **Add an issue**: `gh project item-add 10 --owner jwh3times --url <issue-url> --format json -q .id`
- **Set a field**: `gh project item-edit --project-id <project-id> --id <item-id> --field-id <field-id> --single-select-option-id <option-id>`.
  The project ID is `gh project view 10 --owner jwh3times --format json -q .id`.

Every new issue, public or private, goes on the board with all four fields set, in the same
session that opens it. A private issue on the board stays visible only to people who can read
the private repository.

## Board and dependency mechanics

- **The board adds a new public issue by itself and can race `gh project item-add`,** which then
  fails with `Content already exists in this project`. Look the item up and set its fields:
  `gh project item-list 10 --owner jwh3times --limit 500 --format json --jq '.items[] | select(.content.url == "<url>") | .id'`.
  Make a publishing script resumable, so a re-run skips issues it already created.
- **Right after adding or removing a blocker, `issue_dependencies_summary` can still show the old
  count.** Check the `dependencies/blocked_by` list, or read the summary again a moment later, before
  concluding the edit failed; don't redo it.

## Pull requests as a triage surface

**PRs as a request surface: no.** Outside pull requests are not merged (see `CONTRIBUTING.md`), and Dependabot is the only routine pull request author, so `/triage` works on issues only.

When set to `yes`, PRs run through the same labels and states as issues, using the `gh pr` equivalents:

- **Read a PR**: `gh pr view <number>`, then `gh pr view <number> --comments` (off a TTY, `--comments` prints only the comments, not the body), and `gh pr diff <number>` for the diff.
- **List external PRs for triage**: `gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`.
- **Comment / label / close**: `gh pr comment`, `gh pr edit --add-label`/`--remove-label`, `gh pr close`.

GitHub shares one number space across issues and PRs, so a bare `#42` may be either: resolve with `gh pr view 42` and fall back to `gh issue view 42`.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body. `gh issue create --label wayfinder:map`.
- **Child ticket**: an issue linked to the map as a GitHub sub-issue (see **Make an issue a sub-issue of a parent**). Where sub-issues aren't enabled, add the child to a task list in the map body and put `Part of #<map>` at the top of the child body. Labels: `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the driving dev.
- **Blocking**: see **Blocking** under Conventions.
- **Frontier query**: list the map's open children (`gh issue list --state open`, scoped to the map's sub-issues / task list), drop any with an open blocker (see **Count open blockers**, or an open issue in the `Blocked by` line) or an assignee; first in map order wins.
- **Claim**: `gh issue edit <n> --add-assignee '@me'`, the session's first write.
- **Resolve**: `gh issue comment <n> --body "<answer>"`, then `gh issue close <n>`, then append a context pointer (gist + link) to the map's Decisions-so-far.

## Public repository

jwh3times/Nearcited

## Board

jwh3times 10

## Board fields

- `Status`: `Todo` / `In Progress` / `Done`. Closing an issue sets `Done`; set `In Progress` by hand
  for work started and left open. There is no blocked option: what blocks what is a native issue
  dependency (`blocked_by`), never a board field.
- `Stage`: `1 - Make it real` / `2 - Find out whether anyone wants it` /
  `3 - Safe for someone else to use` / `4 - Does the work for the owner` / `5 - Sellable` /
  `6 - Rounding out` / `Decisions and upkeep` — the order to build in. When an issue's `Stage`
  changes, move it in the task list of the public Build order issue (#15) too.
- `Gate`: `None` / `Owner decision` / `Owner action` / `External` — what must happen outside the
  code before the item can finish.
- `Priority`: `P0 - Now` / `P1 - Next` / `P2 - Soon` / `P3 - Later` — how much it matters now,
  whether or not it is blocked. The board's items are kept in this order.
- `Due` (date): set only when the action has a real deadline (an expiry, a renewal, an offer's
  end, a date someone else set), never an aspirational one; empty otherwise.

Every new issue, public or private, gets all four in the session that opens it.

## New work

issue — in the shape the existing ones use (Why, Scope, Done when, Depends on), labelled `bug` or
`enhancement` (`documentation` for doc drift) plus one triage label, and added to the board with
`Status`, `Stage`, `Gate` and `Priority` set, in `Priority` order. A blocker is a native dependency,
and the issue also carries `blocked` while it has an open one.

## Security findings

The default. The review's detail and exploit-level analysis are kept in the companion, indexed in
`private/README.md` (`AGENTS.md`, "What lives there").

## Priority order

- `Priority`: `P0 - Now` / `P1 - Next` / `P2 - Soon` / `P3 - Later`.
- `board order`: the board's manual order, top first, which follows `Priority`.
