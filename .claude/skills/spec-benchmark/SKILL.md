---
name: spec-benchmark
description: "Score a Derive Dashboards build against its spec out of 100: take every claim in a named spec (a Derive artifact, a PR body, a docs page, gallery captions), try to break each with hostile valid input through the public API, and record PASS or FAIL with a runnable repro for each. 95 means every claim survives hostile valid input. Use for \"spec benchmark\", \"build vs spec\", \"does it do what the PR says\", or as one reviewer of benchmarks."
argument-hint: "[diff [base] | pr <n> | branch <name> | codebase] --spec <derive id | pr | path>"
---

Read and follow the [canonical skill](../../../.agents/skills/spec-benchmark/SKILL.md).
