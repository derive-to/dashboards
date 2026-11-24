import { describe, expect, it } from "vitest";
import {
	areaChart,
	columnChart,
	flowChart,
	type GridData,
	gridChart,
	histogramChart,
	lineChart,
	measure,
	multiplesChart,
	partsChart,
	type Scene,
	scatterChart,
	stackChart,
	swarmChart,
	type TimeTable,
	tableMeasure,
	timeBuckets,
	treemapChart,
	type Value,
} from "../src/index";

// Benchmark guards: the large charts the perf audit measured grow no faster than their data.
// Ten times the data may take at most about ten times the work (twenty, for a log factor): a
// change that makes a chart's cost grow with buckets × series, or with its values squared,
// fails here. The work is counted, not timed, so no load on the machine can blur it: every read
// of a value the chart is given is a unit of work, counted by a proxy over the data. The work a
// chart must not do at all (writing every stop's value to draw it) is held by a count too, in
// `laws/lazy.laws.test.ts`.

const visits = measure("Visits");
const env = { width: 640, height: 320, measure: tableMeasure };

/** How much more work ten times the data may take. */
const GROWTH = 20;

/** Reads of the data's values so far: what a chart's work is counted in. */
let reads = 0;

/** An array whose every element read is counted. */
const counted = <T>(values: T[]): T[] =>
	new Proxy(values, {
		get(target, key, receiver) {
			if (typeof key === "string" && /^\d+$/u.test(key)) reads += 1;
			return Reflect.get(target, key, receiver) as unknown;
		},
	});

/** A seeded run of numbers, the same on every run. */
function numbers(count: number, seed: number): number[] {
	let s = seed;
	return Array.from({ length: count }, () => {
		s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
		return s / 2_147_483_648;
	});
}

/** How many of its data's values a task reads. */
function work(task: () => unknown): number {
	reads = 0;
	task();
	return reads;
}

function days(series: number, count: number): TimeTable {
	const all = numbers(series * count, 3);
	return {
		x: timeBuckets("2024-01-01", { grain: "day", count }),
		series: Array.from({ length: series }, (_s, s) => ({
			key: `s${s}`,
			label: `Series ${s}`,
			measure: visits,
			values: counted(all.slice(s * count, (s + 1) * count).map((v) => Math.round(v * 1000))),
		})),
	};
}

function grid(rows: number, columns: number): GridData<Value> {
	const all = numbers(rows * columns, 5);
	return {
		rows: Array.from({ length: rows }, (_r, r) => ({ key: `r${r}`, label: `Row ${r}` })),
		columns: Array.from({ length: columns }, (_c, c) => ({ key: `c${c}`, label: `C${c}` })),
		values: Array.from({ length: rows }, (_r, r) =>
			counted(all.slice(r * columns, (r + 1) * columns).map((v) => Math.round(v * 1000))),
		),
	};
}

/** Parts of a whole, each with a value, every read counted. */
const parts = (count: number) =>
	counted(
		numbers(count, 8).map((v, i) => ({
			key: `p${i}`,
			label: `Part ${i}`,
			value: Math.round(v * 1000),
		})),
	);

/** A chart ready to draw, its data made once, outside the time taken. */
const ready =
	<T>(data: T, draw: (data: T) => Scene) =>
	() =>
		draw(data);

/** Each case: a chart of data of some size `n`, ready to draw. */
const CASES: [name: string, at: (n: number) => () => Scene, n: number][] = [
	["line, buckets", (n) => ready(days(12, n), (t) => lineChart(t, {}, env)), 400],
	["multiples, buckets", (n) => ready(days(12, n), (t) => multiplesChart(t, {}, env)), 400],
	["area, buckets", (n) => ready(days(12, n), (t) => areaChart(t, {}, env)), 400],
	["columns, buckets", (n) => ready(days(12, n), (t) => columnChart(t, {}, env)), 400],
	[
		"scatter, points",
		(n) =>
			ready(
				counted(numbers(n, 4).map((v, i) => ({ key: `p${i}`, label: `P${i}`, x: v, y: i % 97 }))),
				(p) => scatterChart(p, { x: visits, y: visits }, env),
			),
		2000,
	],
	[
		"stack, rows",
		(n) =>
			ready(
				{
					rows: Array.from({ length: n }, (_r, r) => ({ key: `r${r}`, label: `Row ${r}` })),
					parts: Array.from({ length: 8 }, (_p, p) => ({ key: `p${p}`, label: `Part ${p}` })),
					values: Array.from({ length: n }, (_r, r) =>
						counted(numbers(8, r + 1).map((v) => Math.round(v * 1000))),
					),
				},
				(d) => stackChart(d, { measure: visits }, env),
			),
		200,
	],
	[
		"swarm, points",
		(n) =>
			ready(
				counted(
					numbers(n, 12).map((v, i) => ({
						key: `p${i}`,
						label: `P${i}`,
						value: Math.round(v * 1000),
						group: `g${i % 4}`,
					})),
				),
				(p) => swarmChart(p, { measure: visits }, env),
			),
		2000,
	],
	["heatmap, rows", (n) => ready(grid(n, 500), (g) => gridChart(g, { measure: visits }, env)), 20],
	["treemap, rows", (n) => ready(parts(n), (r) => treemapChart(r, { measure: visits }, env)), 2000],
	["parts, rows", (n) => ready(parts(n), (r) => partsChart(r, { measure: visits }, env)), 2000],
	[
		"flow, links",
		(n) =>
			ready(
				counted(
					numbers(n, 6).map((v, i) => ({
						from: i % 3 === 0 ? "start" : `n${String(i % 40)}`,
						to: `m${String(i)}`,
						value: Math.round(v * 1000),
					})),
				),
				(links) => flowChart({ links }, { measure: visits }, env),
			),
		2000,
	],
	[
		"histogram, values",
		(n) =>
			ready(counted(numbers(n, 9).map((x) => x * 1000)), (v) =>
				histogramChart(v, { measure: visits }, env),
			),
		10_000,
	],
];

describe("benchmark guards: ten times the data takes at most about ten times the work", () => {
	it.each(CASES)("%s", (_name, at, n) => {
		const small = work(at(n));
		const large = work(at(n * 10));
		expect(small).toBeGreaterThan(0);
		expect(large).toBeLessThanOrEqual(GROWTH * small);
	});
});

// A resize draws a chart again at a new width: what does not change with the width (the data
// cleaned, its values sorted, its buckets' names) is worked out once a table or a list.
const atWidth = (width: number) => ({ ...env, width });
const RESIZED: [name: string, draw: () => (width: number) => Scene][] = [
	[
		"line",
		() =>
			(
				(t) => (w: number) =>
					lineChart(t, {}, atWidth(w))
			)(days(6, 365)),
	],
	[
		"area",
		() =>
			(
				(t) => (w: number) =>
					areaChart(t, {}, atWidth(w))
			)(days(6, 365)),
	],
	[
		"columns",
		() =>
			(
				(t) => (w: number) =>
					columnChart(t, {}, atWidth(w))
			)(days(6, 365)),
	],
	[
		"histogram",
		() =>
			(
				(v) => (w: number) =>
					histogramChart(v, { measure: visits }, atWidth(w))
			)(counted(numbers(10_000, 9).map((x) => x * 1000))),
	],
];

describe("benchmark guards: a chart drawn again at a new width reads its data no more", () => {
	it.each(RESIZED)("%s", (_name, make) => {
		const draw = make();
		expect(work(() => draw(600))).toBeGreaterThan(0);
		expect(work(() => draw(640))).toBe(0);
	});
});
