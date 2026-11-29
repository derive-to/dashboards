# Engineering grade

Five categories for 100 points, plus up to 10 bonus points for formal proofs. Score what the scope adds or changes (`diff`) or the whole
package (`codebase`).

## What matters here

1. **A wrong answer.** A number off by a rounding step, a day bucket an hour late, a total
   that differs between engines. Hosts show these to their customers.
2. **A leaked row.** Anything that lets a viewer see a row their tenant, policy or lock
   forbids.
3. **What the next agent copies.** A duplicated rule gets fixed in one copy. A hand-rolled
   helper gets copied instead of the standard library.
4. **Green that checks nothing.** A test that passes whatever the code does.

## How to score

Start each category at its maximum. Subtract for each gap you can prove with a file and a
line, and name the fix. A scan hit costs nothing until you can state its concrete cost.
Full marks need evidence: what you ran, searched and read. A category with no evidence line
scores at most 80% of its maximum. Name the strongest deduction candidate you weighed in
every category, and say why it does or does not cost points.

Do not deduct for: change size, commit count, comment coverage, test counts or coverage
percentages, formatting (Biome and oxlint own it), or naming taste beyond consistency.

## 1. Checked (25)

Key rules are checked by something that can fail. Not every function needs its own law;
the rules a wrong answer or a leaked row would come from do. They are listed in
`KEY_RULES` in `scripts/audit-facts.mjs`: access, filters, exact numbers, time, grouping
and input parsing. A new rule of that weight joins the list.

- **Each key rule has a law or a hand-worked case.** A law states a property for all
  generated inputs and names the hard cases (a clock change, a skipped day, a null, a tie).
  A conformance case shows its working in a comment.
- **Conformance answers are worked by hand.** An answer copied from the oracle's output
  proves nothing (blocker).
- **Tests can fail.** No assertion that holds whatever the code does, no snapshot of the
  output, no mock standing in for the thing under test.
- **Engines match the oracle** on the conformance set once an engine exists.
- **A bug fix adds the law or case that would have caught it.**

Everything else needs only what the code's risk calls for. Do not deduct for an internal
helper with no law of its own.

## 2. Untangled (20)

- **One owner per rule.** Member ids are parsed in `model/member.ts`; policy names mean
  something in `policy/bind.ts`; stored exact values in `exact/`; calendar and zone
  arithmetic in `time/`; each dependency in its owner file. A second copy of a rule is a
  blocker.
- **Things that change together live together**; things that do not, do not import each
  other. The oracle does not import an engine; the document reducer does not import the
  oracle.
- **Depend on what changes less.** `types/` and `model/` import nothing that changes faster.
- **A small public surface.** Every export from an entry (`src/index.ts`,
  `src/oracle/index.ts`, `src/query/schema.ts`) has a host or plugin that needs it. An
  internal helper exported "in case" is a deduction.
- **No wrapper layers** that only rename or forward.

## 3. Safe by construction (20)

- **Access only narrows.** The filter that runs is tenant AND policy AND locks AND required
  AND query AND plugin additions. Nothing a plugin, a viewer or a query sends can remove a
  term. The theorems in `specs/Access.tla` and `specs/Policy.tla` still hold, and the
  TypeScript still agrees with them case by case (`proofs/kernel.proof.ts`, `proofs/policy.proof.ts`).
- **Opt-in access, closed once declared.** A model with no tenant keys is one tenant; a source
  with no policy is `"all"` (every row for a signed-in viewer, none for a public link). Once a
  model has tenant keys, a source tied to none is refused by `defineModel`, the engine, the
  oracle and `assertPlan` (which restates the rule itself), and a viewer missing a key reads
  and writes nothing. No matching rule means no rows.
- **Refuse, never guess.** An unknown member, zone, grain or storage is a typed error. A
  value that does not parse is excluded and counted.
- **Exact numbers never pass through a float**, and stay inside the proven bound.
- **Untrusted input is parsed at the boundary** with the Zod schema; code past it trusts
  the parsed type.
- **Pure core.** No I/O, clock, randomness or module state (`pnpm lint:purity`).

## 4. Standard and lean (15)

- **A standard library before our own code.** Temporal for dates and zones, `big.js` for
  decimals, `canonicalize` for canonical JSON, Zod for input. Hand-written code needs a
  reason no standard covers it (Unicode folding from Unicode's data; the access and filter
  rules, which are the product).
- **Nothing speculative**: no option, interface or flag without a caller that needs it now.
- **No leftovers**: knip is clean; no dead paths, scratch files or replaced code.
- **Dependencies earn their size.** Client-facing entries stay small; heavy server-only
  libraries sit on their own entry (as Zod does on `/schema`).

## 5. Legible contract (20)

- **Types carry the contract.** No `any`, no unexplained cast, no non-null `!`. A
  discriminated union beats optional fields that must agree. Types are inferred from the
  source of truth where one exists.
- **Every error code is typed and documented**: it is a key of the one registry,
  `src/error/codes.ts`, with its cause; `docs/errors.md` is generated from it.
- **Docs match behaviour.** `docs/concepts.md`, the quick start and the behaviour inventory
  describe what the code does today. A changed rule updates them in the same change.
- **The package works where it says it does**: publint, attw, and the smoke run in Node,
  Bun, Deno and Workers pass.
- **One word per concept** across code, docs and errors.
- **Failures are loud.** A refusal reaches the caller with its code; nothing is silently
  dropped on a path that claims success.

## Bonus: proofs (up to +10)

Formal checks are a bonus, never a requirement. Award points for key rules checked by a TLA+
spec in `specs/`, not just tested:

- +4 for the access kernel (`specs/Access.tla`, `specs/Policy.tla`): tenant, policy and locks
  only narrow; plugins cannot remove a term; the TypeScript agrees with the spec case by case.
- +2 for the filter truth table (`specs/Values.tla`), compared with the TypeScript.
- +2 for publishing under races and retries (`specs/Publish.tla`), with a mutant per guard.
- +2 for any other key rule newly specified, with its bridge or its mutants tying the spec to
  the code.

A spec counts only while its proof runs in `pnpm test`, every mutant fails with the promise
it names, and `audit:facts --check` finds no spec without a proof. A spec that no longer
matches the code scores 0 bonus and is a blocker, because it claims more than it checks.

## Blockers

A blocker fails the grade at any score:

- Any gate in the skill's step 1 fails.
- A path where a viewer can see a row their tenant, policy or lock forbids, or where a
  plugin or query can remove an access term.
- An exact value passes through a float, or a sum can leave the proven bound.
- A second implementation of a rule that has an owner.
- A spec whose bridge no longer compares with the code, or a mutant that passes (only while
  specs exist).
- A conformance answer produced by running the oracle instead of by hand.
- A guessed API: an option, field or function that does not exist.

## Card

Bands use the base score out of 100: **A** 90 and up, **B** 80 to 89, **C** 70 to 79,
**D** below 70. Pass: base 90 or more with no blocker. The bonus is reported beside it, as
in 92 + 8.

| Category | Score | Evidence checked | Gaps (file:line, fix) |
| --- | --- | --- | --- |
| Checked | 22/25 | ... | ... |
| Untangled | 18/20 | ... | ... |
| Safe by construction | 19/20 | ... | ... |
| Standard and lean | 14/15 | ... | ... |
| Legible contract | 17/20 | ... | ... |
| **Total** | **90 (A), pass** | | Blockers: none |
| Bonus: proofs | +8/10 | ... | ... |

Then one JSON block for agents:

```json
{"eng_grade": 90, "bonus": 8, "band": "A", "pass": true, "scope": "codebase", "commit": "<sha>",
 "blockers": [],
 "scores": {"checked": 22, "untangled": 18, "safe": 19, "standard_lean": 14, "contract": 17},
 "gaps": [{"category": "checked", "file": "packages/core/src/x.ts", "line": 1, "fix": "..."}]}
```
