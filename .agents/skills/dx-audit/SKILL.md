---
name: dx-audit
description: >
  Grade Derive Dashboards' developer experience out of 100 by adopting the packages as a host
  would, from a fresh consumer app outside the monorepo, timed: draw from your own rows, render
  on the server, plug into <Dashboard>, theme it (dark too) and feed it wrong input. Also grades
  docs, types, errors, bundle sizes, peer deps, React 18 and 19, SSR, package names and
  changesets against better-auth, shadcn/ui, the Vercel AI SDK, React Aria, bazza/ui and Tremor.
  Use for "dx audit", "grade the developer experience", "can a host adopt this", or as one
  reviewer of full-audit.
metadata:
  argument-hint: "[diff [base] | pr <n> | branch <name> | codebase]"
---

# Developer experience audit

For a standalone audit, use the [audit reviewer guide](../../audit-reviewers.md). If you are an assigned
reviewer or this skill is a checklist in a larger audit, run the checklist within your brief.

A host team installs these packages into an app we never see. The audit plays that team: a
fresh app, only the published entry points and the docs, a stopwatch. Grade only.

Read first: [the bar](../full-audit/references/bar.md) (comparables and the dx rubric) and
[the reviewer brief](../full-audit/references/brief.md) (rules and report format). If
`.audit/BRIEF.md` exists, full-audit wrote it for this run: follow its target block. Otherwise
fill the target block yourself. Your name is `dx`.

## Steps

1. **Package the scope as a host gets it.** `pnpm build && pnpm smoke:pack` (or `pnpm pack`
   each public package into `.audit/dx/tarballs/`). Read every `package.json` in scope: `name`,
   `private`, `exports`, `publishConfig`, `peerDependencies`, `sideEffects`, `files`. Check
   `scripts/assemble.mjs`: is each new package part of the published `derive-dashboards`? Is
   there a changeset under `.changeset/` for every public change? `workspace:*` must not leak.
2. **Make the consumer app outside the repo**: `.audit/dx/fresh/` with its own `package.json`,
   installing the tarballs (never `workspace:` links, never a path into `packages/`). Vite +
   React is enough; add a Node script for the server tasks.
3. **Run the timed tasks** in [tasks.md](references/tasks.md), using only the README, `docs/`,
   `llms.txt` and the d.ts files. Start a clock per task; stop it at the first correct result.
   Record every place you had to open source code: each one is a docs deduction.
4. **React 18 and 19.** Repeat the render task with `react@18.2` and `react@19` in two copies of
   the app (`.audit/dx/r18/`, `.audit/dx/r19/`). Server-render with `react-dom/server` in both.
5. **Wrong input.** Run [the wrong-input table](references/tasks.md#wrong-input) and record, per
   case, typed error, raw crash or silently wrong output. A raw `TypeError` from inside or a
   silently wrong picture is a deduction; a typed error that names the fix is credited.
6. **Types.** `tsc --noEmit --skipLibCheck false` in the fresh app. Hover the public types: are
   unions discriminated, are options documented, does a typo fail to compile?
7. **Bundle.** esbuild the smallest real import per entry (`--bundle --minify --format=esm`,
   `react` external) and gzip it. Record kB gz per entry and per feature, and check that an
   unused kind tree-shakes away.
8. **Docs read-through.** For each task, is there a doc page with a copy-paste example that runs
   unchanged? Do `README.md`'s import table, `docs/` and `llms.txt` mention every public entry?
9. **Score** with the dx rubric in the bar, then write `.audit/dx.md` as the brief says, with a
   timing table (task, minutes, source files opened, result).

## Done

Report the score, blockers, top 10 and the report path. Do not edit tracked files, do not
publish anything, and delete nothing outside `.audit/dx/`.

## Fields

Score every field of `dx` in [the bar](../full-audit/references/bar.md) (8), one row each with
an evidence line; the area score is their sum. A grade with a field missing is incomplete.
