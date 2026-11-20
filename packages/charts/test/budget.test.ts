import { describe, expect, it } from "vitest";
import {
	type GridData,
	gridChart,
	histogramChart,
	lineChart,
	measure,
	multiplesChart,
	type Scene,
	type TimeTable,
	tableMeasure,
	timeBuckets,
} from "../src/index";

// Benchmark guards: the large charts the perf audit measured grow no faster than their data.
// Ten times the data may take at most about ten times as long (twenty, for noise and a log
// factor): a change that makes a chart's cost grow with buckets × series, or with its values
// squared, fails here. Comparing a chart to itself at two sizes holds on any machine. The work
// a chart must not do at all (writing every stop's value to draw it) is held by a count, in
// `laws/lazy.laws.test.ts`, which no timing can blur.

const visits = measure("Visits");
const env = { width: 640, height: 320, measure: tableMeasure };

/** How much longer ten times the data may take. */
const GROWTH = 20;

/** A seeded run of numbers, the same on every run. */
function numbers(count: number, seed: number): number[] {
	let s = seed;
	return Array.from({ length: count }, () => {
		s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
		return s / 2_147_483_648;
	});
}

/** The median time of some runs of a task, in milliseconds. */
function median(task: () => unknown, runs = 7): number {
	task();
	const times = Array.from({ length: runs }, () => {
		const start = performance.now();
		task();
		return performance.now() - start;
	}).toSorted((a, b) => a - b);
	return times[Math.floor(runs / 2)] ?? 0;
}

function days(series: number, count: number): TimeTable {
	const all = numbers(series * count, 3);
	return {
		x: timeBuckets("2024-01-01", { grain: "day", count }),
		series: Array.from({ length: series }, (_s, s) => ({
			key: `s${s}`,
			label: `Series ${s}`,
			measure: visits,
			values: all.slice(s * count, (s + 1) * count).map((v) => Math.round(v * 1000)),
		})),
	};
}

function grid(rows: number, columns: number): GridData {
	const all = numbers(rows * columns, 5);
	return {
		rows: Array.from({ length: rows }, (_r, r) => ({ key: `r${r}`, label: `Row ${r}` })),
		columns: Array.from({ length: columns }, (_c, c) => ({ key: `c${c}`, label: `C${c}` })),
		values: Array.from({ length: rows }, (_r, r) =>
			all.slice(r * columns, (r + 1) * columns).map((v) => Math.round(v * 1000)),
		),
	};
}

/** A chart ready to draw, its data made once, outside the time taken. */
const ready =
	<T>(data: T, draw: (data: T) => Scene) =>
	() =>
		draw(data);

/** Each case: a chart of data of some size `n`, ready to draw. */
const CASES: [name: string, at: (n: number) => () => Scene, n: number][] = [
	["line, buckets", (n) => ready(days(12, n), (t) => lineChart(t, {}, env)), 400],
	["multiples, buckets", (n) => ready(days(12, n), (t) => multiplesChart(t, {}, env)), 400],
	["heatmap, rows", (n) => ready(grid(n, 500), (g) => gridChart(g, { measure: visits }, env)), 20],
	[
		"histogram, values",
		(n) =>
			ready(
				numbers(n, 9).map((x) => x * 1000),
				(v) => histogramChart(v, { measure: visits }, env),
			),
		10_000,
	],
];

describe("benchmark guards: ten times the data takes at most about ten times as long", () => {
	it.each(CASES)("%s", (_name, at, n) => {
		const small = median(at(n));
		const large = median(at(n * 10));
		expect(large).toBeLessThanOrEqual(GROWTH * small);
	});
});
