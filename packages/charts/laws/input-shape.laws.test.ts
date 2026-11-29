import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	areaChart,
	barChart,
	ChartInputError,
	calendarChart,
	chordChart,
	columnChart,
	courseChart,
	densityChart,
	dumbbellChart,
	flowChart,
	funnelChart,
	gridChart,
	histogramChart,
	lineChart,
	loomChart,
	measure,
	multiplesChart,
	partsChart,
	progressChart,
	renderSvg,
	scatterChart,
	slopeChart,
	stackChart,
	statChart,
	swarmChart,
	tableMeasure,
	timeBuckets,
	treemapChart,
	waterfallChart,
} from "../src/index";

// Law: every public chart function draws or refuses. Give any of them a wrong shape anywhere (a
// list that is an object, a measure left out, a grain misspelt, a size of zero or NaN, a focus
// on a series that is not there, a grid's rows and values of different lengths) and it either
// draws a picture or throws a `ChartInputError` whose `field` names where the input went
// wrong; never a `TypeError` from deep inside, and never a picture of something it was not
// given. The shapes are generated: each entry's good input with one part of it, at any depth,
// replaced by anything.

/** Input is typed by what a caller means to send; this law sends what a JS caller can send. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the law's point: input the types forbid
const loosely = (given: unknown): never => given as never;

const env = { width: 480, height: 240, measure: tableMeasure };
const visits = measure("Visits", { additive: true });
const x = timeBuckets("2026-01-01", { grain: "month", count: 3 });
const series = (key: string) => ({ key, label: key, measure: visits, values: [1, 2, 3] });
const table = { x, series: [series("a"), series("b")] };
const rows = [
	{ key: "a", label: "A", value: 1, from: 1, to: 2, x: 1, y: 2, text: "one" },
	{ key: "b", label: "B", value: 2, from: 2, to: 1, x: 2, y: 1 },
];
/** Parts of a whole, with only a part's own keys: the newer kinds refuse any other. */
const cells = [
	{ key: "a", label: "A", value: 1, text: "one", slot: 1 },
	{ key: "b", label: "B", value: "2.5", color: "#123456", other: false },
];

/** One level, as the kinds of one axis take their `references`. */
const LEVEL = [{ value: 2, label: "Goal" }];

/** Each public entry, its three arguments given as plain data. */
const ENTRIES: Record<string, [(...args: never[]) => unknown, unknown, unknown]> = {
	line: [lineChart, table, { focus: ["a"], references: LEVEL }],
	area: [areaChart, table, { references: LEVEL }],
	column: [columnChart, table, { references: LEVEL }],
	multiples: [multiplesChart, table, { references: LEVEL }],
	stat: [statChart, table, { title: "T", measure: visits, value: 1 }],
	course: [courseChart, table, { shape: "line", slot: 1 }],
	bar: [barChart, rows, { measure: visits }],
	dumbbell: [dumbbellChart, rows, { measure: visits, fromLabel: "Then", toLabel: "Now" }],
	slope: [slopeChart, rows, { measure: visits, fromLabel: "Then", toLabel: "Now", focus: ["a"] }],
	funnel: [funnelChart, rows, { measure: visits }],
	waterfall: [waterfallChart, rows, { measure: visits }],
	histogram: [histogramChart, [1, 2, 3], { measure: visits, references: LEVEL }],
	scatter: [scatterChart, rows, { x: visits, y: visits, references: { x: LEVEL } }],
	treemap: [treemapChart, cells, { measure: visits, slot: 1 }],
	stack: [
		stackChart,
		{
			rows: [
				{ key: "a", label: "A" },
				{ label: "B", other: true },
			],
			parts: [
				{ key: "n", label: "New", slot: 1 },
				{ label: "Old", color: "#123456" },
			],
			values: [
				[1, "2.5"],
				[null, 3],
			],
			texts: [["one", undefined], []],
		},
		{ measure: visits, arrange: "share", sort: "value" },
	],
	swarm: [
		swarmChart,
		[
			{ key: "a", label: "A", value: 1, group: "g", size: 2 },
			{ key: "b", label: "B", value: "2.5", group: "h" },
		],
		{ measure: visits, size: visits, focus: ["a"], label: "ends", colors: "group", unit: "teams" },
	],
	density: [
		densityChart,
		[
			{ label: "A", value: 1, group: "g" },
			{ label: "B", value: "2.5", group: "h" },
		],
		{ measure: visits, references: [{ value: 2, label: "Goal" }], slot: 1 },
	],
	parts: [partsChart, cells, { measure: visits, sort: "value" }],
	flow: [
		flowChart,
		{
			links: [
				{ from: "a", to: "b", value: 2 },
				{ from: "b", to: "c", value: "1.5" },
			],
			nodes: [{ key: "c", label: "C", tone: "good" }],
		},
		{ measure: visits, branches: true },
	],
	chord: [
		chordChart,
		{
			links: [
				{ from: "a", to: "b", value: 2 },
				{ from: "b", to: "a", value: "1.5" },
				{ from: "a", to: "a", value: null },
			],
			nodes: [
				{ key: "a", label: "A", slot: 1 },
				{ key: "b", color: "#123456" },
			],
		},
		{ measure: visits, slot: 2 },
	],
	loom: [
		loomChart,
		{
			links: [
				{ from: "a", to: "b", value: 2 },
				{ from: "b", to: "b", value: "1.5" },
			],
			nodes: [{ key: "a", label: "A", slot: 1 }],
		},
		{ measure: visits, fromLabel: "Then", toLabel: "Now", slot: 2 },
	],
	progress: [progressChart, { value: 360, goal: "500" }, { measure: visits, slot: 1 }],
	calendar: [
		calendarChart,
		{ x: timeBuckets("2026-01-01", { grain: "day", count: 3 }), series: [series("a")] },
		{ weekStart: 0, slot: 1 },
	],
	grid: [
		gridChart,
		{ rows: [{ label: "r" }], columns: [{ label: "c" }, { label: "d" }], values: [[1, 2]] },
		{ measure: visits },
	],
};

/** Every path into a plain value: each key and index, at any depth (functions are leaves). */
function pathsOf(value: unknown, at: readonly (string | number)[] = []): (string | number)[][] {
	if (value === null || typeof value !== "object") return [[...at]];
	const keys: (string | number)[] = Array.isArray(value)
		? value.map((_v, i) => i)
		: Object.keys(value);
	return [[...at], ...keys.flatMap((key) => pathsOf(Reflect.get(value, key), [...at, key]))];
}

/** A copy of a value with the thing at a path replaced. */
function replaced(value: unknown, path: readonly (string | number)[], by: unknown): unknown {
	const [head, ...rest] = path;
	if (head === undefined) return by;
	if (value === null || typeof value !== "object") return value;
	const copy: unknown = Array.isArray(value) ? [...value] : { ...value };
	Reflect.set(copy as object, head, replaced(Reflect.get(value, head), rest, by));
	return copy;
}

/** What a call did: drew, or refused with a typed error; anything else is the error itself. */
function outcome(call: () => unknown): string {
	try {
		const scene = call();
		renderSvg(loosely(scene));
		return "drew";
	} catch (error) {
		if (error instanceof ChartInputError && error.field.length > 0) return "refused";
		return String(error);
	}
}

const hostile = fc.oneof(
	fc.anything(),
	fc.constantFrom(Number.NaN, 0, -10, Number.POSITIVE_INFINITY, "daily", "zzz", [], {}, null),
);

describe("law: every public chart function draws or refuses with the path", () => {
	it.each(Object.entries(ENTRIES))("%s", (_name, [draw, data, options]) => {
		const args = [data, options, env];
		const paths = pathsOf(args).filter((path) => path.length > 0);
		fc.assert(
			fc.property(fc.constantFrom(...paths), hostile, (path, by) => {
				const given = replaced(args, path, by);
				const [a, b, c] = Array.isArray(given) ? given : [];
				expect(outcome(() => draw(loosely(a), loosely(b), loosely(c)))).toMatch(
					/^(drew|refused)$/u,
				);
			}),
			// A key that is empty, in the data a newer kind takes only its own keys of, was refused
			// at an empty path.
			{ numRuns: 300, examples: [[[0], { "": 0 }]] },
		);
	});

	it("refuses the wrong shapes a caller is most likely to send, each at its path", () => {
		const field = (call: () => unknown) => {
			try {
				call();
			} catch (error) {
				return error instanceof ChartInputError ? error.field : String(error);
			}
			return "drew";
		};
		expect(field(() => barChart(loosely({ A: 1 }), { measure: visits }, env))).toBe("rows");
		expect(field(() => barChart(rows, loosely({}), env))).toBe("measure");
		expect(
			field(() => lineChart(loosely({ ...table, x: { ...x, grain: "daily" } }), {}, env)),
		).toBe("x.grain");
		expect(field(() => lineChart(table, { focus: ["zzz"] }, env))).toBe("focus[0]");
		expect(field(() => barChart(rows, { measure: visits }, { ...env, width: 0 }))).toBe(
			"env.width",
		);
		const scene = barChart(rows, { measure: visits }, env);
		expect(field(() => renderSvg({ ...scene, width: -10 }))).toBe("width");
		expect(field(() => barChart(rows, { measure: visits }, { ...env, height: Number.NaN }))).toBe(
			"env.height",
		);
		const texted = [{ label: "A", value: 1, text: 5 }];
		expect(field(() => partsChart(loosely(texted), { measure: visits }, env))).toBe("rows[0].text");
		expect(field(() => treemapChart(loosely(texted), { measure: visits }, env))).toBe(
			"rows[0].text",
		);
		expect(field(() => barChart(loosely(texted), { measure: visits }, env))).toBe("rows[0].text");
		const stacked = (texts: unknown) =>
			stackChart(
				loosely({ rows: [{ label: "r" }], parts: [{ label: "p" }], values: [[1]], texts }),
				{ measure: visits },
				env,
			);
		expect(field(() => stacked([[{}]]))).toBe("texts[0][0]");
		expect(field(() => stacked([[5]]))).toBe("texts[0][0]");
		expect(field(() => stacked([[undefined]]))).toBe("drew");
		expect(
			field(() =>
				gridChart(
					{ rows: [{ label: "r" }, { label: "s" }], columns: [{ label: "c" }], values: [[1]] },
					{ measure: visits },
					env,
				),
			),
		).toBe("values");
	});

	it("refuses references in the form another kind takes them, at references", () => {
		const field = (call: () => unknown) => {
			try {
				call();
			} catch (error) {
				return error instanceof ChartInputError ? error.field : String(error);
			}
			return "drew";
		};
		const axes = { references: { x: LEVEL, y: LEVEL } };
		const listed = (name: string) => {
			const [draw, data, options] = ENTRIES[name] ?? [];
			return draw === undefined
				? `no entry ${name}`
				: field(() =>
						draw(
							loosely(data),
							loosely({ ...(typeof options === "object" ? options : {}), ...axes }),
							loosely(env),
						),
					);
		};
		for (const name of ["line", "area", "column", "multiples", "histogram", "density"])
			expect([name, listed(name)]).toEqual([name, "references"]);
		expect(
			field(() =>
				scatterChart(loosely(rows), loosely({ x: visits, y: visits, references: LEVEL }), env),
			),
		).toBe("references");
	});

	it("refuses an option key the entry does not take, by name, with the key it likely meant", () => {
		const refusal = (call: () => unknown) => {
			try {
				call();
			} catch (error) {
				return error instanceof ChartInputError ? [error.field, error.message] : [String(error)];
			}
			return ["drew"];
		};
		for (const [name, [draw, data, options]] of Object.entries(ENTRIES)) {
			const [field] = refusal(() =>
				draw(
					loosely(data),
					loosely({ ...(typeof options === "object" ? options : {}), zzz: 1 }),
					loosely(env),
				),
			);
			expect([name, field]).toEqual([name, "options.zzz"]);
		}
		expect(refusal(() => measure("Revenue", loosely({ curency: "USD" })))).toEqual([
			"options.curency",
			expect.stringContaining('Unknown key "curency". Did you mean "currency"?'),
		]);
		expect(refusal(() => lineChart(table, loosely({ fokus: ["a"] }), env))).toEqual([
			"options.fokus",
			expect.stringContaining('Did you mean "focus"?'),
		]);
		expect(
			refusal(() => barChart(rows, loosely({ measure: visits, curve: "smooth" }), env))[0],
		).toBe("options.curve");
		expect(
			refusal(() =>
				timeBuckets("2026-01-01", loosely({ grian: "day", grain: "day", count: 1 })),
			)[0],
		).toBe("options.grian");
		const scene = barChart(rows, { measure: visits }, env);
		expect(refusal(() => renderSvg(scene, loosely({ markkeys: false })))).toEqual([
			"options.markkeys",
			expect.stringContaining('Did you mean "markKeys"?'),
		]);
	});

	it("takes decimal text where it takes a value, as a driver sends a numeric, in its types too", () => {
		const bars = barChart([{ label: "A", value: "31900.50" }], { measure: visits }, env);
		const steps = funnelChart([{ label: "In", value: "412" }], { measure: visits }, env);
		const course = lineChart(
			{ x, series: [{ key: "a", label: "A", measure: visits, values: ["1.5", 2, null] }] },
			{},
			env,
		);
		expect([bars.summary, steps.summary, course.summary].every((s) => s.length > 0)).toBe(true);
	});
});
