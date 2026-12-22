# Run benchmarks

Say “run benchmarks” for the full suite. Request [Security Audit](../../.agents/skills/security-audit/SKILL.md) separately.

The benchmarks keep Derive Dashboards at the level of the best open-source projects in its space.
Anyone with access to this repository can run them from a coding agent (Claude Code reads
`.claude/skills/`, others read `.agents/skills/`).

## One line

```text
/benchmarks pr 13
```

That scores PR 13 with independent model reviewers covering the same six areas, and writes the result here. Other
scopes:

| Command | Scores |
| --- | --- |
| `/benchmarks` | What your branch changed since `origin/main` |
| `/benchmarks pr 13` | A pull request at its head commit |
| `/benchmarks branch charts` | A branch |
| `/benchmarks codebase` | Everything on `origin/main` (end of a milestone, before a release) |
| `/benchmarks pr 13 --fix` | Score, fix everything found (each with a law or test first), rescore; up to three rounds |
| `/benchmarks pr 13 --spec o1totwie` | Score the build against a named Derive artifact |
| `/benchmarks pr 13 --only ux,perf` | A subset of the reviews |

Each review also runs alone: `/eng-benchmark`, `/dx-benchmark`, `/ux-benchmark`, `/perf-benchmark`,
`/spec-benchmark --spec <ref>`.

## What you get

- `docs/audits/<date>-<scope>.md`: the scores, blockers, findings with file:line, repro and fix,
  and the trend from the last round.
- `.audit/` (git-ignored): each reviewer's full report and evidence (scripts, screenshots,
  benchmarks).
- A new row on the Derive hub, [Derive Dashboards audits](https://derive.to/artifacts/derive-dashboards-audits-0hk33gg4).

Score only is the default: nothing is committed, pushed or posted to GitHub. `--fix` commits to
the branch under benchmark and pushes only if you ask.

## The bar

Every score is against [the bar](../../.agents/skills/benchmarks/references/bar.md): a fixed
list of comparables per area (Metabase, Lightdash, Superset, Evidence, Rill and drizzle-cube for
dashboards; better-auth, shadcn/ui, the Vercel AI SDK, React Aria, bazza/ui and Tremor for
developer experience; Observable Plot, Datawrapper, visx, Recharts, nivo and uPlot for charts),
with what 95, 85 and 70 look like. 95 means as good as the best of them. A score moves only when
the code moves; changing the bar is a PR of its own.

## What it needs

- `pnpm install` and `pnpm build` working in the repository.
- T3 Code’s built-in browser or Aside for on-screen checks. Either can supply the screenshots,
  accessibility tree and measurements for a full review. See the [browser workflow](../../.agents/skills/ux-benchmark/SKILL.md#browser).
- See the [reviewer guide](../../.agents/reviewers.md) for models and fallbacks.
  Without it, those reviews run as Sonnet subagents and the report says so.
- Access to the Derive workspace to update the hub. Without it, the report is still written
  here and the handoff says the hub was not updated.
