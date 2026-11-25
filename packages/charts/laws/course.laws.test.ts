import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type CourseOptions,
	courseChart,
	type Env,
	measure,
	pairKey,
	type Scene,
	type Series,
	SURFACE,
	type TimeTable,
	tableMeasure,
	timeBuckets,
} from "../src/index";
import { anySlots, envs, measures, settled, settledTable, tables, values } from "./arbitraries";
import { owed as drawnOwes, reach } from "./drawn";
import { columnsOwed } from "./merged";
import { flat, of, pastHeader, stopsOf } from "./scene";
import { LEAST, offPaths, offScale, PATH_SLACK, runsOf, strays } from "./scene-data";
import { type Drawn, outside, sceneLaws } from "./scene-laws";

/**
 * A course is the small trend beside a headline number: one series over time, drawn alone in
 * whatever box it is given, with no header, no axis and no words in the picture. It keeps every
 * law of a chart, and these of its own, for any values (below zero, zero, huge, tiny, missing,
 * one bucket, a thousand) at any size from a pixel to a wide tile:
 *
 * 1. every node lies inside its box;
 * 2. columns stand on zero, whichever way their values go, and equal values are equally tall;
 * 3. a line never leaves its plot, its end dot is whole inside the box, its values sit on one
 *    scale on the line, and equal values draw a level line;
 * 4. the bucket still running is drawn as running (the lighter column, the dotted last step,
 *    the hollow end), and no other bucket is;
 * 5. no value, no mark: the marks and what a pointer finds are exactly the buckets with a value;
 * 6. nothing but the course: no text, no axis, no grid;
 * 7. under the least plot it draws nothing and still says what it is;
 * 8. its summary names the first and last bucket with a value and those values as the measure
 *    writes them, and the highest and lowest when they read apart.
 *
 * A first bucket the data starts part of the way into is not the course's: a part of a week
 * reads as a fall, and a course has no room to say it is a part. So the course owes the table's
 * first series over its other buckets.
 */

/** The least side a plot may have and hold marks worth reading: the house's number, stated here. */
const LEAST_PLOT = 24;
/** How far two places may differ and be one: far under anything a picture shows. */
const SAME = 1e-6;

/** The table as the course owes it: its first series alone, without a first bucket the data starts part way into, nothing unfinite. */
function owedOf(table: TimeTable | undefined): TimeTable | undefined {
	const [first] = table?.series ?? [];
	if (table === undefined || first === undefined) return undefined;
	const from = table.x.buckets[0]?.partial === "start" ? 1 : 0;
	const { titles } = table.x;
	const { previous: _previous, texts, ...series } = first;
	return {
		x: {
			...table.x,
			buckets: table.x.buckets.slice(from),
			...(titles === undefined ? {} : { titles: titles.slice(from) }),
		},
		series: [
			{
				...series,
				values: series.values.slice(from).map((v) => settled(v)),
				...(texts === undefined ? {} : { texts: texts.slice(from) }),
			},
		],
	};
}

/** The one series a course owes, with its buckets; none for no table. */
function seriesOf(table: TimeTable | undefined): { series: Series; table: TimeTable } | undefined {
	const owed = owedOf(table);
	const [series] = owed?.series ?? [];
	return owed === undefined || series === undefined ? undefined : { series, table: owed };
}

/** The places of the buckets a course owes a value at. */
const valuedAt = (table: TimeTable | undefined) =>
	(seriesOf(table)?.series.values ?? []).flatMap((v, i) => (v === null ? [] : [i]));

/** The shape a course owes: as asked, else columns for values that add up and a line for the rest. */
const shapeOwed = (table: TimeTable | undefined, options: CourseOptions) =>
	options.shape ?? (table?.series[0]?.measure.additive === false ? "line" : "columns");

/** Any size from a pixel to a wide tile's course. */
const sizes: fc.Arbitrary<Env> = fc
	.record({ width: fc.integer({ min: 1, max: 400 }), height: fc.integer({ min: 1, max: 120 }) })
	.map((size) => ({ ...size, measure: tableMeasure, locale: "en-US" }));

/** A thousand days or fewer, the last running or not: more buckets than a course has pixels. */
const longTables: fc.Arbitrary<TimeTable> = fc
	.record({
		count: fc.integer({ min: 200, max: 1000 }),
		running: fc.boolean(),
		measure: measures,
		values: fc.array(values, { minLength: 1000, maxLength: 1000 }),
	})
	.map((given) => ({
		x: timeBuckets("2024-01-01", { grain: "day", count: given.count, running: given.running }),
		series: [
			{
				key: "s0",
				label: "Days",
				measure: given.measure,
				values: given.values.slice(0, given.count),
			},
		],
	}));

const courses = fc.record({
	table: fc.option(
		fc.oneof({ weight: 5, arbitrary: tables }, { weight: 1, arbitrary: longTables }),
		{ nil: undefined },
	),
	env: fc.oneof(sizes, envs),
	options: fc.record(
		{ shape: fc.constantFrom("columns" as const, "line" as const), slot: anySlots },
		{ requiredKeys: [] },
	),
});

/** Courses of each shape, drawn in a course's box. */
const shaped = (shape: "columns" | "line") =>
	courses.map((given) => ({ ...given, env: given.env, options: { ...given.options, shape } }));

const drawOf = ({
	table,
	options,
	env,
}: {
	table?: TimeTable | undefined;
	options: CourseOptions;
	env: Env;
}) => courseChart(table, options, env);

/** The bucket a stop stands for, by its key. */
const stopAt = (scene: Scene, label: string) => stopsOf(scene).find((stop) => stop.key === label);

/** Every bar that does not stand on the zero line every other bar stands on, every pair of equal values of unequal heights, and every bar not as long as its value from zero. */
function offZero(scene: Scene, table: TimeTable | undefined): string[] {
	const owed = seriesOf(table);
	if (owed === undefined) return [];
	const merged = columnsOwed(owed.table, scene, false);
	const valued = new Map(
		merged.x.buckets.map((b, i) => [
			pairKey(owed.series.key, b.label),
			merged.series[0]?.values[i] ?? null,
		]),
	);
	const bars = of(scene, "bar", "rect").map((bar) => ({
		bar,
		value: valued.get(bar.key ?? "") ?? null,
	}));
	const bases = bars.map(({ bar, value }) => ((value ?? 0) >= 0 ? bar.y + bar.height : bar.y));
	const unvalued = bars
		.filter(({ value }) => value === null)
		.map(({ bar }) => `${String(bar.key)} stands for no value`);
	const apart = bases.some((base) => Math.abs(base - (bases[0] ?? base)) > SAME)
		? ["bars stand on different lines"]
		: [];
	const unequal = bars.flatMap(({ bar, value }) =>
		bars.some((other) => other.value === value && Math.abs(other.bar.height - bar.height) > SAME)
			? [`${String(bar.key)} is not as tall as another of its value`]
			: [],
	);
	// Each column as long as its value from zero, on one scale: a base cut short fails here.
	const lengths = offScale(
		bars.map(({ bar, value }) => ({
			key: bar.key,
			at: (value ?? 0) >= 0 ? bar.height : -bar.height,
		})),
		drawnOwes(
			scene,
			[...valued].flatMap(([key, value]) => (value === null ? [] : [{ key, value }])),
		),
		{ zero: 0, least: LEAST },
	);
	return [...unvalued, ...apart, ...unequal, ...lengths];
}

/** A line's paths and dots, as drawn. */
function lineOf(scene: Scene) {
	const ds = of(scene, "line", "path").map((path) => path.d);
	const dots = flat(scene.nodes).flatMap((n) =>
		n.kind === "circle" ? [{ x: n.cx, y: n.cy }] : [],
	);
	return { ds, dots, vertices: ds.flatMap((d) => runsOf(d).flatMap((run) => run.vertices)) };
}

/**
 * What is wrong between a line and its values: a point outside its plot; values off one scale
 * (higher values higher, equal steps equal); a point of the line no value owes; and, where the
 * line has the room to pass through every value (two pixels a bucket), a value it misses.
 */
function lineOff(scene: Scene, table: TimeTable | undefined): string[] {
	const owed = seriesOf(table);
	if (owed === undefined || pastHeader(scene).length === 0) return [];
	const { ds, dots, vertices } = lineOf(scene);
	const { plot } = scene;
	const out = [...vertices, ...dots].filter(
		(p) =>
			p.x < plot.x - SAME ||
			p.x > plot.x + plot.width + SAME ||
			p.y < plot.y - SAME ||
			p.y > plot.y + plot.height + SAME,
	);
	const items = stopsOf(scene).flatMap((stop) => stop.items.map((item) => ({ stop, item })));
	const data = owed.table.x.buckets.flatMap((b, i) => {
		const value = owed.series.values[i] ?? null;
		return value === null ? [] : [{ key: b.label, value }];
	});
	const roomy = owed.table.x.buckets.length * 2 <= plot.width;
	return [
		...out.map((p) => `${String(p.x)}, ${String(p.y)} is outside the plot`),
		...offScale(
			items.map(({ stop, item }) => ({ key: stop.key, at: -item.y })),
			data,
			{
				span: reach(
					data.map((d) => d.value),
					{ zero: false },
				),
			},
		),
		...strays(
			ds,
			items.map(({ item }) => item),
			"straight",
		).map((p) => `the line strays to ${String(p.x)}, ${String(p.y)}`),
		...(roomy
			? offPaths(
					items.map(({ item }) => item),
					{ ds, dots },
				)
			: []
		).map((p) => `no line through ${String(p.x)}, ${String(p.y)}`),
	];
}

/** Whether a bucket is still running: its period not over when the data ends. */
const runs = (table: TimeTable, i: number) => {
	const partial = table.x.buckets[i]?.partial;
	return partial === "end" || partial === "both";
};

/** Every column drawn as running that is not the running bucket's column, and the running bucket's column drawn as whole. */
function columnsRunning(scene: Scene, table: TimeTable | undefined): string[] {
	const owed = seriesOf(table);
	if (owed === undefined) return [];
	const merged = columnsOwed(owed.table, scene, false);
	const last = merged.x.buckets.at(-1);
	const open = runs(owed.table, owed.table.x.buckets.length - 1);
	const runningKey = last === undefined || !open ? undefined : pairKey(owed.series.key, last.label);
	return of(scene, "bar", "rect").flatMap((bar) => {
		const faint = bar.opacity !== undefined && bar.opacity < 1;
		const owedFaint = bar.key === runningKey;
		return faint === owedFaint
			? []
			: [`${String(bar.key)} is ${faint ? "" : "not "}drawn as running`];
	});
}

/** The last two buckets with a value, where a pointer finds them, and whether the last is still running. */
function endOf(scene: Scene, owed: { table: TimeTable }, at: readonly number[]) {
	const { buckets } = owed.table.x;
	const xOf = (i: number | undefined) =>
		i === undefined ? undefined : stopAt(scene, buckets[i]?.label ?? "")?.x;
	const [before, last] = [at.at(-2), at.at(-1)];
	const open = last !== undefined && runs(owed.table, last);
	// The step into the running bucket is owed when the bucket before it has a value and adjoins it.
	const adjoins =
		last !== undefined && before === last - 1 && buckets[before]?.to === buckets[last]?.from;
	return { open, adjoins, xs: [xOf(before), xOf(last)] };
}

/** Whether a place across is one of some places, within a path's rounding. */
const nearOne = (x: number, xs: readonly (number | undefined)[]) =>
	xs.some((to) => to !== undefined && Math.abs(x - to) <= PATH_SLACK);

/** Every dotted step that is not the last one into the running bucket, the end drawn hollow or not wrongly, and a running last step not drawn dotted. */
function lineRunning(scene: Scene, table: TimeTable | undefined): string[] {
	const owed = seriesOf(table);
	if (owed === undefined || pastHeader(scene).length === 0) return [];
	const { open, adjoins, xs } = endOf(scene, owed, valuedAt(table));
	const dotted = of(scene, "line", "path").filter((path) => path.dash !== undefined);
	const stray = dotted
		.flatMap((path) => runsOf(path.d).flatMap((run) => run.vertices))
		.filter((p) => !(open && nearOne(p.x, xs)))
		.map((p) => `a dotted step at ${String(p.x)}`);
	const missing = open && adjoins && dotted.length === 0 ? ["the running step is not dotted"] : [];
	const ends = of(scene, "end", "circle");
	const hollow = ends.filter((end) => end.fill === SURFACE).length;
	const ending = ends.length === 1 && hollow === Number(open) ? [] : [`${String(hollow)} hollow`];
	return [...stray, ...missing, ...ending];
}

/** The buckets a scene draws a mark for, by label: a bar's column, or a stop's item. */
function markedOf(scene: Scene, table: TimeTable | undefined, shape: "columns" | "line"): string[] {
	const owed = seriesOf(table);
	if (owed === undefined) return [];
	if (shape === "line")
		return stopsOf(scene).flatMap((stop) => (stop.items.length > 0 ? [stop.key] : []));
	return of(scene, "bar", "rect").map((bar) => bar.key ?? "");
}

/** The buckets owed a mark, by label: those with a value, or the columns that hold one. */
function owedMarks(
	scene: Scene,
	table: TimeTable | undefined,
	shape: "columns" | "line",
): string[] {
	const owed = seriesOf(table);
	if (owed === undefined || pastHeader(scene).length === 0) return [];
	if (shape === "line") return valuedAt(table).map((i) => owed.table.x.buckets[i]?.label ?? "");
	const merged = columnsOwed(owed.table, scene, false);
	return merged.x.buckets.flatMap((b, i) =>
		(merged.series[0]?.values[i] ?? null) === null ? [] : [pairKey(owed.series.key, b.label)],
	);
}

/** The labels of the stops that hold a value, and of the buckets that have one. */
const stopsValued = (scene: Scene) =>
	stopsOf(scene).flatMap((stop) => (stop.items.length > 0 ? [stop.key] : []));

/** What a course may draw: no text, and nothing of a frame. */
const FRAME = new Set([
	"header",
	"legend",
	"more",
	"grid",
	"tick",
	"zero",
	"axis-name",
	"reference",
	"event",
	"guide",
]);

/** Every node of a course that is a text or a part of a frame. */
const framed = (scene: Scene) =>
	flat(scene.nodes).flatMap((n) =>
		n.kind === "text" || FRAME.has(n.part ?? "") ? [`${n.kind} ${n.part ?? ""}`] : [],
	);

/** A summary with what it says of columns that are averages left out: what turns on the room. */
const unmerged = (summary: string) => summary.replace(/ Merged: [^.]*\./u, "");

/** A value as the course's summary writes it: the host's own words when it gives some, else the measure's. */
function writtenAt(series: Series, i: number): string {
	const value = series.values[i] ?? null;
	const own = series.texts?.[i];
	return own !== undefined && own !== "" ? own : series.measure.text(value ?? 0);
}

/** What the summary owes of the course: its first and last valued buckets and values, and its highest and lowest when they read apart. */
function summaryOwed(
	scene: Scene,
	table: TimeTable | undefined,
): { says: string[]; not: string[] } {
	const owed = seriesOf(table);
	const at = valuedAt(table);
	if (owed === undefined || at.length === 0) return { says: [], not: [] };
	const { series } = owed;
	const titleAt = (i: number) => stopAt(scene, owed.table.x.buckets[i]?.label ?? "")?.title ?? "";
	const ends = [at[0] ?? 0, at.at(-1) ?? 0].flatMap((i) => [titleAt(i), writtenAt(series, i)]);
	const named = (word: string, sign: number) => {
		const ranked = at.toSorted(
			(a, b) => sign * ((series.values[b] ?? 0) - (series.values[a] ?? 0)),
		);
		const [top, next] = ranked;
		const text = (i: number | undefined) => series.measure.text(series.values[i ?? -1] ?? 0);
		const apart = top !== undefined && next !== undefined && text(top) !== text(next);
		return apart
			? { says: [`${word}: ${titleAt(top)}, ${writtenAt(series, top)}`], not: [] }
			: { says: [], not: [`${word}:`] };
	};
	const high = named("Highest", 1);
	const low = named("Lowest", -1);
	return { says: [...ends, ...high.says, ...low.says], not: [...high.not, ...low.not] };
}

describe("a course", () => {
	sceneLaws(
		courses.map(
			(given): Drawn => ({
				env: given.env,
				draw: () => drawOf(given),
				settled: () =>
					courseChart(
						given.table === undefined ? undefined : settledTable(given.table),
						given.options,
						given.env,
					),
				some: valuedAt(given.table).length > 0,
			}),
		),
	);

	it("1. lies whole inside its box, at any size from a pixel to a wide tile, for any values", () => {
		fc.assert(
			fc.property(courses, sizes, (given, env) => {
				expect(outside(drawOf({ ...given, env }), env)).toEqual([]);
			}),
		);
	});

	it("2. stands its columns on zero, whichever way their values go, equal values equally tall", () => {
		fc.assert(
			fc.property(shaped("columns"), (given) => {
				expect(offZero(drawOf(given), given.table)).toEqual([]);
			}),
		);
	});

	// Found by the law above on CI (seed -943232215): two days a column, one of them the least
	// number under zero a float holds. Half of it is too small for a float, so an average added
	// up from halves came to nothing and read as standing over zero, where the column is drawn
	// under it, as its average is.
	it("2. stands a column on the side of zero its average is on, when that average is too small for a float", () => {
		const days = Array.from({ length: 200 }, (_value, day) => (day === 4 ? -5e-324 : 0));
		const table: TimeTable = {
			x: timeBuckets("2024-01-01", { grain: "day", count: days.length }),
			series: [{ key: "s0", label: "Days", measure: measure("Value", {}), values: days }],
		};
		const env = { width: 139, height: 80, measure: tableMeasure, locale: "en-US" };
		const scene = courseChart(table, { shape: "columns" }, env);
		expect(scene.plot.width).toBeLessThan(days.length);
		expect(offZero(scene, table)).toEqual([]);
	});

	// Found by the law above on CI (seed 1558019732): three days a column, 0, 0 and −5e−324. Each
	// share of the average was too small for a float, so it came to nothing and the column stood
	// over zero, where its average is under it.
	it("2. stands a column of three days on the side of zero its average is on", () => {
		const days = Array.from({ length: 876 }, (_value, day) => (day === 2 ? -5e-324 : 0));
		const table: TimeTable = {
			x: timeBuckets("2024-01-01", { grain: "day", count: days.length }),
			series: [{ key: "s0", label: "Days", measure: measure("Value", {}), values: days }],
		};
		const env = { width: 406, height: 80, measure: tableMeasure, locale: "en-US" };
		expect(offZero(courseChart(table, { shape: "columns" }, env), table)).toEqual([]);
	});

	// Found by the law above on CI (seed 944562908): four days a column, the last of them a day
	// with no value, then 2, −6 and 4, which average nothing. The law added up a third of each
	// and came to a hair under nothing, so it took the column to hang under zero, where it
	// stands on it.
	it("2. stands a column whose days add up to nothing on the line the others stand on", () => {
		const days = [...Array.from({ length: 696 }, () => 0), null, 2, -6, 4];
		const table: TimeTable = {
			x: timeBuckets("2024-01-01", { grain: "day", count: days.length }),
			series: [{ key: "s0", label: "Days", measure: measure("Value", {}), values: days }],
		};
		const env = { width: 244, height: 80, measure: tableMeasure, locale: "en-US" };
		expect(offZero(courseChart(table, { shape: "columns" }, env), table)).toEqual([]);
	});

	it("3. keeps its line in its plot and its end whole in the box, its values on one scale on the line", () => {
		fc.assert(
			fc.property(shaped("line"), (given) => {
				const scene = drawOf(given);
				expect(lineOff(scene, given.table)).toEqual([]);
				expect(outside(scene, given.env)).toEqual([]);
			}),
		);
	});

	it("3. draws equal values as a level line", () => {
		fc.assert(
			fc.property(
				shaped("line"),
				fc.double({ min: -1e9, max: 1e9, noNaN: true }),
				(given, level) => {
					const table = given.table === undefined ? undefined : levelled(given.table, level);
					const { vertices, dots } = lineOf(drawOf({ ...given, table }));
					expect(spreadOf([...vertices, ...dots].map((p) => p.y))).toBeLessThanOrEqual(PATH_SLACK);
				},
			),
		);
	});

	it("4. draws the bucket still running as running, and no other bucket", () => {
		fc.assert(
			fc.property(courses, (given) => {
				const columns = { ...given, options: { ...given.options, shape: "columns" as const } };
				const line = { ...given, options: { ...given.options, shape: "line" as const } };
				expect(columnsRunning(drawOf(columns), given.table)).toEqual([]);
				expect(lineRunning(drawOf(line), given.table)).toEqual([]);
			}),
		);
	});

	it("5. marks, and gives a pointer, exactly the buckets with a value", () => {
		fc.assert(
			fc.property(courses, (given) => {
				const shape = shapeOwed(given.table, given.options);
				const scene = drawOf(given);
				const owed = seriesOf(given.table);
				const labels = valuedAt(given.table).map((i) => owed?.table.x.buckets[i]?.label ?? "");
				expect(markedOf(scene, given.table, shape).toSorted()).toEqual(
					owedMarks(scene, given.table, shape).toSorted(),
				);
				expect(stopsValued(scene)).toEqual(pastHeader(scene).length === 0 ? [] : labels);
			}),
		);
	});

	it("6. draws nothing but the course: no text, no axis, no grid", () => {
		fc.assert(
			fc.property(courses, (given) => {
				expect(framed(drawOf(given))).toEqual([]);
			}),
		);
	});

	it("7. under the least plot draws no mark, and says what it would show", () => {
		const small = fc
			.record({
				width: fc.integer({ min: 1, max: 400 }),
				height: fc.integer({ min: 1, max: LEAST_PLOT - 1 }),
			})
			.chain((size) => fc.constantFrom(size, { width: size.height, height: size.width }))
			.map((size) => ({ ...size, measure: tableMeasure, locale: "en-US" }));
		fc.assert(
			fc.property(courses, small, (given, env) => {
				const scene = drawOf({ ...given, env });
				const roomy = drawOf({ ...given, env: { ...env, width: 400, height: 120 } });
				expect(pastHeader(scene)).toEqual([]);
				expect(scene.summary).toBe(unmerged(roomy.summary));
			}),
		);
	});

	it("7. at the least plot or more, draws its course when it has a value", () => {
		const room = fc
			.record({
				width: fc.integer({ min: LEAST_PLOT, max: 400 }),
				height: fc.integer({ min: LEAST_PLOT, max: 120 }),
			})
			.map((size) => ({ ...size, measure: tableMeasure, locale: "en-US" }));
		fc.assert(
			fc.property(courses, room, (given, env) => {
				fc.pre(valuedAt(given.table).length > 0);
				expect(pastHeader(drawOf({ ...given, env })).length).toBeGreaterThan(0);
			}),
		);
	});

	it("8. names its first and last bucket and value, and its highest and lowest when they read apart", () => {
		fc.assert(
			fc.property(courses, (given) => {
				const scene = drawOf({ ...given, env: { ...given.env, width: 400, height: 120 } });
				const owed = summaryOwed(scene, given.table);
				expect(owed.says.filter((words) => !scene.summary.includes(words))).toEqual([]);
				expect(owed.not.filter((words) => scene.summary.includes(words))).toEqual([]);
			}),
		);
	});
});

/** How far apart some heights reach: none for no height. */
const spreadOf = (ys: readonly number[]) =>
	ys.length === 0 ? 0 : Math.max(...ys) - Math.min(...ys);

/** A table whose first series' every value is one level, where it has one. */
const levelled = (table: TimeTable, level: number): TimeTable => ({
	...table,
	series: table.series.map((s, i) =>
		i === 0 ? { ...s, values: s.values.map((v) => (settled(v) === null ? null : level)) } : s,
	),
});
