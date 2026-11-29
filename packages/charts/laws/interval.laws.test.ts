import { build } from "esbuild";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	BAD,
	ChartInputError,
	type Env,
	GOOD,
	type IntervalRow,
	intervalChart,
	keyOf,
	type Reference,
	renderSvg,
	type Scene,
	type Value,
} from "../src/index";
import { LINE, TEXT } from "../src/theme";
import {
	envs,
	envsWithin,
	headers,
	keyed,
	measures,
	names,
	numbers,
	placeSlots,
	ROOMY,
	references,
	rowsOf,
	settled,
	values,
} from "./arbitraries";
import { sized } from "./every-kind-cases";
import {
	asOrdered,
	banded,
	miscoloured,
	numbersEven,
	offTheScale,
	owedNote,
	settledRow,
	sided,
	summaryOff,
	valued,
} from "./interval-marks";
import { countsTheRest, shownRows } from "./row-bars";
import { flat, noValueSaid, of, pastHeader, pastWords, stopsOf, texts } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";

/**
 * An interval chart keeps every law of a chart for any rows: none, one, more than fit, an
 * estimate or an end missing or not finite, an interval of no width, two rows with one label and
 * no key, a row that is Other, any measure, either order, any name for its span, and a line to
 * judge by at any value or none. Besides: it draws the first rows that fit and counts the rest,
 * and with room every one of a few; each dot, each band's two ends and the line stand at their
 * values on one scale, the one its axis numbers; a band is drawn only for a row with its
 * estimate and both ends, and a dot for every estimate; a row is coloured only when its interval
 * as written is wholly on one side of the line, good or bad only where the picture says worse and
 * better in words, and grey when it crosses; its numbers are written for every row or for none;
 * a pointer is told of each row whether it is clear of the line or not settled; the summary
 * names the rows clear on each side and counts the rest; a row whose low is above its high, or
 * whose estimate is outside its interval, is refused at the row's path; it asks for the height
 * of its rows whatever height it is given; and it brings no other kind into a bundle.
 */

/** How far an interval's end stands from its estimate: often a few units, a hair, none, or missing. */
const reaches: fc.Arbitrary<number | null> = fc.oneof(
	{ weight: 8, arbitrary: fc.integer({ min: 0, max: 5000 }) },
	{ weight: 2, arbitrary: fc.double({ min: 0, max: 1e-3, noNaN: true }) },
	{ weight: 1, arbitrary: fc.constant(0) },
	{ weight: 2, arbitrary: fc.constant(null) },
	{ weight: 1, arbitrary: fc.constant(Number.NaN) },
);

/** A row: an estimate with its low at or under it and its high at or over it, any of them missing. */
const row: fc.Arbitrary<IntervalRow<Value>> = fc
	.record({
		label: names,
		value: values,
		down: reaches,
		up: reaches,
		other: fc.constantFrom(true, false, false, false),
	})
	.map(({ label, value, down, up, other }) => {
		const middle = settled(value) ?? 0;
		return {
			label,
			value,
			low: down === null ? null : middle - down,
			high: up === null ? null : middle + up,
			other,
		};
	});

const rows: fc.Arbitrary<IntervalRow<Value>[]> = keyed(rowsOf(row));

/**
 * A line to judge by: none, any value at all, or one that stands by a row (on its estimate, on an
 * end, or a step either side), so intervals fall clear of it, on it and across it.
 */
const besides = fc.record({
	row: fc.nat({ max: 200 }),
	end: fc.constantFrom("value" as const, "low" as const, "high" as const),
	step: fc.constantFrom(0, 0, 1, -1, 600, -600, 0.0004),
});

type Beside = typeof besides extends fc.Arbitrary<infer T> ? T : never;

/** A line moved to stand by a row of some rows, where that row has the value it is to stand by. */
function lineBy(
	line: Reference | undefined,
	by: Beside | undefined,
	list: readonly IntervalRow<Value>[],
): Reference | undefined {
	if (line === undefined || by === undefined) return line;
	const at = settled(list[by.row % list.length]?.[by.end] ?? null);
	return at === null ? line : { ...line, value: at + by.step };
}

const intervals = fc
	.record({
		rows,
		env: envs,
		header: headers,
		measure: measures,
		sort: fc.constantFrom("given" as const, "value" as const),
		slot: placeSlots,
		intervalLabel: names,
		line: fc.option(references, { nil: undefined, freq: 4 }),
		by: fc.option(besides, { nil: undefined, freq: 4 }),
	})
	.map(({ line, by, ...given }) => ({ ...given, reference: lineBy(line, by, given.rows) }));

type Given = typeof intervals extends fc.Arbitrary<infer T> ? T : never;

/** Interval charts with the room the base laws give a chart and a few rows, each with an estimate. */
const roomy = intervals.filter(
	({ rows: list, env }) =>
		env.width >= ROOMY && env.height >= ROOMY && list.length <= 5 && list.every((r) => valued(r)),
);

const optionsOf = (given: Given) => ({
	...given.header,
	measure: given.measure,
	intervalLabel: given.intervalLabel,
	sort: given.sort,
	slot: given.slot,
	...(given.reference === undefined ? {} : { reference: given.reference }),
});

const draw = (given: Given) => intervalChart(given.rows, optionsOf(given), given.env);

/** The rows given in the order the chart owes them for the order asked for. */
const ordered = (given: Given) => asOrdered(given.rows, given.sort);

/** An interval chart as the laws of every chart read it. */
const drawnOf = (given: Given): Drawn => ({
	env: given.env,
	draw: () => draw(given),
	settled: () => draw({ ...given, rows: given.rows.map((r) => settledRow(r)) }),
	some: given.rows.some((r) => valued(r)),
	valuesUnder: true,
});

/** A line no interval is near, far to one side of every row: the axis still holds it. */
const FAR_LINE: Given = {
	rows: [
		{ label: "A", value: 5, low: 4, high: 6 },
		{ label: "B", value: 7, low: 6.5, high: 9 },
	],
	env: sized(240, 240),
	header: {},
	measure: { label: "Value", tick: String, text: String, better: "down" },
	sort: "given",
	slot: 0,
	intervalLabel: "90% interval",
	reference: { value: 4000, label: "A line with a long name that a narrow chart must cut" },
};

/** What a call refuses at; "drew" when it draws. */
function refusedAt(call: () => unknown): string {
	try {
		call();
	} catch (error) {
		return error instanceof ChartInputError ? error.field : String(error);
	}
	return "drew";
}

/** A row that cannot be: its low above its high, or its estimate under or over its interval. */
const broken: fc.Arbitrary<IntervalRow<Value>> = fc
	.record({
		label: names,
		value: fc.integer({ min: -2000, max: 90_000 }),
		reach: fc.integer({ min: 1, max: 5000 }),
		how: fc.constantFrom("crossed" as const, "under" as const, "over" as const),
	})
	.map(({ label, value, reach, how }) => {
		if (how === "crossed") return { label, value, low: value + reach, high: value - reach };
		return how === "under"
			? { label, value: value - 2 * reach, low: value - reach, high: value + reach }
			: { label, value: value + 2 * reach, low: value - reach, high: value + reach };
	});

/** A width with room for names, marks and numbers, so the rows are drawn. */
const widths = fc.integer({ min: 360, max: 1400 });
const heights = fc.integer({ min: 60, max: 900 });

/** A few rows from some values, each with an interval a tenth of its size either side. */
const madeOf = (list: readonly number[]): IntervalRow<Value>[] =>
	list.map((value, i) => ({
		label: `Row ${String(i + 1)}`,
		value,
		low: value - Math.abs(value) / 10,
		high: value + Math.abs(value) / 10,
	}));

const plain = { measure: FAR_LINE.measure, intervalLabel: "90% interval" };

/** A good call as plain data: its rows, its options with every key, and where it is drawn. */
const GOOD_CALL = [
	[
		{ key: "a", label: "A", value: 1, low: 0, high: 2 },
		{ label: "B", value: "2.5", low: null, high: 3, other: true },
	],
	{
		title: "T",
		measure: FAR_LINE.measure,
		intervalLabel: "95% interval",
		reference: { value: 1, label: "Line" },
		sort: "value",
		slot: 1,
	},
	sized(480, 240),
] as const;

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
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an object or a list, copied just above
	Reflect.set(copy as object, head, replaced(Reflect.get(value, head), rest, by));
	return copy;
}

/** Anything a caller from JavaScript might put where a part of the input goes. */
const hostile = fc.oneof(
	fc.anything(),
	fc.constantFrom(Number.NaN, 0, -10, Number.POSITIVE_INFINITY, "change", "zzz", [], {}, null),
);

/** What a call given three arguments as plain data did: drew a picture, or refused with a path; else the error itself. */
function outcome(given: unknown): string {
	const [a, b, c] = Array.isArray(given) ? given : [];
	try {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the law's point: input the types forbid
		renderSvg(intervalChart(a as never, b as never, c as never));
		return "drew";
	} catch (error) {
		return error instanceof ChartInputError && error.field.length > 0 ? "refused" : String(error);
	}
}

/** What a chart with no room for its plot writes where the plot would be. */
const TOO_SMALL = "Too small to draw";

/**
 * What is wrong with a chart that has data, at its size: nothing when it draws its plot, says in
 * one muted line that it is too small to draw, or is its header alone in a picture with no room
 * past it for that line.
 */
function roomless(scene: Scene, at: Env): string[] {
	const past = pastHeader(scene);
	if (stopsOf(scene).length > 0) return [];
	const [line] = of(scene, "more", "text");
	if (past.length === 1 && line?.text === TOO_SMALL) return [];
	const noRoom =
		scene.plot.height < LINE.tick || at.measure(TOO_SMALL, TEXT.tick) > scene.plot.width + 0.01;
	return past.length === 0 && noRoom ? [] : [`${past.join()} ${texts(scene, "more").join()}`];
}

describe("an interval chart", () => {
	sceneLaws(
		intervals.map((given) => drawnOf(given)),
		[drawnOf(FAR_LINE)],
	);

	it("draws the first rows that fit, and counts the rest in one line", () => {
		fc.assert(
			fc.property(intervals, (given) => {
				const keys = ordered(given).map((r) => keyOf(r));
				const scene = draw(given);
				// A chart that is its header and why it draws nothing has no rows to count the rest of.
				expect(pastWords(scene).length === 0 || countsTheRest(scene, keys)).toBe(true);
			}),
		);
	});

	it("draws every row of a few, each with an estimate, when it has the room", () => {
		fc.assert(
			fc.property(roomy, (given) => {
				const keys = stopsOf(draw(given)).map((stop) => stop.key);
				expect(keys).toEqual(ordered(given).map((r) => keyOf(r)));
			}),
		);
	});

	it("stands each dot at its estimate, each band's ends at its low and high, and the line at its value, on the scale its axis numbers", () => {
		fc.assert(
			fc.property(intervals, (given) => {
				expect(offTheScale(draw(given), ordered(given), given)).toEqual([]);
			}),
			{ examples: [[FAR_LINE]] },
		);
	});

	it("draws a band only for a row with its estimate and both ends, and a dot for every estimate", () => {
		fc.assert(
			fc.property(intervals, (given) => {
				const scene = draw(given);
				const shown = shownRows(ordered(given), scene).rows;
				const keysOf = (list: readonly IntervalRow<Value>[]) => list.map((r) => keyOf(r));
				expect(of(scene, "band", "rect").map((band) => band.key)).toEqual(
					keysOf(shown.filter((r) => banded(r))),
				);
				expect(of(scene, "dot", "circle").map((dot) => dot.key)).toEqual(
					keysOf(shown.filter((r) => valued(r))),
				);
			}),
		);
	});

	it("colours a row only when its interval as written is wholly on one side of the line, and grey when it crosses", () => {
		fc.assert(
			fc.property(intervals, (given) => {
				expect(miscoloured(draw(given), ordered(given), given)).toEqual([]);
			}),
		);
	});

	it("wears good or bad only where it writes worse and better, and writes them when it has the room", () => {
		fc.assert(
			fc.property(intervals, (given) => {
				const scene = draw(given);
				const judged = flat(scene.nodes).some(
					(n) => "fill" in n && (n.fill === GOOD || n.fill === BAD),
				);
				expect(judged && !sided(scene)).toBe(false);
				const owes = given.reference !== undefined && given.measure.better !== undefined;
				const room = given.env.width >= ROOMY && stopsOf(scene).length > 0;
				expect(sided(scene)).toBe(owes && (room || sided(scene)));
			}),
		);
	});

	it("writes after its rows the estimate and its interval, or the estimate, for every row drawn or for none", () => {
		fc.assert(
			fc.property(intervals, (given) => {
				expect(numbersEven(draw(given), ordered(given), given.measure.text)).toBe(true);
			}),
		);
	});

	it("tells a pointer of each row whether it is clear of the line, not settled, or has no interval", () => {
		fc.assert(
			fc.property(intervals, (given) => {
				const scene = draw(given);
				const shown = shownRows(ordered(given), scene).rows;
				expect(stopsOf(scene).map((stop) => stop.note)).toEqual(
					shown.map((r) => owedNote(r, given)),
				);
			}),
		);
	});

	it("names in its summary the rows clear of the line on each side, and counts those not settled, with no interval and with no value", () => {
		fc.assert(
			fc.property(intervals, (given) => {
				const { summary } = draw(given);
				expect(summaryOff(summary, ordered(given), given)).toEqual([]);
				expect(noValueSaid(summary, "row")).toBe(given.rows.filter((r) => !valued(r)).length);
			}),
		);
	});

	it("refuses a row whose low is above its high or whose estimate is outside its interval, at the row's path", () => {
		fc.assert(
			fc.property(intervals, broken, fc.nat({ max: 200 }), (given, bad, at) => {
				const place = at % (given.rows.length + 1);
				const list = [...given.rows.slice(0, place), bad, ...given.rows.slice(place)];
				const call = () => intervalChart(list, optionsOf(given), given.env);
				expect(refusedAt(call)).toBe(`rows[${String(place)}]`);
			}),
		);
	});

	it("draws, or refuses with the path, whatever is put in place of any part of what it is given", () => {
		const paths = pathsOf(GOOD_CALL).filter((path) => path.length > 0);
		fc.assert(
			fc.property(fc.constantFrom(...paths), hostile, (path, by) => {
				expect(outcome(replaced(GOOD_CALL, path, by))).toMatch(/^(drew|refused)$/u);
			}),
			{ numRuns: 300 },
		);
	});

	it("asks for the height of its rows whatever height it is given, leaves none out at that height, and says the same asked only how tall", () => {
		fc.assert(
			fc.property(
				fc.array(numbers, { minLength: 1, maxLength: 40 }),
				widths,
				heights,
				(list, width, height) => {
					const at = (tall: number) => intervalChart(madeOf(list), plain, sized(width, tall));
					const asked = at(320).natural;
					fc.pre(asked !== undefined);
					expect(at(height).natural ?? asked).toBe(asked);
					expect([at(asked).left, at(asked).natural]).toEqual([undefined, asked]);
					expect(at(asked + 300).plot.height).toBe(at(asked).plot.height);
					const sizing = intervalChart(madeOf(list), plain, { ...sized(width, 320), sizing: true });
					expect([sizing.natural, sizing.hover]).toEqual([asked, undefined]);
				},
			),
		);
	});

	it("with data, at every size draws its plot, or says in one muted line it is too small to draw, or has room for nothing past its header", () => {
		fc.assert(
			fc.property(envsWithin([20, 1400], [20, 900]), headers, (at, header) => {
				const scene = intervalChart(FAR_LINE.rows, { ...optionsOf(FAR_LINE), ...header }, at);
				expect(roomless(scene, at)).toEqual([]);
			}),
			{
				examples: [
					[sized(160, 100), {}],
					[sized(120, 60), {}],
				],
			},
		);
	});

	it("brings only itself and the frame of rows into a bundle", async () => {
		const source = new URL("../src/index.ts", import.meta.url).pathname;
		const result = await build({
			stdin: {
				contents: `export { intervalChart, renderSvg } from ${JSON.stringify(source)};`,
				resolveDir: ".",
			},
			bundle: true,
			write: false,
			minify: true,
			format: "esm",
			platform: "browser",
			conditions: ["dev-source"],
			metafile: true,
			logLevel: "silent",
		});
		const [output] = Object.values(result.metafile.outputs);
		const paths = Object.entries(output?.inputs ?? {}).flatMap(([path, { bytesInOutput }]) =>
			bytesInOutput > 0 ? [path] : [],
		);
		const families = new Set(paths.flatMap((p) => /\/kinds\/([a-z]+)[-.]/u.exec(p)?.[1] ?? []));
		expect([...families].toSorted()).toEqual(["interval", "row"]);
	});
});
