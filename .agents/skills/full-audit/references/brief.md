# Reviewer brief

Every audit reviewer (eng, dx, ux, perf, spec, sol) follows this. `full-audit` copies it to
`.audit/BRIEF.md` with the target block filled in; a single-skill run fills the block itself.
Repo rules in `AGENTS.md` win over anything here.

## Target block

```text
Target:   <scope: diff vs origin/main | PR <n> | branch <name> | codebase>
Commit:   <full SHA graded>
Checkout: <absolute path> (deps installed, packages built)
Diff:     git diff <base>...<sha>  (<files> files, +<added> -<deleted>)
Spec:     <Derive artifact ids, PR body saved at .audit/pr.md, docs pages>
Mode:     grade only | fix round <n> of 3
Bar:      .agents/skills/full-audit/references/bar.md at <bar.md blob SHA>
```

## Rules

- **Grade only**, unless the mode says fix and you are the fixer. Reviewers never edit tracked
  files, never commit or push, and never write to GitHub (no comments, reviews, labels) or to
  Derive. The orchestrator owns every write.
- **Scratch goes in `.audit/<your-name>/`.** `.audit/` is git-ignored. Your report goes to
  `.audit/<your-name>.md`.
- **Scoped tests only**: `pnpm --filter <package> test` for the packages in scope (read the
  names in each `package.json`). `HEAVY_OK=1 pnpm typecheck` and `HEAVY_OK=1 pnpm lint:typed`
  are allowed in this repo. No e2e suites, no full `pnpm check` unless you are eng.
- **One GitHub read**, made by the orchestrator: the PR body is in `.audit/pr.md`. Do not call
  `gh` yourself. Never poll anything.
- **Browser: Aside only** (`aside guide`, then `aside guide repl`, then `aside repl --file
  <script>`). One page per call, each call under 120 s. Never Chrome, Playwright, Puppeteer,
  agent-browser or Lighthouse. Serve files with `python3 -m http.server <free port>` from the
  checkout and stop it when done. Close every tab you open.
- **Make it fail by running it.** Write small scripts against the public API (the built `dist`,
  as a host would import it) with hostile valid data: empty, one row, null, NaN, Infinity,
  negative, huge, subnormal, strings where numbers come from a driver, long labels, many series,
  RTL and CJK text, tiny and huge sizes, time zones, DST, unsorted and duplicate keys. Show the
  wrong output.
- **Every deduction** has: file:line, a repro (the script path and the command, or a screenshot
  path), what is wrong, and the fix. A deduction you cannot reproduce is a lead, not a deduction.
- **Score out of 100 against [the bar](bar.md)** for your area: name the comparables, use the
  area weights, and say what 95 would need. Nothing planned is credited. List blockers apart.
- **Name the strongest candidate you weighed** in each area, and say why it does or does not
  cost points.
- **Credit what works**, briefly, with the evidence that it works. A regrade reads it to know
  what not to break.

## Report

`.audit/<your-name>.md`, in this order:

1. Title with the area, scope and commit; one line saying grade only and where scratch is.
2. `## Score: <n> / 100` with the comparables named, and the area table (area, weight, score, why).
3. `## Blockers`, numbered, each with file:line, repro, fix.
4. `## Findings`, numbered, grouped, each with file:line, repro, fix.
5. What works and is credited.
6. `## Evidence`: scripts, logs, screenshots, measurements, all as absolute paths.
7. A fenced `json` block:
   ```json
   { "review": "ux", "commit": "<sha>", "score": 74, "blockers": 3,
     "areas": { "Data, numbers and labels": 17 },
     "top": ["packages/charts/src/marks/end-labels.ts:65 short names dropped"] }
   ```

Then reply with: score, blockers, the top 10 findings one line each (file:line), and the report
path. Nothing else.
