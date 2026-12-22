---
name: eng-benchmark
description: "Benchmark Derive Dashboards engineering for rule ownership, correctness, simplicity and evidence. Use before review or for a code quality score."
metadata:
  argument-hint: "[codebase|diff [base]] [--score-only]"
---

# Derive Dashboards engineering benchmark

Leave security checks and scoring to the separate [Security Audit](../security-audit/SKILL.md).

For a standalone benchmark, use the [reviewer guide](../../reviewers.md). If you are an assigned
reviewer or this skill is a checklist in a larger benchmark, run the checklist within your brief.

The bar is [the rubric](references/rubric.md). Habits to cut and the fast scan are in
[scan.md](references/scan.md). It is also a general-purpose system that any app plugs into,
so every benchmark runs [the generality review](references/generality.md) and keeps its ledger,
`docs/audits/generality.md`. Repo rules in `AGENTS.md` win over anything here.

The comparables for 95 are pinned in [the shared bar](../benchmarks/references/bar.md)
(engineering quality). When `benchmarks` runs this skill as its `eng` reviewer, also follow
[the reviewer brief](../benchmarks/references/brief.md): score only, report to `.audit/eng.md`,
and leave the Derive hub to the orchestrator.

## Scope

- `diff` (default): what changed since `origin/main`, or since the base given.
- `codebase`: all of `packages/core`, `specs/` and `scripts/`. Use it before a release and
  at the end of each milestone. Save the report in `docs/audits/`.

## Score (one pass)

1. **Run every gate** and record each result. A failing gate is a blocker.
   ```bash
   pnpm check
   pnpm lint:dead
   HEAVY_OK=1 pnpm lint:typed
   HEAVY_OK=1 pnpm typecheck
   pnpm build && pnpm smoke && pnpm smoke:workers
   pnpm lint:package && pnpm lint:types-package
   pnpm audit:facts --check
   ```
   Local typecheck is allowed in this repository only. The specs in `specs/` are checked by
   `pnpm test` (`packages/core/proofs`); no other tool is needed.
2. **Read the facts**: `pnpm audit:facts` prints counts of laws, conformance cases and
   bonus proofs, the key rules and what checks them, and the size of the error-code
   registry. Each is a lead, not yet a deduction.
3. **Run the fast scan** in [scan.md](references/scan.md) over the scope.
4. **Walk the five categories** of the rubric against the code at `HEAD`. Search for an
   existing owner before judging reuse. Read every changed rule together with the proof,
   law or case that pins it.
5. **Run the generality review** in [generality.md](references/generality.md) over the
   contracts the scope touches, and update the ledger.
6. **Write the scorecard** and the JSON block from the rubric. Every deduction has a file,
   a line and the fix. Every category names the evidence checked and the strongest
   deduction candidate weighed.

With `--score-only`, stop and report.

## Fix and rescore

1. Fix in this order: blockers, checked, safe by construction, untangled, standard and lean,
   legible contract. Proofs come last; they are a bonus.
2. When you fix a bug, first add the law or hand-worked case that would have caught it,
   then the fix.
3. Rerun the gates, then rescore from the new code. Never raise a score for a planned change.
4. Stop after three rounds. If it still does not pass, report the score, the gaps left and
   why.

## Pass

Base 90 or more with no blocker; the proof bonus is reported beside it. A pass is not permission to push past a failing CI run.

## Handoff

Lead with the total, the band, pass or fail, and blockers. Then the card, the Generality
line, the fixes made,
and lines added and deleted (source separate from proofs, laws and tests). For `codebase`,
write the report to `docs/audits/<YYYY-MM-DD>.md` with the commit SHA it scored, so later
audits show the trend.

Every benchmark, of any scope, also updates the Derive page **Derive Dashboards audits**
(`0hk33gg4`, https://derive.to/artifacts/derive-dashboards-audits-0hk33gg4), and so does every
independent rescore (developer experience, UX, M2 direction): read it with `format: "html"`,
then publish `edits` with `base_version` that add a row to the audit log, set the latest
scores and the `scores` fact, extend the trend, and update the open gaps. Note the commit
scored. No em dashes; at most five tabs.

## Fields

Score every field of `eng` in [the bar](../benchmarks/references/bar.md) (5 plus the bonus), one row each with
an evidence line; the area score is their sum. A score with a field missing is incomplete.
