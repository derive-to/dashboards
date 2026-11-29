# Habits to cut and the fast scan

Agents make the same mistakes here. Each maps to a rubric category; deduct there, once.

## Habits

- **Hand-rolled instead of standard** (standard and lean): date math, offsets, decimal
  rounding, JSON canonicalisation or input checking written by hand.
- **Did not search** (untangled): a new helper that already exists, often in `model/member.ts`,
  `policy/bind.ts`, `exact/` or `time/`.
- **Key rule left unchecked** (checked): a change to access, filters, exact numbers, time,
  grouping or input parsing with no law or hand-worked case beside it.
- **Answers from the oracle** (blocker): a conformance answer pasted from running the code.
- **Guessing instead of refusing** (safe): `?? "UTC"`, `?? 0`, a fallback zone, a default
  policy, a silent `null` for an unknown member.
- **Floats in exact paths** (blocker): `Number(...)` or `parseFloat` on a money value.
- **Exporting internals** (untangled): adding a helper to `src/index.ts` because a test
  wanted it. Tests may import from the module directly.
- **Defensive noise** (contract): `try`/`catch` around code that cannot throw, `as` casts to
  quiet the compiler, repeated checks after the Zod boundary.
- **Leftovers** (lean): scratch files, debug logs, commented-out code, unused exports.

## Fast scan

From the repository root. `BASE` is `origin/main` for a diff, or the empty tree for the
whole codebase. Each hit is a lead to read, not a deduction.

```bash
BASE=$(git merge-base origin/main HEAD)
git diff "$BASE"...HEAD --stat
git diff "$BASE"...HEAD -U0 -- 'packages/core/src/**' | grep -E '^(\+\+\+ |\+.*(catch \{|\?\? (\[\]|""|0|"UTC")|as unknown as|as any|parseFloat|Number\(|new Date|Math\.round|oxlint-disable|biome-ignore))'
git diff "$BASE"...HEAD -U0 -- 'packages/core/src/**' | grep -E '^(\+\+\+ |\+export )'
git diff "$BASE"...HEAD --name-only -- 'packages/core/src/**' 'specs/**' 'packages/core/laws/**' 'packages/core/proofs/**' 'packages/core/conformance/**'
git diff "$BASE"...HEAD -U0 -- 'packages/core/**/*.test.ts' | grep -E '^(\+\+\+ |\+.*(\.skip\(|\.only\(|toMatchSnapshot|vi\.mock))'
pnpm audit:facts
```

For each new export, find the host or plugin that needs it. For each changed file under
`src/`, find the proof, law or case that pins the change; when none changed alongside it,
that is the first question for key rules only.
