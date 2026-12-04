---
name: full-audit
description: >
  Run the full Derive Dashboards audit: all seven areas (engineering, developer experience,
  build against spec, UX, performance, security, generality), every field of each, with
  independent model reviewers and a fixed bar. Takes a scope (diff
  vs origin/main, a PR, a branch, or the codebase), grades only by default, and with --fix fixes
  everything found and regrades, up to three rounds. Writes docs/audits/<date>-<scope>.md and
  updates the Derive audits hub. Use for "full audit", "audit PR 13", "grade everything",
  "is this ready to merge", or before a release.
metadata:
  argument-hint: "[diff [base] | pr <n> | branch <name> | codebase] [--fix] [--spec <ref>]"
---

# Full audit

**"Full audit" means all seven areas below, and every field of each area in
[the bar](references/bar.md).** Each reviewer grades all seven, every field, against the bar.
Nothing narrows that but an explicit `--only` from the person who asked. A limit on how many
reviewers or rounds (a usage budget) limits reviewers and rounds, never areas or fields.

| Area | Checklist | Fields in bar.md |
| --- | --- | ---: |
| eng | `.agents/skills/eng-audit` | 5 + bonus |
| dx | `.agents/skills/dx-audit` | 8 |
| spec | `.agents/skills/spec-audit` | 6 |
| ux | `.agents/skills/ux-audit` | 7 |
| perf | `.agents/skills/perf-audit` | 6 |
| security | `.agents/skills/security-audit` | 8 |
| generality | `.agents/skills/eng-audit/references/generality.md` | 8 |

The orchestrator prepares the target, checks that every report is complete, checks findings,
writes the report, and owns edits.

### What never happens

- A flat score. Every area score comes with its field table: field, weight, score, evidence.
- An area left out because it "did not change": grade it, and say what was checked.
- A round that re-checks only earlier findings, reported as a grade. A confirming round
  re-scores every field of every area on the new commit (it may reuse evidence the diff does not
  touch, and says so).
- A score from an incomplete report. A report missing an area or a field goes back to the same
  reviewer to finish it (step 3.0).

## Arguments

- Scope (default `diff`): `diff [base]` (HEAD against `origin/main` or the base), `pr <n>`,
  `branch <name>`, or `codebase` (everything at `origin/main`, or HEAD if given a branch).
- `--fix`: fix everything found, then regrade. Without it, grade only.
- `--spec <ref>`: the spec for the spec reviews: a Derive artifact id, `pr`, or a docs path.
  Default: the PR body and the Derive artifacts it links, else the docs the scope changed.
- `--only <eng,dx,...>`: run a subset, only when the person asked for one. Default: all seven.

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

Use separate reports such as `.audit/review-neon.md` and `.audit/review-opus.md`. Each covers
all seven areas (or the `--only` set), every field, in the shape the brief gives.

## 3. Check, then merge

0. **Check every report is complete before reading a score.** For each report, count the areas
   and, in each, the field rows against the bar's tables (eng 5 plus bonus, dx 8, spec 6, ux 7,
   perf 6, security 8, generality 8: 48 rows). Each row has a score and an evidence line. Any
   missing: send the report back to the same reviewer naming what is missing, and wait. Never
   fill a field yourself, and never publish an area without all its fields.
1. **Verify before you trust.** For each report, rerun the repro of its blockers and its top
   three findings. A finding that does not reproduce is dropped and named as dropped.
2. **Check the bar was kept.** Each report names its comparables from bar.md and uses its
   weights. A report that brings in another comparable to move the score, or credits a planned
   change, is corrected and the correction noted.
3. **Merge** into `docs/audits/<YYYY-MM-DD>-<scope>.md` (scope like `pr-13`, `charts`,
   `codebase`), in the shape of the existing reports there:
   - one line: what was graded, the full SHA, the bar.md blob SHA, the mode;
   - a score table, reviewers by areas (each cell the area's score), the overall per reviewer,
     and the trend from the last round;
   - per area, the field table across reviewers (field, weight, each reviewer's score), so no
     score is flat;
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
   on the new SHA, with a new target block: all seven areas, every field, as in a first round.
   Each round is a section in the audit report.
6. Stop at 90 or more on every review with no blocker, or after three rounds. Report what is
   left and why.

## The Derive hub

Every audit updates **Derive Dashboards audits** (`0hk33gg4`,
https://derive.to/artifacts/derive-dashboards-audits-0hk33gg4). Read it with the Derive `read`
tool, `format: "html"`, note its version, then `publish` `edits` with `base_version` set to it:

- a row in the audit log: date, scope, commit, the seven area scores, mode, the report path;
- the latest scores and the `scores` fact;
- the trend extended by this round;
- the open gaps: add new blockers and findings over 4 points, remove what was fixed;
- the commit graded.

No em dashes, at most five tabs, no new tabs. If the publish is refused for a stale base, read
again and reapply the edits.

## Handoff

Lead with the reviewers-by-areas table (seven areas) and pass or fail, then the field tables of
any area under 90, then blockers, then the report path and the Derive hub link. In fix mode, add the rounds, the commits and the lines added and deleted.
