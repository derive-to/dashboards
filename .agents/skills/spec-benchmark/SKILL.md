---
name: spec-benchmark
description: "Score a Derive Dashboards build against its spec out of 100: take every claim in a named spec (a Derive artifact, a PR body, a docs page, gallery captions), try to break each with hostile valid input through the public API, and record PASS or FAIL with a runnable repro for each. 95 means every claim survives hostile valid input. Use for \"spec benchmark\", \"build vs spec\", \"does it do what the PR says\", or as one reviewer of benchmarks."
metadata:
  argument-hint: "[diff [base] | pr <n> | branch <name> | codebase] --spec <derive id | pr | path>"
---

# Derive Dashboards spec benchmark

Leave security checks and scoring to the separate [Security Audit](../security-audit/SKILL.md).

For a standalone benchmark, use the [reviewer guide](../../reviewers.md). If you are an assigned
reviewer or this skill is a checklist in a larger benchmark, run the checklist within your brief.

A spec says what the build does. This review takes it at its word and tries to make each
sentence false on data a real host could send. Score only.

Read first: [the bar](../benchmarks/references/bar.md) (the spec rubric) and
[the reviewer brief](../benchmarks/references/brief.md). If `.audit/BRIEF.md` exists, follow
its target block. Your name is `spec` (or `sol` when run through t3).

## The spec

From `--spec`, else from the target block, else, in order: the PR body (`.audit/pr.md`), the
Derive artifacts it links (read each with the Derive `read` tool, `format: "html"`), and the
docs pages the scope changed. Captions, headlines and comments that make a claim about behaviour
all count. Write the full list before testing anything.

## Steps

1. **Ledger.** Copy every claim into `.audit/<name>/claims.md` in the format in
   [ledger.md](references/ledger.md), one row per testable sentence. Split a sentence that
   makes two claims. Universal words ("never", "always", "every", "only") are the strongest
   claims: test them hardest.
2. **Probe each claim** with a script in `.audit/<name>/` that imports the built `dist` as a
   host would and feeds it hostile valid input chosen to break that claim (the brief's list, plus
   whatever the claim's wording invites). Keep every input and output that fails: the scene
   JSON, the SVG, the response, the screenshot.
3. **Pin the target.** Other sessions may change the checkout while you work. Run probes and the
   scoped tests against a `git worktree add --detach <sha>` copy, or a `git show <sha>:<path>`
   snapshot in `.audit/<name>/baseline/`, and say so.
4. **Narrative claims too.** A caption that says "X passed Y in the spring" is checked against the
   data it draws. A picture that renders is not proof that its caption is true.
5. **Mark each claim** PASS (held on every probe), FAIL (with the probe that broke it), or
   UNTESTABLE (say why; it counts as FAIL if the spec states it as fact).
6. **Score** with the spec rubric in the bar: severity-weighted, a failure found twice counts
   once. Write `.audit/<name>.md`: the score, blockers, the full ledger, then each FAIL with
   file:line, repro command, the wrong output and the fix (code, or narrowing the claim).

## Done

Report the score, PASS and FAIL counts, blockers, top 10 failures with file:line, and the
report path.

## Fields

Score every field of `spec` in [the bar](../benchmarks/references/bar.md) (6), one row each with
an evidence line; the area score is their sum. A score with a field missing is incomplete.
