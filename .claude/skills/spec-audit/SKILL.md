---
name: spec-audit
description: Grade a Derive Dashboards build against a named spec (Derive artifact, PR body, docs): every claim tried against hostile valid input through the public API, PASS or FAIL with a repro each. Use for "spec audit", "build vs spec", "does it do what the PR says".
argument-hint: "[diff [base] | pr <n> | branch <name> | codebase] --spec <derive id | pr | path>"
---

This is the Claude entrypoint for the canonical skill at
`.agents/skills/spec-audit/SKILL.md`. Read and follow that file. It holds the procedure; the
shared bar and reviewer brief are in `.agents/skills/full-audit/references/`.
