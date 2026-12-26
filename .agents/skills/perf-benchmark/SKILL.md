---
name: perf-benchmark
description: "Score Derive Dashboards' performance out of 100 from measurements, never from reading alone: benchmarks with median and p95 at realistic and large sizes, CPU profiles, algorithmic complexity, React render counts, SVG and DOM size, gzipped bundle per entry, and a 12-tile dashboard's first paint and resize. Held to Rill and Metabase for queries and dashboards, Observable Plot and visx for SVG charts, and uPlot as the ceiling for large series. Use for \"perf benchmark\", \"is this fast\", \"benchmark this change\", or as one reviewer of benchmarks."
metadata:
  argument-hint: "[diff [base] | pr <n> | branch <name> | codebase]"
---

# Derive Dashboards performance benchmark

Leave security checks and scoring to the separate [Security Audit](../security-audit/SKILL.md).

For a standalone benchmark, use the [reviewer guide](../../reviewers.md). If you are an assigned
reviewer or this skill is a checklist in a larger benchmark, run the checklist within your brief.

Every number in the report is measured on this machine by a script in `.audit/perf/`. A
suspicion from reading code is a lead until a benchmark or a profile shows its cost. Score only.

Read first: [the bar](../benchmarks/references/bar.md) (comparables and the perf rubric) and
[the reviewer brief](../benchmarks/references/brief.md). If `.audit/BRIEF.md` exists, follow
its target block. Your name is `perf`. Harness recipes are in [bench.md](references/bench.md).

## Steps

1. **Map the hot paths** in scope: what runs per query, per render, per pointer move, per
   resize, per row. Note the sizes a host really sends (see the size table in bench.md).
2. **Benchmark the built `dist`**, as a host imports it, at realistic, 10x and 100x sizes:
   warm up, then at least 30 runs (5 for anything over 1 s), report median and p95. Write
   `.audit/perf/results.tsv` (case, size, median ms, p95 ms, runs).
3. **Profile** every case over 16 ms (`node --cpu-prof`, then read the top self-time frames).
   Name the function and line that dominates.
4. **Complexity.** For each hot path, time two sizes a factor of 10 apart. A ratio well over 10
   is super-linear; find the loop. Look for: a lookup that rebuilds per item, `Intl.*` or
   `RegExp` constructed per item, sort inside a loop, label placement that compares all pairs,
   `JSON.stringify` for equality, array spread in a reducer.
5. **React.** Count renders with a `Profiler` (or a render counter in the harness) for mount, one
   hover step, ten hover steps and a resize; measure commit time per step. A whole-tree
   re-render on hover, an uncoalesced resize, or a hidden table re-rendering per step costs.
6. **Output size.** SVG bytes and DOM node count per chart at each size; payload bytes per
   query for server changes; SQL `EXPLAIN (ANALYZE, BUFFERS)` against the sample database when
   queries change.
7. **Bundle.** esbuild per public entry and per feature, minified and gzipped, `react` external.
   Compare to the comparables' published sizes (check them now: bundlephobia or the tarball).
8. **Dashboard.** A 12-tile dashboard at realistic sizes: cold first paint, and the cost of one
   resize step (layout + render), median and p95. 60 fps is 16.7 ms per step.
9. **Opening.** Read the snapshots of `openingSuite` in the diff: a question that grew, or a new way
   to open or read a dashboard that the suite does not cover, costs. Work around the data must not
   grow with the tiles, and equal chart reads run once.
10. **Prove each fix you propose.** Apply it to a copy of `dist` in `.audit/perf/patched/` (never
   to tracked files) and rerun the same case, so the report shows before and after.
11. **Score** with the perf rubric in the bar and write `.audit/perf.md`: the area table, the
    blockers with measured cost, a measurements table, and what is fast and credited.

## Done

Report the score, blockers, top 10 and the report path. Delete nothing outside `.audit/perf/`.

## Fields

Score every field of `perf` in [the bar](../benchmarks/references/bar.md) (6), one row each with
an evidence line; the area score is their sum. A score with a field missing is incomplete.
