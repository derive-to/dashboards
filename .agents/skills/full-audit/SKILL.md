---
name: full-audit
description: >
  Run the full Derive Dashboards audit: engineering, developer experience, UX, performance and
  build against spec, with independent model reviewers and a fixed bar. Takes a scope (diff
  vs origin/main, a PR, a branch, or the codebase), grades only by default, and with --fix fixes
  everything found and regrades, up to three rounds. Writes docs/audits/<date>-<scope>.md and
  updates the Derive audits hub. Use for "full audit", "audit PR 13", "grade everything",
  "is this ready to merge", or before a release.
metadata:
  argument-hint: "[diff [base] | pr <n> | branch <name> | codebase] [--fix] [--spec <ref>]"
---

# Full audit

Each reviewer grades the same five areas against [the bar](references/bar.md). The
orchestrator prepares the target, checks findings, writes the report, and owns edits.

| Area | Checklist |
| --- | --- |
| eng | `.agents/skills/eng-audit` |
| dx | `.agents/skills/dx-audit` |
| spec | `.agents/skills/spec-audit` |
| ux | `.agents/skills/ux-audit` |
| perf | `.agents/skills/perf-audit` |

## Arguments

- Scope (default `diff`): `diff [base]` (HEAD against `origin/main` or the base), `pr <n>`,
  `branch <name>`, or `codebase` (everything at `origin/main`, or HEAD if given a branch).
- `--fix`: fix everything found, then regrade. Without it, grade only.
- `--spec <ref>`: the spec for the spec reviews: a Derive artifact id, `pr`, or a docs path.
  Default: the PR body and the Derive artifacts it links, else the docs the scope changed.
- `--only <eng,dx,...>`: run a subset. Default: all five.

## 1. Set up the target

1. **Resolve the commit.** For `pr <n>`, make exactly one GitHub call and keep it:
   `gh pr view <n> --json number,title,body,headRefName,headRefOid,baseRefName,files,url > .audit/pr.json`,
   then write the body to `.audit/pr.md`. Reviewers never call `gh`. For `branch`, `git fetch
   origin <name>` and take its SHA.
2. **Check it out apart.** Never switch branches in a shared checkout. Grade-only:
   `git worktree add --detach ../derive-dashboards-audit-<scope> <sha>`. Fix mode: the PR's branch
   (or a new branch off it) in its own worktree. Then `pnpm install --frozen-lockfile` and
   `pnpm build` there. Everything below runs in that worktree.
3. **Make `.audit/`.** It is git-ignored. Copy [brief.md](references/brief.md) to
   `.audit/BRIEF.md` and fill in the target block (scope, full SHA, checkout path, diff stat,
   spec sources, mode, and `git rev-parse HEAD:.agents/skills/full-audit/references/bar.md`).
4. **Read the last round** for this scope in `docs/audits/` and on the Derive hub, so the merge
   step can show the trend. Do not give it to the reviewers: they grade blind.

## 2. Run independent reviewers

Use the [audit reviewer guide](../../audit-reviewers.md). Give each reviewer the same brief and all selected areas.
With `--only`, each reviewer covers that subset.

> Work in the pinned checkout. Read the brief. Grade every selected area with its checklist
> and the pinned bar. Write an area section and structured score for each selected area in
> your assigned report. Grade only.

Use separate reports such as `.audit/review-neon.md` and `.audit/review-opus.md`.

## 3. Check, then merge

1. **Verify before you trust.** For each report, rerun the repro of its blockers and its top
   three findings. A finding that does not reproduce is dropped and named as dropped.
2. **Check the bar was kept.** Each report names its comparables from bar.md and uses its
   weights. A report that brings in another comparable to move the score, or credits a planned
   change, is corrected and the correction noted.
3. **Merge** into `docs/audits/<YYYY-MM-DD>-<scope>.md` (scope like `pr-13`, `charts`,
   `codebase`), in the shape of the existing reports there:
   - one line: what was graded, the full SHA, the bar.md blob SHA, the mode;
   - a score table (review, score, band, blockers, report) and the trend from the last round;
   - blockers across all reviews, deduplicated, each with file:line, repro and fix;
   - findings grouped by theme (not by reviewer), each tagged with who found it;
   - what holds and is credited;
   - in fix mode, the rounds: what changed, the law or test added first, the regrade.
   Reviewer reports stay in `.audit/`; copy the evidence a reader needs into the report.
4. **Update the Derive hub** (below).

## 4. Fix mode (`--fix`)

1. Fix every blocker, then every finding, in this order: wrong numbers and leaked rows, spec
   failures, eng blockers, UX, DX, perf. Work in the fix worktree on its branch.
2. **One fixer at a time**, on one branch; no parallel fix agents.
3. **Law or test first.** For each fix, first add the law, hand-worked case, probe or benchmark
   guard that fails on the current code; see it fail; then fix it; see it pass. AGENTS.md's
   order of tools applies (types, proofs, laws, examples).
4. Run the scoped tests and the gates eng-audit lists, then commit in a few large commits with
   clear messages. Push only when the caller asked for it, to the PR's own branch.
5. **Regrade with fresh reviewers** (new subagents and new t3 threads, never the same agents),
   on the new SHA, with a new target block. Each round is a section in the audit report.
6. Stop at 90 or more on every review with no blocker, or after three rounds. Report what is
   left and why.

## The Derive hub

Every audit updates **Derive Dashboards audits** (`0hk33gg4`,
https://derive.to/artifacts/derive-dashboards-audits-0hk33gg4). Read it with the Derive `read`
tool, `format: "html"`, note its version, then `publish` `edits` with `base_version` set to it:

- a row in the audit log: date, scope, commit, the five scores, mode, the report path;
- the latest scores and the `scores` fact;
- the trend extended by this round;
- the open gaps: add new blockers and findings over 4 points, remove what was fixed;
- the commit graded.

No em dashes, at most five tabs, no new tabs. If the publish is refused for a stale base, read
again and reapply the edits.

## Handoff

Lead with the five scores and pass or fail, then blockers, then the report path and the Derive
hub link. In fix mode, add the rounds, the commits and the lines added and deleted.
