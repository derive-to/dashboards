---
name: full-audit
description: >
  Run the full Derive Dashboards audit: engineering, developer experience, UX, performance and
  build against spec, as independent reviewers on four models (Opus, Sonnet, Sol, Terra), one of
  each at a time, all held to one fixed bar of the best open-source projects. Takes a scope (diff
  vs origin/main, a PR, a branch, or the codebase), grades only by default, and with --fix fixes
  everything found and regrades, up to three rounds. Writes docs/audits/<date>-<scope>.md and
  updates the Derive audits hub. Use for "full audit", "audit PR 13", "grade everything",
  "is this ready to merge", or before a release.
metadata:
  argument-hint: "[diff [base] | pr <n> | branch <name> | codebase] [--fix] [--spec <ref>]"
---

# Full audit

Five reviews, each blind to the others, each held to [the bar](references/bar.md) so a score
means the same in every round. You orchestrate: set up the target, start the reviewers, check
their work, merge their reports, and own every write.

| Reviewer | Skill | Model | Report |
| --- | --- | --- | --- |
| eng | `.agents/skills/eng-audit` | Opus subagent | `.audit/eng.md` |
| dx | `.agents/skills/dx-audit` | Sonnet subagent | `.audit/dx.md` |
| spec | `.agents/skills/spec-audit` | Sol (`gpt-6.2-sol`) through t3 | `.audit/spec.md` |
| ux | `.agents/skills/ux-audit` | Terra (`gpt-6.1-terra`) through t3 | `.audit/ux.md` |
| perf | `.agents/skills/perf-audit` | Terra (`gpt-6.1-terra`) through t3 | `.audit/perf.md` |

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

## 2. Run the reviewers: one of each model at once

Never more than one Opus, one Sonnet or one Sol running at a time; Terra is cheap and may run
several. So the five reviews above run together in one turn: two subagents and three t3 threads.
With `--only`, run just those. Every reviewer's prompt is only:

> You are the independent `<name>` reviewer for Derive Dashboards. Work in `<checkout>`. Read
> `.audit/BRIEF.md` and follow it exactly. Then read and follow
> `.agents/skills/<skill>/SKILL.md`. Your name is `<name>`. Grade only. Write your report to
> `.audit/<name>.md`.

Subagents: `model: "opus"` for eng, `model: "sonnet"` for dx. t3 threads, from the checkout:

```bash
T=t3  # on PATH; never a versioned runtime path, which changes when t3 updates
$T thread start --provider codex --model gpt-6.2-sol --title "spec audit <scope>" . - < .audit/spec-prompt.md
$T thread start --provider codex --model gpt-6.1-terra --title "ux audit <scope>" . - < .audit/ux-prompt.md
$T thread start --provider codex --model gpt-6.1-terra --title "perf audit <scope>" . - < .audit/perf-prompt.md
```

Write each `.audit/<name>-prompt.md` from the prompt above. Each prints a thread id; read the
reply with `t3 thread show <id>` once, after the subagents report. If t3 or a model is
unavailable, say so in the report and run that review as a Sonnet subagent once the Sonnet slot
is free; never put one model's work under another's name.

Do not pass your own view of the code, earlier scores or other reviewers' findings: an agent
handed a hypothesis returns it confirmed. Fix agents in `--fix` follow the same rule: at most one
Opus, one Sonnet and one Sol fixer at a time, any number of Terra.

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
