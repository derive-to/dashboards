# Reviewer brief

Score only the selected benchmarks. Leave security controls and security findings to the separate Security Audit.

Every benchmark reviewer follows this. `benchmarks` copies it to
`.audit/BRIEF.md` with the target block filled in; a single-skill run fills the block itself.
Repo rules in `AGENTS.md` win over anything here.

## Target block

```text
Target:   <scope: diff vs origin/main | PR <n> | branch <name> | codebase>
Commit:   <full SHA scored>
Checkout: <absolute path> (deps installed, packages built)
Diff:     git diff <base>...<sha>  (<files> files, +<added> -<deleted>)
Spec:     <Derive artifact ids, PR body saved at .audit/pr.md, docs pages>
Areas:    eng, dx, spec, ux, perf, generality (all six) | --only <list>
Mode:     score only | fix round <n> of 3
Bar:      <absolute path to the source rubric and its blob SHA>
```

## Rules

- **Score every area you are given, every field of it.** The areas are in the target block
  (all six unless it says `--only`); the fields are the tables in [the bar](bar.md). Each
  field gets a score and an evidence line, even when nothing in the diff touches it: say what
  you checked. An area with a field missing is incomplete and is sent back.
- **Move fast; don't be overzealous.** Score what a host or viewer would hit, not every corner
  you can construct. List every real finding, one line each, most important first, and skip
  anything that needs a contrived input, a historical zone, or a test of the test. No mutation sweeps, no re-measuring what didn't change, no repeated runs of
  the same case to chase noise. Aim to finish in about 20 minutes.

- **Score only**, unless the mode says fix and you are the fixer. Reviewers never edit tracked
  files, never commit or push, and never write to GitHub (no comments, reviews, labels) or to
  Derive. The orchestrator owns every write.
- **Scratch goes in `.audit/<your-name>/`.** `.audit/` is git-ignored. Your report goes to
  `.audit/<your-name>.md`.
- **Scoped tests only**: `pnpm --filter <package> test` for the packages in scope (read the
  names in each `package.json`). `HEAVY_OK=1 pnpm typecheck` and `HEAVY_OK=1 pnpm lint:typed`
  are allowed in this repo. No e2e suites, no full `pnpm check` unless you are eng.
- **One GitHub read**, made by the orchestrator: the PR body is in `.audit/pr.md`. Do not call
  `gh` yourself. Never poll anything.
- **Browser.** Use T3 Code’s built-in browser or Aside for on-screen checks. Follow the
  [browser workflow](../../ux-benchmark/SKILL.md#browser). Serve local fixtures on a free loopback
  port, use your own tab, save evidence in your scratch directory, and stop your server and
  close your tab when finished.
- **Make it fail by running it.** Write small scripts against the public API (the built `dist`,
  as a host would import it) with hostile valid data: empty, one row, null, NaN, Infinity,
  negative, huge, subnormal, strings where numbers come from a driver, long labels, many series,
  RTL and CJK text, tiny and huge sizes, time zones, DST, unsorted and duplicate keys. Show the
  wrong output.
- **Every deduction** has: file:line, a repro (the script path and the command, or a screenshot
  path), what is wrong, and the fix. A deduction you cannot reproduce is a lead, not a deduction.
- **Score each area out of 100 against [the bar](bar.md)** as the sum of its fields: name the
  comparables, use the field weights, and say what 95 would need. Nothing planned is credited. List blockers apart.
- **Name the strongest candidate you weighed** in each area, and say why it does or does not
  cost points.
- **Credit what works**, briefly, with the evidence that it works. A rescore reads it to know
  what not to break.

## Report

`.audit/<your-name>.md`, in this order:

1. Title with the scope and commit; one line saying score only and where scratch is.
2. `## Scores`: one row per area (area, score, band, blockers), and the overall (the mean).
3. One `## <area>` section per area, each with the comparables named and **the field table**:

   | Field | Weight | Score | Evidence | Deduction (file:line) |
   | --- | ---: | ---: | --- | --- |

   one row for every field of that area in the bar, in the bar's order; the area score is the sum.
4. `## Blockers`, numbered, each with file:line, repro, fix.
5. `## Findings`, numbered, grouped, each with file:line, repro, fix.
6. What works and is credited.
7. `## Evidence`: scripts, logs, screenshots, measurements, all as absolute paths.
8. A fenced `json` block with every area and every field:
   ```json
   { "review": "neon", "commit": "<sha>", "score": 84, "blockers": 1,
     "areas": {
       "ux": { "score": 81, "fields": { "Data, numbers and labels": 21, "Colour and contrast": 13,
         "Interaction": 12, "Accessibility tree": 8, "Responsive": 9, "States": 8,
         "Spec claims on screen": 10 } },
       "eng": { "score": 88, "fields": { "...": 0 } }
     },
     "top": ["packages/charts/src/marks/end-labels.ts:65 short names dropped"] }
   ```

Then reply with: the areas table, blockers, every finding one line each (file:line), and the
report path. Nothing else.
