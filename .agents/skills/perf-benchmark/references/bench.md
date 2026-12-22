# Benchmark recipes

## Sizes

| Kind | Realistic | 10x | 100x |
| --- | --- | --- | --- |
| Series over days | 6 series x 365 days | 12 x 2,000 | 50 x 10,000 |
| Ranked rows (bars, funnels) | 20 rows | 200 | 2,000 |
| Grid (heatmap) | 7 x 24 | 50 x 100 | 200 x 500 |
| Histogram values | 10,000 | 100,000 | 1,000,000 |
| Query rows to the server | 10,000 | 100,000 | 1,000,000 |
| Dashboard | 12 tiles | 30 tiles | 100 tiles |

## Timing harness

```js
// .audit/perf/bench.mjs: node .audit/perf/bench.mjs > .audit/perf/results.tsv
import { performance } from "node:perf_hooks";

export function bench(name, size, fn, runs = 30) {
	for (let i = 0; i < 3; i++) fn(); // warm up
	const times = [];
	for (let i = 0; i < runs; i++) {
		const t = performance.now();
		fn();
		times.push(performance.now() - t);
	}
	times.sort((a, b) => a - b);
	const at = (q) => times[Math.min(times.length - 1, Math.floor(q * times.length))];
	console.log([name, size, at(0.5).toFixed(2), at(0.95).toFixed(2), runs].join("\t"));
}
```

Import from the package's built `dist` (or the tarball installed in a scratch app), never from
`src`. Generate data with a seeded generator so a rerun sees the same input.

## Profiles

```bash
node --cpu-prof --cpu-prof-dir=.audit/perf/prof .audit/perf/one-case.mjs
node .audit/perf/profile-top.mjs .audit/perf/prof/<file>.cpuprofile 15
```

Save this as `.audit/perf/profile-top.mjs`. It prints the top self-time frames with their
file, line and share of the run.

```js
// Print the top self-time frames of a V8 CPU profile.
// Usage: node .audit/perf/profile-top.mjs <file.cpuprofile> [count]
import { readFileSync } from "node:fs";

const [file, count = "15"] = process.argv.slice(2);
const profile = JSON.parse(readFileSync(file, "utf8"));
const self = new Map();
profile.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0)));
const total = [...self.values()].reduce((a, b) => a + b, 0);
const rows = profile.nodes
	.map((n) => ({
		ms: (self.get(n.id) ?? 0) / 1000,
		fn: n.callFrame.functionName || "(anonymous)",
		at: `${n.callFrame.url.split("/").pop()}:${n.callFrame.lineNumber + 1}`,
	}))
	.sort((a, b) => b.ms - a.ms)
	.slice(0, Number(count))
	.map((r) => ({ ...r, ms: r.ms.toFixed(1), share: `${((r.ms * 1000 * 100) / total).toFixed(1)}%` }));
console.table(rows);
```

## React render counts

Mount the component with `react-dom/client` under `happy-dom` or in a browser using the
[UX browser workflow](../../ux-benchmark/SKILL.md#browser), wrap it in `<Profiler id="x" onRender={(id, phase, actual) => log.push([phase, actual])}>`,
then dispatch pointer moves across N stops and one resize. Report renders and commit ms per step.

## Bundle

```bash
echo 'export { lineChart } from "<entry>";' > .audit/perf/entry-line.mjs
npx esbuild .audit/perf/entry-line.mjs --bundle --minify --format=esm --external:react --external:react-dom --outfile=.audit/perf/out/line.js
gzip -9 -c .audit/perf/out/line.js | wc -c
```

`pnpm bench:bundle` reports the repo's own entries; use it as a cross-check.

## Dashboard first paint and resize

Lay out 12 tiles of mixed kinds at realistic sizes in one process: time the cold first layout
and render of all 12, then the cost of one resize step (every tile at a new width). Repeat 30
times for median and p95. In the browser, confirm with `performance.measure` around a forced
resize.
