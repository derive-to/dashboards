---
name: perf-audit
description: Grade Derive Dashboards' performance out of 100 from measurements (median and p95 at realistic and large sizes, CPU profiles, complexity, React render counts, SVG and DOM size, bundle gz, a 12-tile dashboard's first paint and resize) against the fixed bar. Use for "perf audit", "is this fast", "benchmark this change".
argument-hint: "[diff [base] | pr <n> | branch <name> | codebase]"
---

This is the Claude entrypoint for the canonical skill at
`.agents/skills/perf-audit/SKILL.md`. Read and follow that file. It holds the procedure; the
shared bar and reviewer brief are in `.agents/skills/full-audit/references/`.
