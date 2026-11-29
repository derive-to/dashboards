import { describe, expect, it } from "vitest";
import { runsOf } from "../laws/scene-data";
import {
	BAD,
	ChartInputError,
	ENGLISH,
	GOOD,
	type LineOptions,
	lineChart,
	measure,
	type Scene,
	SURFACE,
	type TimeTable,
} from "../src/index";
import { MARK } from "../src/theme";
import { env, first, of, stopsOf, table, texts } from "./helpers";

// One case for each rule of a line chart's two fills that a law over all data cannot say: where
// the fill between two lines is cut and what it wears, what is said of it, what a period that is
// not whole and a missing value leave unfilled, how a line is read around a level, and each way
// the two options are refused.

/** Revenue where more is better: a gap in it is good or bad. */
it("refuses a fill to a previous series whose values are all missing", () => {
	const data = table([[1, 2, 3]]);
	expect(() => lineChart(judged(data, [null, null, null]), { between: ["s0"] }, env)).toThrow(
		/no period before/u,
	);
});

const better = measure("Revenue", { currency: "USD", better: "up" });

/** The table in a measure, its first series against a period before. */
const judged = (given: TimeTable, previous?: readonly (number | null)[]): TimeTable => ({
	...given,
	series: given.series.map((s, i) => ({
		...s,
		measure: better,
		...(i === 0 && previous !== undefined ? { previous } : {}),
	})),
});

/** Where each run of a path goes across, corner by corner. */
const acrossOf = (d: string) => runsOf(d).map((run) => run.vertices.map((v) => v.x));

/** Where each bucket stands across. */
const xsOf = (scene: Scene) => stopsOf(scene).map((stop) => stop.x);

/** Every place across that the fills of a part have a corner at. */
const reachOf = (scene: Scene, part: "band" | "wash") =>
	of(scene, part, "path")
		.filter((path) => path.fill !== undefined)
		.flatMap((path) => acrossOf(path.d).flat());

/** How far two lists of numbers are apart at most, place for place; endlessly when one is longer. */
const apartBy = (a: readonly number[], b: readonly number[]) =>
	a.length === b.length ? Math.max(0, ...a.map((x, i) => Math.abs(x - (b[i] ?? x)))) : Infinity;

/** A path's numbers are written to a tenth: two places closer than that are one. */
const TENTH = 0.1;

/** What a pointer reads beside a series' value at each bucket. */
const asides = (scene: Scene, key = "s0") =>
	stopsOf(scene).map((stop) => stop.items.find((item) => item.key === key)?.aside);

/** The colour a pointer is shown a series' value in at each bucket. */
const swatches = (scene: Scene) => stopsOf(scene).map((stop) => first(stop.items).color);

describe("the space between two series", () => {
	const two = table([
		[10, 30, 30],
		[20, 20, 40],
	]);
	const scene = lineChart(two, { between: ["s0", "s1"] }, env);
	const bands = of(scene, "band", "path");
	const [x0 = 0, x1 = 0, x2 = 0] = xsOf(scene);

	it("is filled in the colour of whichever line is on top, at the strength of an area's fill", () => {
		expect(bands.map((band) => [band.fill, band.opacity])).toEqual([
			["--dd-series-1", MARK.areaFill],
			["--dd-series-2", MARK.areaFill],
		]);
	});

	it("is cut where the lines cross, on the straight line between two buckets", () => {
		const pieces = acrossOf(first(bands).d);
		expect(pieces).toHaveLength(1);
		// From the first crossing, over the top line's value, to the second, and back under.
		const owed = [(x0 + x1) / 2, x1, (x1 + x2) / 2, x1];
		expect(apartBy(first(pieces), owed)).toBeLessThan(TENTH);
	});

	it("says the gap beside the first series' value, with its sign, and in its summary", () => {
		expect(asides(scene)).toEqual(["−$10 vs Series 2", "+$10 vs Series 2", "−$10 vs Series 2"]);
		expect(scene.summary).toContain(
			"Series 1 was above Series 2 in 1 of 3 months, by $10 at most (February 2026).",
		);
	});

	it("draws both lines straight from value to value, whatever curve is asked for", () => {
		const smooth = lineChart(two, { between: ["s0", "s1"], curve: "smooth" }, env);
		expect(of(smooth, "line", "path").some((line) => line.d.includes("C"))).toBe(false);
	});
});

describe("the space between a series and its own period before", () => {
	const given = judged(table([[10, 20, 30, 12]], { running: true }), [15, 15, 15, 15]);
	const scene = lineChart(given, { between: ["s0"] }, env);
	const bands = of(scene, "band", "path");

	it("is good where the series is the better of the two and bad where it is worse", () => {
		expect(bands.map((band) => band.fill)).toEqual([GOOD, BAD]);
	});

	it("wears the series' own colour where the measure says neither way is better", () => {
		const plain = {
			...given,
			series: given.series.map((s) => ({ ...s, measure: measure("Revenue") })),
		};
		const fills = of(lineChart(plain, { between: ["s0"] }, env), "band", "path");
		expect([...new Set(fills.map((band) => band.fill))]).toEqual(["--dd-series-1"]);
	});

	it("has no fill in the period still running, and no wash under the line", () => {
		const [from = 0, , to = 0] = xsOf(scene);
		const reach = reachOf(scene, "band");
		expect(apartBy([Math.min(...reach), Math.max(...reach)], [from, to])).toBeLessThan(TENTH);
		expect(of(scene, "wash", "path")).toEqual([]);
	});

	it("counts whole periods alone, says which side is better, and leaves the running period's words as they were", () => {
		expect(scene.summary).toContain(
			"Series 1 was above the period before, which is better, in 2 of 3 months, by $15 at most (March 2026).",
		);
		expect(asides(scene)).toEqual([
			"−$5 vs the period before",
			"+$5 vs the period before",
			"+$15 vs the period before",
			"before $15",
		]);
	});

	it("has no fill at a bucket where either value is missing", () => {
		const holed = judged(table([[10, null, 30, 40]]), [5, 5, null, 5]);
		const fills = of(lineChart(holed, { between: ["s0"] }, env), "band", "path");
		expect(fills).toEqual([]);
		const joined = judged(table([[10, null, 30, 40]]), [5, 5, 5, 5]);
		const drawn = lineChart(joined, { between: ["s0"] }, env);
		const reach = reachOf(drawn, "band");
		expect(apartBy([Math.min(...reach), Math.max(...reach)], xsOf(drawn).slice(2))).toBeLessThan(
			TENTH,
		);
	});

	it("says the gap in a host's own words", () => {
		const words = {
			...ENGLISH,
			versus: (what: string) => `ggü. ${what}`,
			line: { periodBefore: "Vorperiode" },
		};
		const german = lineChart(given, { between: ["s0"] }, { ...env, words });
		expect(asides(german)[1]).toBe("+$5 ggü. Vorperiode");
	});
});

describe("a line read around a level", () => {
	const given = judged(table([[20, 40, 0, 30]]));
	const goal = { value: 20, label: "Goal" };
	const scene = lineChart(given, { around: goal }, env);
	const [x0 = 0, x1 = 0, x2 = 0, x3 = 0] = xsOf(scene);

	it("names the level as a reference is named, and keeps it on the axis whatever the values", () => {
		expect(texts(scene, "reference")).toEqual(["Goal $20"]);
		for (const value of [-500, 5000]) {
			const far = lineChart(given, { around: { value, label: "Goal" } }, env);
			const level = first(of(far, "reference", "line"));
			expect(level.y1).toBeGreaterThanOrEqual(far.plot.y);
			expect(level.y1).toBeLessThanOrEqual(far.plot.y + far.plot.height);
		}
	});

	it("cuts the line where it crosses the level, and each side takes its colour", () => {
		const lines = of(scene, "line", "path");
		expect(lines.map((line) => line.stroke)).toEqual([GOOD, BAD]);
		// Down through the level half way from the second value to the third, and up through it
		// two thirds of the way from the third to the fourth.
		const down = (x1 + x2) / 2;
		const up = x2 + ((x3 - x2) * 2) / 3;
		const runs = lines.flatMap((line) => acrossOf(line.d));
		expect(runs).toHaveLength(3);
		expect(apartBy(runs.flat(), [x0, x1, down, up, x3, down, x2, up])).toBeLessThan(TENTH);
	});

	it("fills between line and level, strongest at the line and nothing at the level, over a surface stroke that keeps the line clear", () => {
		const washes = of(scene, "wash", "path");
		expect(washes.map((wash) => wash.fill)).toEqual([
			{ fade: GOOD, from: MARK.areaFill, to: 0 },
			{ fade: BAD, from: 0, to: MARK.areaFill },
			undefined,
		]);
		expect(washes.at(-1)).toMatchObject({
			stroke: SURFACE,
			strokeWidth: MARK.line + 2 * MARK.ring,
		});
	});

	it("shows a pointer each value in its side's colour, with its signed difference from the level", () => {
		expect(swatches(scene)).toEqual([GOOD, GOOD, BAD, GOOD]);
		expect(asides(scene)).toEqual(["$0 vs Goal", "+$20 vs Goal", "−$20 vs Goal", "+$10 vs Goal"]);
	});

	it("counts a value on the level on neither side, and names the furthest each way", () => {
		expect(scene.summary).toContain(
			"Above Goal, which is better, in 2 of 4 months. Furthest above: February 2026, +$20. Furthest below: March 2026, −$20.",
		);
	});

	it("is one colour on both sides where the measure says neither way is better", () => {
		const plain = lineChart(table([[20, 40, 0, 30]]), { around: goal }, env);
		expect(of(plain, "line", "path").map((line) => line.stroke)).toEqual(["--dd-series-1"]);
		expect(of(plain, "wash", "path").map((wash) => wash.fill)).toEqual([
			{ fade: "--dd-series-1", from: MARK.areaFill, to: 0 },
			{ fade: "--dd-series-1", from: 0, to: MARK.areaFill },
			undefined,
		]);
		expect(plain.summary).toContain("Above Goal in 2 of 4 months.");
	});

	it("draws a period still running in the chart's own colour, unfilled and uncounted", () => {
		const open = judged(table([[20, 40, 50, 0]], { running: true }));
		const drawn = lineChart(open, { around: goal }, env);
		const step = of(drawn, "line", "path").filter((line) => line.dash === MARK.step);
		expect(step.map((line) => line.stroke)).toEqual(["--dd-series-1"]);
		expect(first(of(drawn, "end", "circle")).stroke).toBe("--dd-series-1");
		expect(swatches(drawn)).toEqual([GOOD, GOOD, GOOD, "--dd-series-1"]);
		expect(asides(drawn)[3]).toBeUndefined();
		expect(drawn.summary).toContain("Above Goal, which is better, in 2 of 3 months.");
		const reach = reachOf(drawn, "wash");
		expect(apartBy([Math.max(...reach)], xsOf(drawn).slice(2, 3))).toBeLessThan(TENTH);
	});

	it("writes a share's difference in points when told how, and as its two values when not", () => {
		const churn = table([[0.04, 0.06]], { rate: true });
		const target = { value: 0.05, label: "Target" };
		const points = (size: number) => `${(size * 100).toFixed(0)} pts`;
		const told = lineChart(churn, { around: target, points }, env);
		expect(asides(told)).toEqual(["−1 pts vs Target", "+1 pts vs Target"]);
		// Churn is better lower: below the target is the good side.
		expect(swatches(told)).toEqual([GOOD, BAD]);
		expect(told.summary).toContain(
			"Above Target, which is worse, in 1 of 2 months. Furthest above: February 2026, +1 pts. Furthest below: January 2026, −1 pts.",
		);
		const untold = lineChart(churn, { around: target }, env);
		expect(asides(untold)).toEqual(["vs Target 5.0%", "vs Target 5.0%"]);
		expect(untold.summary).toContain("Furthest above: February 2026, 6.0%.");
	});

	it("signs, colours and counts a difference in points that is written, though the value and the level read alike", () => {
		const churn = table([[0.0502, 0.0497, 0.05]], { rate: true });
		const target = { value: 0.05, label: "Target" };
		const points = (size: number) => `${(size * 100).toFixed(2)} pts`;
		const drawn = lineChart(churn, { around: target, points }, env);
		expect(asides(drawn)).toEqual([
			"+0.02 pts vs Target",
			"−0.03 pts vs Target",
			"0.00 pts vs Target",
		]);
		expect(swatches(drawn).slice(0, 2)).toEqual([BAD, GOOD]);
		expect(drawn.summary).toContain("Above Target, which is worse, in 1 of 3 months.");
	});
});

/** What a call refused: the path of what is wrong; "drew" when it drew. */
function refused(call: () => unknown): string {
	try {
		call();
		return "drew";
	} catch (error) {
		return error instanceof ChartInputError ? error.field : String(error);
	}
}

describe("the two fills, refused", () => {
	const two = table([
		[10, 30],
		[20, 20],
	]);
	const one = judged(table([[10, 30]]), [5, 5]);
	const goal = { value: 20, label: "Goal" };
	// A caller from JavaScript sends what the types would refuse.
	const loose = (options: unknown) => options as LineOptions;

	it.each([
		["a key that is no series drawn", two, { between: ["nope"] }, "between[0]"],
		["a second key that is no series drawn", two, { between: ["s0", "nope"] }, "between[1]"],
		["one key with no period before on that series", two, { between: ["s0"] }, "between[0]"],
		["one series against itself", two, { between: ["s0", "s0"] }, "between[1]"],
		["no key at all", two, { between: [] }, "between"],
		["three keys", two, { between: ["s0", "s1", "s0"] }, "between"],
		["a key that is not in a list", two, { between: "s0" }, "between"],
		["both fills at once", one, { between: ["s0"], around: goal }, "around"],
		["a level for more than one series", two, { around: goal }, "around"],
		[
			"a level that is not a number",
			one,
			{ around: { ...goal, value: Number.NaN } },
			"around.value",
		],
		["a level with no end", one, { around: { ...goal, value: Infinity } }, "around.value"],
		["a level with no name", one, { around: { value: 20 } }, "around.label"],
	])("%s is refused at its path", (_what, given, options, field) => {
		expect(refused(() => lineChart(given, loose(options), env))).toBe(field);
	});
});
