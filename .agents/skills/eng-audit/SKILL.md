---
name: eng-audit
description: >
  Grade Derive Dashboards' engineering out of 100, plus up to 10 bonus points for formal
  proofs, and fix it until it is rock solid: key rules checked (laws, hand-worked cases),
  untangled (one owner per rule), safe by construction (access only narrows, refuse rather
  than guess), standard libraries over hand-rolled code, and a legible public contract,
  with a generality review that keeps it a general-purpose system any app can plug into. Use for "eng audit",
  "grade the codebase", "grade this change", "is this rock solid", or before pushing to main
  or cutting a release.
metadata:
  argument-hint: "[codebase|diff [base]] [--grade-only]"
---

# Derive Dashboards engineering audit

For a standalone audit, use the [audit reviewer guide](../../audit-reviewers.md). If you are an assigned
reviewer or this skill is a checklist in a larger audit, run the checklist within your brief.

This library is embedded in other teams' products. A wrong number or a leaked row is the
worst bug it can have, and agents write most of its code. The audit keeps both from
happening: read the bar, gather evidence, grade, fix, regrade.

The bar is [the rubric](references/rubric.md). Habits to cut and the fast scan are in
[scan.md](references/scan.md). It is also a general-purpose system that any app plugs into,
so every audit runs [the generality review](references/generality.md) and keeps its ledger,
`docs/audits/generality.md`. Repo rules in `AGENTS.md` win over anything here.

The comparables for 95 are pinned in [the shared bar](../full-audit/references/bar.md)
(engineering quality). When `full-audit` runs this skill as its `eng` reviewer, also follow
[the reviewer brief](../full-audit/references/brief.md): grade only, report to `.audit/eng.md`,
and leave the Derive hub to the orchestrator.

## Scope

- `diff` (default): what changed since `origin/main`, or since the base given.
- `codebase`: all of `packages/core`, `specs/` and `scripts/`. Use it before a release and
  at the end of each milestone. Save the report in `docs/audits/`.

## Grade (one pass)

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
6. **Write the grade card** and the JSON block from the rubric. Every deduction has a file,
   a line and the fix. Every category names the evidence checked and the strongest
   deduction candidate weighed.

With `--grade-only`, stop and report.

## Fix and regrade

1. Fix in this order: blockers, checked, safe by construction, untangled, standard and lean,
   legible contract. Proofs come last; they are a bonus.
2. When you fix a bug, first add the law or hand-worked case that would have caught it,
   then the fix.
3. Rerun the gates, then regrade from the new code. Never raise a score for a planned change.
4. Stop after three rounds. If it still does not pass, report the grade, the gaps left and
   why.

## Pass

Base 90 or more with no blocker; the proof bonus is reported beside it. A pass is not permission to push past a failing CI run.

## Handoff

Lead with the total, the band, pass or fail, and blockers. Then the card, the Generality
line, the fixes made,
and lines added and deleted (source separate from proofs, laws and tests). For `codebase`,
write the report to `docs/audits/<YYYY-MM-DD>.md` with the commit SHA it graded, so later
audits show the trend.

Every audit, of any scope, also updates the Derive page **Derive Dashboards audits**
(`0hk33gg4`, https://derive.to/artifacts/derive-dashboards-audits-0hk33gg4), and so does every
independent regrade (developer experience, UX, M2 direction): read it with `format: "html"`,
then publish `edits` with `base_version` that add a row to the audit log, set the latest
scores and the `scores` fact, extend the trend, and update the open gaps. Note the commit
graded. No em dashes; at most five tabs.

## Fields

Score every field of `eng` in [the bar](../full-audit/references/bar.md) (5 plus the bonus), one row each with
an evidence line; the area score is their sum. A grade with a field missing is incomplete.
