---
name: full-audit
description: Run the full Derive Dashboards audit: eng, dx, ux, perf and spec as independent reviewers on four models (Opus, Sonnet, Sol, Terra), one of each at a time, held to one fixed bar; grade only by default, --fix to fix and regrade up to three rounds; writes docs/audits/ and updates the Derive audits hub. Use for "full audit", "audit PR 13", "grade everything", "is this ready to merge".
argument-hint: "[diff [base] | pr <n> | branch <name> | codebase] [--fix] [--spec <ref>]"
---

This is the Claude entrypoint for the canonical skill at
`.agents/skills/full-audit/SKILL.md`. Read and follow that file. It holds the procedure; the
shared bar and reviewer brief are in `.agents/skills/full-audit/references/`.
