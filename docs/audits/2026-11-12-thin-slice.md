# Engineering audit: M1 thin slice

Scope: `diff` from `f6fee75` (the last audit) to the thin-slice commit: the Postgres engine,
composition, the `derive-dashboards` handler, `@derive-dashboards/react`,
`@derive-dashboards/recharts` and the Acme Tasks sample.

**93 (A), pass, +10 bonus. No blockers.**

## Gates

All pass: `pnpm check` (292 tests across four packages, 8 key rules checked, 88 error
codes), `lint:dead` (knip), `lint:typed`, `typecheck`, build, `smoke`, `smoke:workers`
(engine entry included), `lint:package` on every package. `lean/` is unchanged.

## Card

| Category | Score | Evidence checked | Gaps (file, fix) |
| --- | --- | --- | --- |
| Checked | 23/25 | Engine: 68 hand-worked cases on PGlite, 300 generated queries per run where Postgres must equal the oracle (1,000 passed locally), 14 planner mutants refused. Compose: 12 cases, now a key rule. Handler: sign-in, `can`, tenant and policy isolation, picks, refusals | The sample's dashboard is not yet checked against hand-written SQL (an M1 exit check). React has two tests |
| Untangled | 19/20 | Ranking, cells, calc and fill moved to one owner, `src/result/`, used by the oracle and the engine. A second copy of `typeOfValues` in `engine/members.ts` was found and removed. `assertPlan` rebinds access with its own code on purpose | `columns.ts` labels result columns in the runtime; it should move to core when the receipt lands |
| Safe by construction | 19/20 | Every source is read through one relation carrying tenant, policy, where, locks and required; L2 guards per fact row; `assertPlan` before every statement; picks checked against controls; a source the viewer cannot read returns no rows and `unreadable`, never zeros | `effectiveFilter` (the shape Lean proves) is still not on the request path; the engine builds the same AND per relation. Use it or tie it to the plan with a law |
| Standard and lean | 14/15 | Kysely `sql` for SQL, rou3 for routes, Zod for bodies, SWR for fetching, Recharts for charts, Intl for numbers and dates, PGlite for tests and the sample, faker for fake data. Knip clean | The sample server reads its cookie with a regex; hosts copy samples. Use Hono's cookie helper |
| Legible contract | 18/20 | Wire types shared from core (`types/api.ts`); `now` is a `Date` or `Instant` at every entry; quick start and concepts describe the handler, compose and the React components as built; errors doc generated | The plan says `/tiles` streams NDJSON; it returns one JSON body today |
| **Total** | **93 (A), pass** | | Blockers: none |
| Bonus: proofs | +10/10 | Lean kernel unchanged and building | |

## Fixed in this round

- A second copy of `typeOfValues` in `engine/members.ts`.
- The quick start passed `now` in microseconds and called the handler "next milestone".
- The recharts package had no test; `toSeries` now has two.
- Knip could not see the sample's reset script; it is now its own entry file.
- From the screenshots: the theme followed the browser's dark mode on a light page (invisible
  title), so dark is now opt-in by `data-theme` as well as the system; number tiles repeated
  their label; decimals mixed 96.5 and 96.50; currency axis labels were clipped; date
  buckets showed `2026-06-01` instead of "Jun 2026"; phone number tiles were three rows tall.

## Changed by the plan's rule

A query on a source the viewer can read no row of now returns no rows (the plan's
"returns no rows without touching the database"), where M0's cases expected a count of 0.
Two hand-worked cases changed, in the oracle and the engine alike.

```json
{"eng_grade": 93, "bonus": 10, "band": "A", "pass": true, "scope": "diff", "base": "f6fee75",
 "blockers": [],
 "scores": {"checked": 23, "untangled": 19, "safe": 19, "standard_lean": 14, "contract": 18},
 "gaps": [
  {"category": "checked", "file": "examples/acme", "fix": "Check the sample dashboard against hand-written SQL"},
  {"category": "untangled", "file": "packages/derive-dashboards/src/columns.ts", "fix": "Move result column labels to core with the receipt"},
  {"category": "safe", "file": "packages/core/src/query/effective.ts", "fix": "Put effectiveFilter on the request path or tie it to the plan with a law"},
  {"category": "standard_lean", "file": "examples/acme/src/server.ts", "fix": "Use Hono's cookie helper"},
  {"category": "contract", "file": "packages/derive-dashboards/src/endpoints.ts", "fix": "Stream /tiles as NDJSON"}
 ]}
```
