# Working in this repository

Derive Dashboards is a library other teams embed. Its numbers and its access rules must be
right. These rules are enforced by CI; this file says what they are and why.

## Code shape

- **Small files.** A source file stays at or under 250 lines. Split by responsibility.
- **Small functions.** At most 50 lines, 4 parameters, 3 levels of nesting, complexity 10.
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
2. **Proofs** (`proofs/*.proof.ts`). A semantic rule is defined once, generic over a small
   `Logic` interface. The same definition runs on real values and on symbolic values in an
   SMT solver, which proves the rule for every input. Add a theorem when you add a rule.
   The access kernel also has a **Lean model** (`lean/`): tenancy, row policy, locks and
   "plugins can only narrow" are theorems checked by Lean. `laws/lean-model.laws.test.ts`
   ties the model to the TypeScript by comparing every case of a small world. After changing
   a rule in either place, run `lake build` in `lean/` and regenerate `lean/table.txt` with
   `./.lake/build/bin/table > table.txt`.
3. **Laws** (`laws/*.laws.test.ts`). A law is an equation that must hold for all inputs. Check
   it on every combination of a small world of values, or on generated inputs. A law names the
   rule it protects.
4. **Example tests** (`test/`). Only for what the above cannot say: one case per validation
   rule, in a table.

When you fix a bug, first add the theorem or law that would have caught it.

## Audit

`.agents/skills/eng-audit` grades the code out of 100, plus up to 10 bonus points for
formal proofs. Run it on a change before pushing to main, and on the whole codebase at the
end of each milestone; reports go in `docs/audits/`. Proofs are a bonus: the base grade asks
that the key rules (access, filters, exact numbers, time, grouping, input) are checked by
laws or hand-worked cases. CI enforces the facts it can: `pnpm audit:facts --check` and
`pnpm lint:errors`.

Every audit and every independent regrade (engineering, developer experience, UX, M2
direction) also updates the Derive page Derive Dashboards audits
(https://derive.to/artifacts/derive-dashboards-audits-0hk33gg4): latest scores, trend, audit
log and open gaps. The eng-audit skill's handoff says how.

## Commands

```bash
pnpm check
```

runs format, lint, purity, the build, typed lint, the dead-code check, types, tests, laws and
proofs: every step of CI's main job up to and including the tests, so a change that fails CI's
type check fails here first. The package checks, the smoke tests, the sample app, the benchmark
guard and the React 18 job run only in CI.
