---
name: security-audit
description: >
  A lightweight security review of Derive Dashboards, in the spirit of Vercel's DeepSec but run
  with independent model reviewers and no external scanner. Includes project context, a sink scan, a bounded
  pass over each boundary, and a findings report with severity, file:line and fix. Use for
  "security audit", "security check", "is this safe to ship", or before a release.
metadata:
  argument-hint: "[codebase | diff [base] | pr <n>]"
---

# Security audit

Use the [audit reviewer guide](../../audit-reviewers.md). Give each reviewer the same scope and
this defensive checklist. Start with source and spend about 15 minutes per reviewer. Report
concrete findings and fixes. Keep each pass read-only and source-based.

## 1. Set up

Check out the target apart (`git worktree add --detach`), `pnpm install --frozen-lockfile`.
Scratch goes in `.audit/security/` (git-ignored). Read `THREAT-MODEL.md`, `SECURITY.md`,
`AGENTS.md`, `docs/endpoints.md`, the access section of `docs/concepts.md`, `docs/mcp.md`.

## 2. Context (the DeepSec step, in your head)

Name the local primitives before hunting: the access check (`grant.ts`, `can`), tenancy
(`principal.ts`, `model/defaults.ts`), the request boundary (`handler.ts`, `body.ts`,
`refusal.ts`), seals (`cursor-seal.ts`, `drill-seal.ts`), SQL building (`core/src/engine`),
output sinks (chart SVG, CSV export, links, `dangerouslySetInnerHTML`), and the agent tools
(`mcp/`).

## 3. Scan for sinks

`rg` for: `dangerouslySetInnerHTML`, `href=`, `sql\``, `.raw(`, `new Function`, `eval(`,
`JSON.parse`, `String(`, regexes built from input, `fetch(`, and every `access.` read. Each hit
is a candidate; read it with its callers.

## 4. First pass, one boundary at a time

1. **Access and tenancy:** every endpoint asks `can`; tenant scoping on every read path
   (engine, records, drill, `/meta/values`, MCP, export); sensitive and hidden members; locks.
2. **Injection:** values parameterized, identifiers quoted; nothing from a request reaches raw SQL.
3. **Output:** SVG and HTML escaped; every link goes through `linkWhereIssues`; CSV neutralizes
   `= + - @`; no stored text rendered as HTML.
4. **Requests:** origin and content-type checks, body size, nesting depth, error text that leaks
   host data or stacks.
5. **Secrets:** seal keys, constant-time checks, binding to tenant and purpose, expiry, rotation.
6. **Denial of service:** row caps, deadlines, unbounded loops or recursion on input, regex.
7. **Agents:** can a tool call exceed the viewer's grants, or publish without a person?
8. **Supply chain:** `pnpm audit --prod` (CI fails on high); exact pins with lockfile hashes.

## 5. Report

`.audit/security/report.md` (or the reply, if writing is refused): a table of findings with
severity (critical, high, medium, low, info), file:line, what an attacker does, and the fix;
then what was checked and found sound; then what was not covered. Fix high and critical before
release, each with a law that fails first.

## Fields

Score every field of `security` in [the bar](../full-audit/references/bar.md) (8), one row each with
an evidence line; the area score is their sum. A grade with a field missing is incomplete.
