import { describe, expect, it } from "vitest";
import {
	BAD,
	ChartInputError,
	GOOD,
	type IntervalOptions,
	type IntervalRow,
	intervalChart,
	MUTED,
	measure,
	type Paint,
	seriesPaint,
	type Value,
} from "../src/index";
import { count, env, first, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of an interval chart that a law over all data cannot say: what a row
// draws and writes, when its numbers give way, what the line it is judged by looks like and what
// it colours, the words at the axis's ends, a pointer's words, the summary, what is refused and
// what a row with a value missing draws.

const lift = measure("Lift", { percent: true, better: "up" });
const cost = measure("Cost change", { percent: true, better: "down" });
const share = measure("Share", { percent: true });
const revenue = measure("Revenue", { currency: "USD" });

it("uses all the driver's digits when writing every interval value", () => {
	const row = {
		label: "A",
		value: "2.344999999999999999",
		low: "2.334999999999999999",
		high: "2.354999999999999999",
	};
	const scene = intervalChart([row], { measure: revenue, intervalLabel: "Range" }, env);
	expect(stopsOf(scene)[0]?.items.map((i) => i.value)).toEqual(["$2.34", "$2.33", "$2.35"]);
});

it("judges the interval by the same decimal endpoints it prints", () => {
	const scene = intervalChart(
		[{ label: "A", value: "2.34", low: "2.33", high: "2.344999999999999999" }],
		{ measure: revenue, intervalLabel: "Range", reference: { value: 2.345, label: "Target" } },
		env,
	);
	expect(scene.summary).toContain("Clear below it: A ($2.34)");
});

const ROWS: readonly IntervalRow<Value>[] = [
	{ label: "A", value: 0.008, low: -0.024, high: 0.04 },
	{ label: "B", value: 0.042, low: 0.011, high: 0.073 },
	{ label: "C", value: 0.015, low: -0.01, high: 0.04 },
	{ label: "D", value: -0.03, low: -0.059, high: -0.002 },
	{ label: "E", value: 0.02, low: -0.005, high: 0.045 },
];
const NO_CHANGE = { value: 0, label: "No change" };
const OPTIONS = { measure: lift, intervalLabel: "95% interval", reference: NO_CHANGE };
const scene = intervalChart(ROWS, OPTIONS, env);

/** The chart of the rows with the measure and the line swapped for others. */
const drawn = (given: Partial<IntervalOptions>, rows = ROWS, at = env) =>
	intervalChart(rows, { ...OPTIONS, ...given }, at);

/** The colour each row's dot wears, by the row's key. */
const dots = (of_: ReturnType<typeof intervalChart>) =>
	Object.fromEntries(
		of(of_, "dot", "circle").map((dot): [string, Paint | undefined] => [String(dot.key), dot.fill]),
	);

/** The field a call refuses at; "drew" when it draws. */
function refusedAt(call: () => unknown): string {
	try {
		call();
	} catch (error) {
		return error instanceof ChartInputError ? error.field : String(error);
	}
	return "drew";
}

describe("an interval chart", () => {
	it("draws a row an estimate: a dot on a thin rounded band from its low to its high, with no caps", () => {
		const bands = of(scene, "band", "rect");
		const marks = of(scene, "dot", "circle");
		expect(bands.map((band) => band.key)).toEqual(["A", "B", "C", "D", "E"]);
		expect(marks.map((dot) => dot.key)).toEqual(["A", "B", "C", "D", "E"]);
		// Left to right in each row: the band's low end, the dot, the band's high end.
		const across = bands.map((one, i) => [one.x, first(marks.slice(i)).cx, one.x + one.width]);
		expect(across).toEqual(across.map((row) => row.toSorted((a, b) => a - b)));
		expect(across.filter((row) => new Set(row).size < row.length)).toEqual([]);
		const band = first(bands);
		expect(band.height).toBeLessThan(2 * first(marks).r);
		expect(band.radius).toBe(band.height / 2);
		expect(of(scene, "link", "line")).toEqual([]);
	});

	it("writes after each interval its estimate, then the interval in grey", () => {
		expect(texts(scene, "value")).toEqual([
			"0.8% (−2.4% to 4.0%)",
			"4.2% (1.1% to 7.3%)",
			"1.5% (−1.0% to 4.0%)",
			"−3.0% (−5.9% to −0.2%)",
			"2.0% (−0.5% to 4.5%)",
		]);
		expect(first(of(scene, "value", "text")).runs).toEqual([
			{ text: "0.8%" },
			{ text: " (−2.4% to 4.0%)", fill: MUTED, weight: 500 },
		]);
	});

	it.each([
		["the estimate and its interval where they have room", 640, "4.2% (1.1% to 7.3%)"],
		["the estimate alone before the marks are squeezed", 240, "4.2%"],
	])("writes %s, for every row", (_name, width, second) => {
		const written = texts(drawn({}, ROWS, sized(width, 320)), "value");
		expect(written.length).toBe(5);
		expect(written[1]).toBe(second);
	});

	it("writes no number for any row when not every estimate has room", () => {
		const narrow = drawn({}, ROWS, sized(150, 320));
		expect(texts(narrow, "value")).toEqual([]);
		expect(count(narrow, "dot")).toBe(5);
	});

	it("does not hold its axis to zero: these are places on a scale, not lengths", () => {
		const far = [
			{ label: "North", value: 820, low: 790, high: 850 },
			{ label: "South", value: 900, low: 870, high: 930 },
		];
		const places = drawn({ measure: revenue, reference: undefined }, far);
		expect(count(places, "zero")).toBe(0);
		expect(texts(places, "tick")).not.toContain("$0");
	});

	it("draws the line each interval is judged by upright, dashed and named with its value", () => {
		expect(texts(scene, "reference")).toEqual(["No change 0%"]);
		const [line, ...more] = of(scene, "reference", "line");
		expect(more).toEqual([]);
		expect(line?.x1).toBe(line?.x2);
		expect(line?.dash).toBeDefined();
		expect(count(drawn({ reference: undefined }), "reference")).toBe(0);
	});

	it.each([
		["good and bad by the side the measure says is better", lift, [GOOD, BAD]],
		["the other way round when lower is better", cost, [BAD, GOOD]],
		[
			"in the chart's own colour when the measure does not say",
			share,
			[1, 1].map(() => seriesPaint(0)),
		],
	])(
		"colours a row whose whole interval is clear of the line %s",
		(_name, reads, [above, below]) => {
			const colours = dots(drawn({ measure: reads }));
			expect([colours.B, colours.D]).toEqual([above, below]);
			expect([colours.A, colours.C, colours.E]).toEqual([MUTED, MUTED, MUTED]);
		},
	);

	it("colours every row its own colour when it is given no line to judge by", () => {
		const colours = dots(drawn({ reference: undefined, slot: 3 }));
		expect(new Set(Object.values(colours))).toEqual(new Set([seriesPaint(3)]));
	});

	it("draws a row that crosses the line grey at full weight: as strong as a row in colour", () => {
		const bands = of(scene, "band", "rect");
		const marks = of(scene, "dot", "circle");
		expect(bands.map((band) => band.fill)).toEqual([MUTED, GOOD, MUTED, BAD, MUTED]);
		expect(new Set(bands.map((band) => band.opacity)).size).toBe(1);
		expect(marks.filter((dot) => dot.opacity !== undefined)).toEqual([]);
	});

	it.each([
		[
			"an interval that ends on the line",
			{ label: "On", value: 0.02, low: 0, high: 0.04 },
			NO_CHANGE,
		],
		[
			"an interval whose end reads as the line does",
			{ label: "Near", value: 0.6, low: 0.500_01, high: 0.7 },
			{ value: 0.5, label: "Half" },
		],
	])("calls %s not settled, and leaves it grey", (_name, row, reference) => {
		const one = drawn({ reference }, [row]);
		expect(Object.values(dots(one))).toEqual([MUTED]);
		expect(first(stopsOf(one)).note).toBe("not settled");
	});

	it.each([
		[
			"worse at the left and better at the right when higher is better",
			lift,
			[
				["worse", "start"],
				["better", "end"],
			],
		],
		[
			"better at the left and worse at the right when lower is better",
			cost,
			[
				["better", "start"],
				["worse", "end"],
			],
		],
		["neither when the measure does not say which way is better", share, []],
	])("writes %s, at the axis's two ends", (_name, reads, words) => {
		const ends = of(drawn({ measure: reads }), "axis-name", "text");
		expect(ends.map((end) => [end.text, end.anchor])).toEqual(words);
		expect(ends.filter((end) => end.fill !== MUTED)).toEqual([]);
	});

	it("writes neither worse nor better with no line to be on a side of", () => {
		expect(texts(drawn({ reference: undefined }), "axis-name")).toEqual([]);
	});

	it("tells a pointer a row's estimate, low and high, and whether it is clear of the line", () => {
		const [a, b, , d] = stopsOf(scene);
		expect(b?.items.map((item) => [item.key, item.label, item.value])).toEqual([
			["value", "Lift", "4.2%"],
			["low", "95% interval, low", "1.1%"],
			["high", "95% interval, high", "7.3%"],
		]);
		expect([a?.note, b?.note, d?.note]).toEqual([
			"not settled",
			"clear of No change, better",
			"clear of No change, worse",
		]);
		expect(first(stopsOf(drawn({ measure: share })).slice(1)).note).toBe("clear of No change");
		const unjudged = stopsOf(drawn({ reference: undefined }));
		expect(unjudged.filter((stop) => stop.note !== undefined)).toEqual([]);
	});

	it("never calls a row that crosses the line no change: wide and unsettled is not small", () => {
		const zero = drawn({ reference: { value: 0, label: "Zero" } });
		const said = JSON.stringify([zero.summary, zero.footnote, stopsOf(zero), texts(zero, "value")]);
		expect(said.toLowerCase()).not.toContain("no change");
	});

	it.each([
		[
			"which rows are clear of the line and on which side, and how many are not settled",
			lift,
			"Interval chart of Lift, each estimate with its 95% interval, 5 rows. Judged by No change, at 0%. Clear above it, which is better: B (4.2%). Clear below it, which is worse: D (−3.0%). Not settled: 3 rows.",
		],
		[
			"neither better nor worse of a measure that does not say",
			share,
			"Interval chart of Share, each estimate with its 95% interval, 5 rows. Judged by No change, at 0%. Clear above it: B (4.2%). Clear below it: D (−3.0%). Not settled: 3 rows.",
		],
	])("says %s", (_name, reads, summary) => {
		expect(drawn({ measure: reads }).summary).toBe(summary);
	});

	it("says only what it is of and how many rows when it is given no line", () => {
		expect(drawn({ reference: undefined }).summary).toBe(
			"Interval chart of Lift, each estimate with its 95% interval, 5 rows.",
		);
	});

	it("names what its bands are under the chart, when it draws one", () => {
		expect(scene.footnote).toBe("Bars: 95% interval");
		const alone = drawn({}, [{ label: "A", value: 0.02, low: null, high: null }]);
		expect(alone.footnote).toBeUndefined();
	});

	it.each([
		[
			"a low above its high",
			[ROWS[0], { label: "B", value: 0.02, low: 0.05, high: 0.01 }],
			{},
			"rows[1]",
		],
		[
			"an estimate above its interval",
			[{ label: "A", value: 0.09, low: 0.01, high: 0.05 }],
			{},
			"rows[0]",
		],
		[
			"an estimate below its interval",
			[{ label: "A", value: 0, low: 0.01, high: 0.05 }],
			{},
			"rows[0]",
		],
		[
			"an estimate that is not a number",
			[{ label: "A", value: "abc", low: 0, high: 1 }],
			{},
			"rows[0].value",
		],
		[
			"an end that is endless",
			[{ label: "A", value: 0, low: -Infinity, high: 1 }],
			{},
			"rows[0].low",
		],
		["no name for the span", ROWS, { intervalLabel: undefined }, "intervalLabel"],
		[
			"a line at no finite value",
			ROWS,
			{ reference: { value: Number.NaN, label: "x" } },
			"reference.value",
		],
		["a line with no name", ROWS, { reference: { value: 0 } }, "reference.label"],
		["an order it does not take", ROWS, { sort: "change" }, "sort"],
		["a palette place past the last", ROWS, { slot: 7 }, "slot"],
		["a key it does not take", ROWS, { zzz: 1 }, "options.zzz"],
	])("refuses %s, at its path", (_name, rows, options, field) => {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the case's point: input the types forbid
		const call = () => intervalChart(rows as never, { ...OPTIONS, ...options } as never, env);
		expect(refusedAt(call)).toBe(field);
	});

	it("takes an estimate a float's rounding past its interval's end as on it", () => {
		const edge = [{ label: "A", value: 0.1 + 0.2, low: 0.1, high: 0.3 }];
		expect(count(drawn({}, edge), "band")).toBe(1);
	});

	it("draws the dot alone for a row with no low or no high, judges it not, and says so", () => {
		const rows = [
			{ label: "Whole", value: 0.04, low: 0.01, high: 0.07 },
			{ label: "No low", value: 0.03, low: null, high: 0.06 },
			{ label: "No high", value: 0.05, low: 0.02, high: Number.NaN },
		];
		const partly = drawn({}, rows);
		expect(of(partly, "band", "rect").map((band) => band.key)).toEqual(["Whole"]);
		expect(dots(partly)).toEqual({ Whole: GOOD, "No low": MUTED, "No high": MUTED });
		expect(texts(partly, "value")).toEqual(["4.0% (1.0% to 7.0%)", "3.0%", "5.0%"]);
		expect(stopsOf(partly).map((stop) => [stop.note, stop.items.map((item) => item.key)])).toEqual([
			["clear of No change, better", ["value", "low", "high"]],
			["no 95% interval", ["value"]],
			["no 95% interval", ["value"]],
		]);
		expect(partly.summary).toContain("No interval: 2 rows.");
	});

	it("draws no mark for a row with no estimate, and counts it", () => {
		const rows = [...ROWS.slice(1, 2), { label: "None", value: null, low: 0.01, high: 0.05 }];
		const partly = drawn({}, rows);
		expect(of(partly, "dot", "circle").map((dot) => dot.key)).toEqual(["B"]);
		expect(of(partly, "band", "rect").map((band) => band.key)).toEqual(["B"]);
		expect(stopsOf(partly).map((stop) => stop.items.length)).toEqual([3, 0]);
		expect(partly.summary).toContain("No value: 1 row.");
	});

	it.each([
		["as given unless told", {}, ["A", "B", "C", "D", "E", "Rest"]],
		[
			"by estimate, largest first, when asked",
			{ sort: "value" as const },
			["B", "E", "C", "A", "D", "Rest"],
		],
	])("draws its rows %s, Other last", (_name, options, order) => {
		// Other is given among the rows, with the largest estimate of all: it is last all the same.
		const rest = { label: "Rest", value: 0.09, low: 0.05, high: 0.12, other: true };
		const rows = [...ROWS.slice(0, 2), rest, ...ROWS.slice(2)];
		expect(stopsOf(drawn(options, rows)).map((stop) => stop.key)).toEqual(order);
	});

	it.each([
		["no rows", [], env, "No rows"],
		[
			"no estimate in any row",
			[{ label: "A", value: null, low: 0, high: 1 }],
			env,
			"Every value is missing",
		],
		["no room for a row", ROWS, sized(200, 50), "Too small to draw"],
	])("with %s is its header and why", (_name, rows, at, why) => {
		const none = drawn({ title: "Lift by variant" }, rows, { ...at, height: at.height + 32 });
		expect(texts(none, "more")).toEqual([why]);
		expect(stopsOf(none)).toEqual([]);
		expect(none.summary).toMatch(/^Interval chart of Lift/u);
	});

	it.each([
		// A title's line (20) and the room under it (12), five rows of 34, and the axis's room (23).
		["its header, its rows and its axis", { reference: undefined }, 20 + 12 + 5 * 34 + 23],
		// With a line that says which side is better: its name's lane over the rows (14), and the
		// line of worse and better under the axis (14).
		["room for the line's name and the axis's two words too", {}, 20 + 12 + 14 + 5 * 34 + 23 + 14],
	])("asks for the height of %s", (_name, options, natural) => {
		const titled = { title: "Lift by variant", ...options };
		expect(drawn(titled).natural).toBe(natural);
		const asked = drawn(titled, ROWS, { ...env, sizing: true });
		expect([asked.natural, asked.hover]).toEqual([natural, undefined]);
	});

	it("takes decimal text as a driver sends a numeric", () => {
		const text = [{ label: "B", value: "0.042", low: "0.011", high: "0.073" }];
		expect(texts(intervalChart(text, OPTIONS, env), "value")).toEqual(["4.2% (1.1% to 7.3%)"]);
	});

	it.each([
		["leaves zero to the line that stands on it", NO_CHANGE, 0],
		["draws zero beside a line that stands elsewhere", { value: 0.02, label: "Worth shipping" }, 1],
		["draws zero with no line, on an axis that crosses it", undefined, 1],
	])("%s", (_name, reference, zeros) => {
		expect(count(drawn({ reference }), "zero")).toBe(zeros);
	});
});
