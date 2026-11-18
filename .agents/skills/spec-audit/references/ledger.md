# Claim ledger

One row per testable sentence. The ledger is the report's spine: a regrade reruns every probe
in it.

```markdown
| # | Claim (quoted) | Source | Probe | Input that tries to break it | Result | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | "A missing value is a gap, never a zero." | PR #13 body, Rules | `node .audit/spec/c01-gap.mjs` | nulls at the start, middle, end; all null; NaN; one value between two nulls | PASS | `.audit/spec/c01.json` |
| C2 | "Series are named at their marks' ends" | PR #13 body, Rules | `node .audit/spec/c02-names.mjs` | names "US", "UK", "EU"; 40 series; RTL names | FAIL: two-letter names dropped, `marks/end-labels.ts:65` | `.audit/spec/c02.svg` |
```

## Each FAIL, below the ledger

```markdown
### C2 · FAIL · <severity: wrong number | misleads | edge>

`packages/charts/src/marks/end-labels.ts:65` drops a name whose room is under 22 px.

Repro: `node .audit/spec/c02-names.mjs` prints `US,UK,EU -> ['250','120','180']`.

Fix: apply the minimum only when the name has to be cut; or narrow the claim to say names
shorter than N px are left out.
```

## Probe shape

```js
// .audit/spec/c02-names.mjs
import { lineChart } from "<checkout>/packages/charts/dist/index.mjs";
const scene = lineChart(/* hostile input */);
const names = scene.marks.filter((m) => m.kind === "text").map((m) => m.text);
console.log(names);
process.exitCode = names.includes("US") ? 0 : 1; // non-zero = the claim failed
```

A probe exits non-zero when the claim fails, so a regrade can run them all with one loop and
read the exit codes.
