# Working in this repository

Derive Dashboards is a library other teams embed. Its numbers and its access rules must be
right. These rules are enforced by CI; this file says what they are and why.

## Code shape

- **Split by responsibility, not by size.** A file holds one responsibility and a function does
  one thing; split when a second responsibility appears, never to meet a line count. There is no
  line or import limit.
- **Simple functions.** At most 4 parameters, 3 levels of nesting, complexity 10.
- **Pure core.** `packages/core` has no I/O, no clock, no randomness, no module-level
  mutable state and no classes other than errors. Anything that varies is an argument.
  `pnpm lint:purity` checks this.
- **Standard libraries, not our own.** Use the industry-standard library for anything that
  has one: dates and zones are TC39 Temporal (`temporal-polyfill`), decimals are `big.js`,
  canonical JSON is RFC 8785 (`canonicalize`), input checking is Zod. Each is imported from
  exactly one file that owns it (listed in `scripts/check-purity.mjs`); everything else
  imports that file. Write it ourselves only when no standard exists (Unicode case folding,
  generated from Unicode's own data) or when it is the product's own rule (access, filters).
- **Functions return values.** A check returns the list of issues it found. It does not push
  into a list it was handed.
- **No `any`, no non-null `!`, no `@ts-ignore`.** A cast needs a reason next to it.
- **Lint.** oxlint with the correctness, suspicious, perf and pedantic categories, plus
  type-aware rules (floating promises, unsafe `any` flows, exhaustive switches, needless
  assertions) that run in CI as `pnpm lint:typed`.
- **No to-do comments.** A known gap is written down as a known gap, in the code and the README.

## Untangled

Ask of every change: should these pieces change together?

- **One owner per rule.** Member ids are parsed only in `model/member.ts`. What a policy name
  means lives only in `policy/bind.ts`. How exact values are stored lives only in `exact/`.
  If you are about to split a string or re-derive a rule, import the owner instead.
- **Depend on what changes less.** The oracle and the document reducer share only `value/`
  and `model/`; neither imports the other.
- **No special cases.** No `?? ""` to dodge a missing id, no silent null for an unknown member:
  resolve it, or refuse with a typed error.

## Correctness, strongest first

Use the strongest tool that fits. Reach for an example test last.

1. **Types.** Make the wrong state impossible to write. A `BoundFilter` cannot hold a viewer
   reference, so code that takes one has no error path for it.
2. **Proofs** (`specs/*.tla`, checked by `proofs/*.proof.ts`). The rules a leaked row or a
   lost edit would come from are TLA+ specs, checked by everystate (a TLA+ model checker with
   TLC's semantics; no Java). Two kinds:
   - **Kernels** (`Values`, `Access`, `Policy`, `Document`): the operators, the access kernel
     (tenancy, row policy, locks, "plugins can only narrow"), policy binding and the command
     reducer. A proof builds a small world from the TypeScript, checks the spec's theorems on
     every case of it, and compares the TypeScript's answer with the spec's on every case.
   - **State machines** (`Document`, `Publish`, `Drafts`, `Levels`): every reachable state of
     the spec, at the bounds in its `.cfg`, keeps every invariant. `Publish` covers retries,
     lost replies, edits from another tab and two authors at once; `Drafts` covers one
     author's draft under stale tabs, retried batches, undo, discard and reopening.
   - **Conformance** (`packages/derive-dashboards/test/*-conform.test.ts`): the real endpoints,
     driven in random orders on PGlite, recorded step by step and checked with
     `everystate conform` against the spec (`DraftsConform.cfg`, `PublishConform.cfg`, without
     the bounds). `drafts-conform` drives one author's draft; `publish-conform` drives two
     authors editing and publishing the built-in, with stale heads and lost replies (a publish
     is one request, so the spec's Send and Read are unlogged steps). A step the store takes
     that the spec forbids fails the test with the step named. The runs are sequential:
     concurrent commits are the model check's job.
   Light bounds run in `pnpm test` (about a second); `test:specs:heavy` in `packages/core`
   runs larger ones (about 15 s, 3 GB), in a CI job that reports without blocking.
   Each state machine has mutants in `proofs/models.proof.ts`: a guard the code relies on,
   taken out. A mutant must fail with the promise it breaks. When you change a rule, change
   its spec in the same pull request; when you add a guard to a race, add its mutant.
   A pass covers the spec at its bounds, not the code: the bridges, the conformance runs and
   the mutants are what tie the two together.
3. **Laws** (`laws/*.laws.test.ts`). A law is an equation that must hold for all inputs. Check
   it on every combination of a small world of values, or on generated inputs. A law names the
   rule it protects.
4. **Example tests** (`test/`). Only for what the above cannot say: one case per validation
   rule, in a table.

When you fix a bug, first add the theorem or law that would have caught it.

## Benchmarks

Say “run benchmarks” to run [all applicable benchmarks](.agents/skills/benchmarks/SKILL.md).
Request [Security Audit](.agents/skills/security-audit/SKILL.md) separately.

Six benchmarks cover the library. The skills live in `.agents/skills/` (mirrored in
`.claude/skills/`), and all of them score against one fixed bar,
`.agents/skills/benchmarks/references/bar.md`. It pins the comparables per area (dashboards
and BI, library DX, charts, engineering), so 95 always means "as good as the best of these".
Change it only in a PR of its own; a score moves only when the code moves.

| Skill | Measures |
| --- | --- |
| `eng-benchmark` | Engineering out of 100 plus a proof bonus: key rules checked, untangled, safe by construction, standard and lean, legible contract |
| `dx-benchmark` | Adopting the packages from a fresh host app, timed: install, own rows, SSR, `<Dashboard>`, theming, wrong input, docs, types, bundle |
| `ux-benchmark` | Real renders in T3 Code’s built-in browser or Aside covering themes, phone, hostile data, keyboard, screen reader, touch, computed contrast, colour blindness, states |
| `perf-benchmark` | Measured median and p95 at realistic and large sizes, profiles, complexity, render counts, bundle, a 12-tile dashboard |
| `spec-benchmark` | Every claim in a named spec tried against hostile valid input, PASS or FAIL with a repro |
| [Generality](.agents/skills/eng-benchmark/references/generality.md) | Can a new host use the same components and configuration? |
| `benchmarks` | Independent model reviewers cover every selected area. Score only or `--fix`, with a report and hub update. |

Run `benchmarks` on a PR before it merges and on the whole codebase at the end of each
milestone; run `eng-benchmark` alone on a change before pushing to main. Reviewers follow
`.agents/skills/benchmarks/references/brief.md`: score only, scratch in `.audit/`
(git-ignored), scoped tests, the built-in browser or Aside, every deduction with file:line, a repro and
the fix, nothing planned credited. Reports go in `docs/audits/`; how to run one is in
[docs/audits/README.md](docs/audits/README.md). Proofs are a bonus: the base engineering score
asks that the key rules (access, filters, exact numbers, time, grouping, input) are checked by
laws or hand-worked cases. CI enforces the facts it can: `pnpm audit:facts --check` and
`pnpm lint:errors`.

Every benchmark run and every independent rescore also updates the Derive page Derive Dashboards audits
(https://derive.to/artifacts/derive-dashboards-audits-0hk33gg4): latest scores, trend, audit
log and open gaps. The benchmarks skill says how.

## Commands

```bash
pnpm check
```

runs format, lint, purity, the build, typed lint, the dead-code check, types, tests, laws and
proofs: every step of CI's main job up to and including the tests, so a change that fails CI's
type check fails here first. The package checks, the smoke tests, the sample app, the benchmark
guard and the React 18 job run only in CI.

<!-- BEGIN @tanstack/oracles -->

## Oracle tests

For generated checks of real code, use `@tanstack/oracles`. Probe the public API
first. Use a documented rule or a maintainer's decision as the law. Check the
unchanged code against an independent model before changing production. Bind
each law to a calibration and exercise a failing history before fixing a bug.

- Explore a new area with `node_modules/@tanstack/oracles/skills/oracles-explore/SKILL.md`.
- Build or change an oracle with `node_modules/@tanstack/oracles/skills/oracles-design/SKILL.md`.
- Review an oracle with `node_modules/@tanstack/oracles/skills/oracles-review/SKILL.md`.
  Evaluate its findings with `node_modules/@tanstack/oracles/skills/oracles-evaluate-review/SKILL.md`.
- Add a package or upgrade the framework with `node_modules/@tanstack/oracles/skills/oracles-setup/SKILL.md`.

Run the drill oracle's gap check with `pnpm test:oracles:drill`, and the combined
reads' (`packages/core/test/dispatch.oracle.ts`, `packages/derive-dashboards/test/read-batch.oracle.ts`)
with `pnpm test:oracles:reads`. Use the gap check for oracle work. Review each
surviving mutation for missing histories, observations, or laws. Use
`pnpm lint:oracles` for the framework's lint rules. Each package's oracles run in
CI with its tests (`test:oracles`); the gap checks run in CI's Oracle gaps job,
which reports without blocking. The drill oracle lives at
`packages/react/test/drill-pages.oracle.tsx`.

<!-- END @tanstack/oracles -->
