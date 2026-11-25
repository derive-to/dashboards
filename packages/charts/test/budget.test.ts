import { describe, expect, it, vi } from "vitest";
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
// of a value the chart is given is a unit of work, counted by a proxy over the data. A swarm's
// work is its piles' more than its data's: each dot is compared with the dots piled near it, so
// every read of a dot a pile is given is counted too, and so is every read of a dot as the
// points are put in their groups' rows. The work a chart must not do at all
// (writing every stop's value to draw it) is held by a count too, in `laws/lazy.laws.test.ts`.

vi.mock("../src/kinds/swarm-data", async (original) => {
	const real = await original<typeof import("../src/kinds/swarm-data")>();
	type All = Parameters<typeof real.rowsOf>[0];
	return {
		...real,
		cleaned: (points: Parameters<typeof real.cleaned>[0]) => counted(real.cleaned(points), "kept"),
		rowsOf: (all: All, ungrouped: string) => real.rowsOf(counted(all, "rows"), ungrouped),
	};
});

vi.mock("../src/kinds/stack-split", async (original) => {
	const real = await original<typeof import("../src/kinds/stack-split")>();
	type Args = Parameters<typeof real.splitOf>;
	return {
		...real,
		splitOf: (data: Args[0], rule: Args[1]) => {
			const split = real.splitOf(data, rule);
			return {
				...split,
				bars: split.bars.map((bar) => ({ ...bar, cells: counted(bar.cells, "kept") })),
			};
		},
	};
});

vi.mock("../src/kinds/swarm-hand", async (original) => {
	const real = await original<typeof import("../src/kinds/swarm-hand")>();
	type Args = Parameters<typeof real.heldOf>;
	return {
		...real,
		heldOf: (row: Args[0], by: Args[1]) => {
			asked.add(by.count);
			return real.heldOf(row, by);
		},
	};
});

vi.mock("../src/kinds/swarm-pile", async (original) => {
	const real = await original<typeof import("../src/kinds/swarm-pile")>();
	type Dots = Parameters<typeof real.pile>[0];
	return {
		...real,
		pile: (dots: Dots) => real.pile(counted(dots, "piles")),
		pileHeight: (dots: Dots, most: number) => real.pileHeight(counted(dots, "piles"), most),
	};
});

const visits = measure("Visits");
const rate = measure("Churn rate", { percent: true, additive: false });
const env = { width: 640, height: 320, measure: tableMeasure };

/** How much more work ten times the data may take. */
const GROWTH = 20;

/**
 * Reads so far of the data's values, of the dots a swarm piles, and of the dots it puts in rows:
 * what a chart's work is counted in. A pile is laid out for a width, so only the data's reads
 * must stop at a resize.
 */
const reads = { data: 0, piles: 0, rows: 0, kept: 0 };

/** An array whose every element read is counted, as a read of the data or of a pile. */
const counted = <A extends readonly unknown[]>(values: A, of: keyof typeof reads = "data"): A =>
	new Proxy(values, {
		get(target, key, receiver) {
			if (typeof key === "string" && /^\d+$/u.test(key)) reads[of] += 1;
			return Reflect.get(target, key, receiver) as unknown;
		},
	});

/** How many points a dot stands for, each count a swarm's layout asked its handfuls for. */
const asked = new Set<number>();

/** A seeded stream of numbers from 0 to 1, the same on every run. */
function stream(seed: number): () => number {
	let s = seed;
	return () => {
		s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
		return s / 2_147_483_648;
	};
}

/** A seeded run of numbers, the same on every run. */
const numbers = (count: number, seed: number): number[] =>
	Array.from({ length: count }, stream(seed));

/**
 * Accounts' health scores, whole numbers out of 100, most of them high and a tail low, in four
 * plans, each with an MRR to size it by: rows that pile densely, many dots on one place.
 */
/** Scores with no sizes: a swarm drawn with no size measure is given none, as sizes with none to draw them by are refused. */
const unsized = (points: ReturnType<typeof scores>) =>
	points.map(({ size: _size, ...rest }) => rest);

function scores(count: number) {
	const next = stream(13);
	return Array.from({ length: count }, (_v, i) => ({
		key: `a${String(i)}`,
		label: `A${String(i)}`,
		value: Math.round(next() < 0.12 ? 8 + next() * 40 : 62 + (next() + next()) * 18),
		size: Math.round(Math.exp(4 + next() * 5)),
		group: `g${String(i % 4)}`,
	}));
}

/** How many of its data's values, and of its piles' and its rows' dots, a task reads. */
function work(task: () => unknown): number {
	reads.data = 0;
	reads.piles = 0;
	reads.rows = 0;
	task();
	return reads.data + reads.piles + reads.rows;
}

/** How many of the things a chart keeps across a resize (a stack's rows, a swarm's points) a task reads. */
function keptRead(task: () => unknown): number {
	reads.kept = 0;
	task();
	return reads.kept;
}

/** How many of its data's values a task reads. */
function dataRead(task: () => unknown): number {
	reads.data = 0;
	task();
	return reads.data;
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

/** A stack of `count` rows of eight parts, every read of its rows, parts and values counted. */
const stackRows = (count: number) => ({
	rows: counted(Array.from({ length: count }, (_r, r) => ({ key: `r${r}`, label: `Row ${r}` }))),
	parts: counted(Array.from({ length: 8 }, (_p, p) => ({ key: `p${p}`, label: `Part ${p}` }))),
	values: counted(
		Array.from({ length: count }, (_r, r) =>
			counted(numbers(8, r + 1).map((v) => Math.round(v * 1000))),
		),
	),
});

/** A flow of `count` links from a start through forty nodes, every read of its links counted. */
const flowOf = (count: number) => ({
	links: counted(
		numbers(count, 6).map((v, i) => ({
			from: i % 3 === 0 ? "start" : `n${String(i % 40)}`,
			to: `m${String(i)}`,
			value: Math.round(v * 1000),
		})),
	),
});

/**
 * A stack of a measure that does not add up, a rate, with `count` parts the host calls Other:
 * none can fold into one, so each is drawn side by side and named in the legend. Each text the
 * chart measures to lay it out is counted as work, as each value it reads is.
 */
const rateOthers = (count: number) => {
	const given = [
		...Array.from({ length: 4 }, (_p, p) => ({ key: `p${p}`, label: `Plan ${p}` })),
		...Array.from({ length: count }, (_p, p) => ({
			key: `o${p}`,
			label: `Other ${p}`,
			other: true,
		})),
	];
	return {
		rows: Array.from({ length: 12 }, (_r, r) => ({ key: `r${r}`, label: `Month ${r}` })),
		parts: given,
		values: Array.from({ length: 12 }, (_r, r) => counted(numbers(given.length, r + 1))),
	};
};

/** The room to draw in, every text measured counted as a read. */
const measuring = {
	...env,
	measure: (text: string, font: Parameters<typeof tableMeasure>[1]) => {
		reads.data += 1;
		return tableMeasure(text, font);
	},
};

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
	["stack, rows", (n) => ready(stackRows(n), (d) => stackChart(d, { measure: visits }, env)), 200],
	[
		"stack of a rate, host Others side by side",
		(n) => ready(rateOthers(n), (d) => stackChart(d, { measure: rate }, measuring)),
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
	[
		"swarm, points in a group for every ten",
		(n) =>
			ready(
				counted(
					numbers(n, 14).map((v, i) => ({
						key: `p${i}`,
						label: `P${i}`,
						value: Math.round(v * 1000),
						group: `g${i % (n / 10)}`,
					})),
				),
				(p) => swarmChart(p, { measure: visits }, env),
			),
		2000,
	],
	[
		"swarm, whole-number scores",
		(n) => ready(counted(unsized(scores(n))), (p) => swarmChart(p, { measure: visits }, env)),
		2000,
	],
	[
		"swarm, whole-number scores sized",
		(n) => ready(counted(scores(n)), (p) => swarmChart(p, { measure: visits, size: visits }, env)),
		2000,
	],
	["heatmap, rows", (n) => ready(grid(n, 500), (g) => gridChart(g, { measure: visits }, env)), 20],
	["treemap, rows", (n) => ready(parts(n), (r) => treemapChart(r, { measure: visits }, env)), 2000],
	["parts, rows", (n) => ready(parts(n), (r) => partsChart(r, { measure: visits }, env)), 2000],
	["flow, links", (n) => ready(flowOf(n), (d) => flowChart(d, { measure: visits }, env)), 2000],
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
// checked and cleaned, its values sorted, its buckets' names, a whole's parts folded, a swarm's
// rows) is worked out once a table or a list. The data is read again only to see that it holds
// what it held when that was worked out (a list changed in place is read again): each value
// once, by the check of its shape, and what was read of it is kept by the data as checked, so
// no more than reading it once.
const atWidth = (width: number) => ({ ...env, width });

/** A chart of some data, the data made when the case runs, drawn at any width. */
const atWidths =
	<T>(data: () => T, draw: (data: T, at: typeof env) => Scene) =>
	() => {
		const made = data();
		return { data: made, draw: (width: number) => draw(made, atWidth(width)) };
	};
const RESIZED: [name: string, make: () => { data: unknown; draw: (width: number) => Scene }][] = [
	[
		"line",
		atWidths(
			() => days(6, 365),
			(t, at) => lineChart(t, {}, at),
		),
	],
	[
		"area",
		atWidths(
			() => days(6, 365),
			(t, at) => areaChart(t, {}, at),
		),
	],
	[
		"columns",
		atWidths(
			() => days(6, 365),
			(t, at) => columnChart(t, {}, at),
		),
	],
	[
		"histogram",
		atWidths(
			() => counted(numbers(10_000, 9).map((x) => x * 1000)),
			(v, at) => histogramChart(v, { measure: visits }, at),
		),
	],
	[
		"parts",
		atWidths(
			() => parts(2000),
			(r, at) => partsChart(r, { measure: visits }, at),
		),
	],
	[
		"treemap",
		atWidths(
			() => parts(2000),
			(r, at) => treemapChart(r, { measure: visits }, at),
		),
	],
	[
		"stack",
		atWidths(
			() => stackRows(200),
			(d, at) => stackChart(d, { measure: visits }, at),
		),
	],
	[
		"flow",
		atWidths(
			() => flowOf(2000),
			(d, at) => flowChart(d, { measure: visits }, at),
		),
	],
	[
		"swarm",
		atWidths(
			() => counted(unsized(scores(2400))),
			(p, at) => swarmChart(p, { measure: visits }, at),
		),
	],
	[
		"swarm, sized",
		atWidths(
			() => counted(scores(2400)),
			(p, at) => swarmChart(p, { measure: visits, size: visits }, at),
		),
	],
];

describe("benchmark guards: a chart drawn again at a new width reads its data once, only to see it is unchanged", () => {
	it.each(RESIZED)("%s", (_name, make) => {
		const { data, draw } = make();
		const whole = dataRead(() => JSON.stringify(data));
		expect(dataRead(() => draw(600))).toBeGreaterThan(whole);
		expect(dataRead(() => draw(640))).toBeLessThanOrEqual(whole);
	});
});

// What a chart says that hangs on no size (a stack's parts summed over every row, a swarm's
// median and its lowest and highest points) is worked out once a list too: drawn again at a new
// width, a chart reads fewer of the values it keeps (a stack's rows' cells, a swarm's points)
// than it has rows or points, only those of what it draws.
const KEPT: [name: string, make: () => { draw: (width: number) => Scene }, count: number][] = [
	[
		"stack",
		atWidths(
			() => stackRows(2000),
			(d, at) => stackChart(d, { measure: visits }, at),
		),
		2000,
	],
	[
		"swarm",
		atWidths(
			() => unsized(scores(2400)),
			(p, at) => swarmChart(p, { measure: visits }, at),
		),
		2400,
	],
];

describe("benchmark guards: a chart drawn again at a new width works out none of its words again", () => {
	it.each(KEPT)("%s", (_name, make, count) => {
		const { draw } = make();
		expect(keptRead(() => draw(600))).toBeGreaterThan(0);
		expect(keptRead(() => draw(640))).toBeLessThan(count);
	});
});

// A swarm too crowded for a dot a point tries handfuls of 2, 5, 10, 20 points and so on, and
// takes the first that fits. Drawn again at a new width, it starts from the count the last
// width took, steps down once to see the one under it still does not fit, and takes it: a
// resize builds a count or two of handfuls, not every count from the smallest again.

describe("benchmark guards: a swarm drawn again at a new width tries a count or two of handfuls", () => {
	it("ten thousand scores, twenty to a dot", () => {
		const points = unsized(scores(10_000));
		const draw = (width: number) => swarmChart(points, { measure: visits }, { ...env, width });
		draw(640);
		asked.clear();
		expect(draw(600).summary).toContain("each dot stands for 20");
		expect([...asked].filter((count) => count > 1)).toEqual([20, 10]);
	});
});
