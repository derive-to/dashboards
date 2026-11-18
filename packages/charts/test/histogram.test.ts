import { describe, expect, it } from "vitest";
import {
	ENGLISH,
	histogramChart,
	type Measure,
	measure,
	OTHER,
	pairKey,
	type Scene,
} from "../src/index";
import { MARK, roundedEnd } from "../src/theme";
import { env, first, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule a histogram keeps that a law over all data cannot say: what it still
// says with no room, how its bars and its bins read, how its references are named, and that a
// long list of values does not run out of stack.

const ms: Measure = {
	label: "Response time",
	tick: (v) => `${String(v)} ms`,
	text: (v) => `${String(v)} ms`,
};

/** The room between each bar and the one before it, to the hundredth of a pixel. */
const gapsOf = (scene: Scene) => {
	const bars = of(scene, "bar", "rect");
	return bars.slice(1).map((b, i) => {
		const before = first(bars.slice(i));
		return Math.round((b.x - before.x - before.width) * 100) / 100;
	});
};

/** Where in the drawing order the first mark of a part is. */
const placeOf = (scene: Scene, part: string) => scene.nodes.findIndex((n) => n.part === part);

/** Where in the drawing order each upright zero line is. */
const standingZeros = (scene: Scene) =>
	scene.nodes.flatMap((n, at) =>
		n.kind === "line" && n.part === "zero" && n.x1 === n.x2 ? [at] : [],
	);

describe("a histogram", () => {
	it("is its header alone with no room, and still says what it would show, but no bins", () => {
		const scene = histogramChart([1, 2, 3], { title: "Times", measure: ms }, sized(640, 60));
		expect(scene.nodes.map((n) => n.part)).toEqual(["header"]);
		expect(scene.summary).toBe(
			"Histogram of Response time, 3 values. Median: 2 ms. Range: 1 ms to 3 ms.",
		);
	});

	it("makes values the measure writes alike one bin, named once", () => {
		const usd = measure("Deal size", { currency: "USD" });
		const scene = histogramChart([100, 100.0005, 100.001, 100.002], { measure: usd }, env);
		const stops = stopsOf(scene).map((s) => [s.title, s.items.map((i) => i.value)]);
		expect(stops).toEqual([["$100", ["4"]]]);
		expect(texts(scene, "tick").filter((t) => t === "$100")).toHaveLength(1);
	});

	it.each([
		{ low: -Number.MIN_VALUE, high: 0, unit: measure("Value", { locale: "en-US" }), width: 120 },
		{
			low: 1,
			high: 1 + Number.EPSILON,
			unit: { label: "Value", tick: String, text: String },
			width: 480,
		},
	])("keeps both named ends of one narrow bin from $low to $high", ({ low, high, unit, width }) => {
		const scene = histogramChart([low, high], { measure: unit }, sized(width, 80));
		const range = `${unit.text(low)} to ${unit.text(high)}`;
		expect(stopsOf(scene).map((s) => s.title)).toEqual([range]);
		expect(scene.summary).toContain(`Range: ${range}.`);
		const edges = of(scene, "tick", "text").filter((tick) => tick.baseline === "hanging");
		expect(edges.map((tick) => tick.text)).toEqual([unit.tick(low), unit.tick(high)]);
	});

	it.each([
		{
			name: "one value",
			values: [5],
			chosen: ms,
			said: "Histogram of Response time, 1 value, 1 bin. Value: 5 ms.",
		},
		{
			name: "values written alike",
			values: [500, 500.001, 500.002],
			chosen: measure("Deal size", { currency: "USD" }),
			said: "Histogram of Deal size, 3 values, 1 bin. All values: $500.",
		},
	])(
		"says $name as that value, with no median and no range from it to itself",
		({ values, chosen, said }) => {
			expect(histogramChart(values, { measure: chosen }, env).summary).toBe(said);
		},
	);

	it("parts touching bars by the house hair and rounds their tops only, by the house corner", () => {
		const scene = histogramChart([1, 2, 2, 3, 3, 3, 4, 4, 5], { measure: ms, bins: 5 }, env);
		expect(new Set(gapsOf(scene))).toEqual(new Set([MARK.hair]));
		const radii = of(scene, "bar", "rect").map((b) => JSON.stringify(b.radius));
		expect(new Set(radii)).toEqual(new Set([JSON.stringify(roundedEnd("up"))]));
	});

	it("draws the zero line over the bars", () => {
		const scene = histogramChart([1, 2, 2, 3], { measure: ms }, env);
		expect(placeOf(scene, "zero")).toBeGreaterThan(placeOf(scene, "bar"));
	});

	it("greys the bars outside a highlight as context, solid", () => {
		const values = [100, 150, 250, 350, 450, 550, 650];
		const scene = histogramChart(values, { measure: ms, bins: 7, highlight: [200, 400] }, env);
		const grey = of(scene, "bar", "rect").filter((b) => b.fill === OTHER);
		expect(grey.length).toBeGreaterThan(0);
		expect(grey.filter((b) => b.opacity !== undefined)).toEqual([]);
	});

	it("titles a bin by its two edges, keys it by them, and gives its count with its share", () => {
		const scene = histogramChart([400, 410, 420, 460, 490], { measure: ms, bins: 2 }, env);
		const stop = first(stopsOf(scene));
		expect(stop.title).toBe("400 ms to 450 ms");
		expect(stop.key).toBe(pairKey("400", "450"));
		expect(stop.items.map((i) => [i.key, i.label, i.value, i.aside])).toEqual([
			["count", "Count", "3", "60%"],
		]);
	});

	it("names a bin to a pointer in the host's words: the edges are the measure's, the word between them the host's", () => {
		const range = (from: string, to: string) => `${from} bis ${to}`;
		const words = { ...ENGLISH, histogram: { count: "Anzahl", range } };
		const scene = histogramChart(
			[1, 2, 3, 4, 5, 6],
			{ measure: measure("Sitze") },
			{ ...env, words },
		);
		expect(stopsOf(scene).map((stop) => stop.title)).toContain("2 bis 4");
		expect(stopsOf(scene).filter((stop) => stop.title.includes(" to "))).toEqual([]);
	});

	it("names a bin in full to a pointer, as the summary does, and short under the bars", () => {
		const usd = measure("Deal size", { currency: "USD" });
		const scene = histogramChart([1200, 1250, 1300, 1450, 1500], { measure: usd, bins: 2 }, env);
		expect(stopsOf(scene).map((s) => s.title)).toEqual(["$1,200 to $1,400", "$1,400 to $1,600"]);
		expect(texts(scene, "tick")).toContain("$1.2K");
	});

	it.each([
		{ width: 120, names: [] },
		{ width: 160, names: ["123.456\u00A0€", "123.462\u00A0€"] },
	])(
		"names the edges under the bars by both ends or by none, never by one: $width px wide",
		({ width, names }) => {
			const eur = measure("Price", { currency: "EUR", locale: "de-DE" });
			const scene = histogramChart(
				[123_456.7, 123_458, 123_459, 123_460.3],
				{ measure: eur },
				{ ...sized(width, 240), locale: "de-DE" },
			);
			expect(of(scene, "bar", "rect")).toHaveLength(3);
			expect(
				of(scene, "tick", "text")
					.filter((t) => t.baseline === "hanging")
					.map((t) => t.text),
			).toEqual(names);
		},
	);

	it.each([
		{ name: "across zero", values: [-30, -10, 0, 10, 30], upright: 1 },
		{ name: "from zero", values: [0, 10, 20, 30], upright: 0 },
		{ name: "up to zero", values: [-30, -20, -10, 0], upright: 0 },
	])("stands zero upright under the bars only when the bins run $name", ({ values, upright }) => {
		const scene = histogramChart(values, { measure: ms }, env);
		const standing = standingZeros(scene);
		expect(standing).toHaveLength(upright);
		expect(standing.filter((at) => at < placeOf(scene, "bar"))).toHaveLength(upright);
	});

	it.each([
		{
			name: "some",
			values: [1, 2, Number.NaN, null, Number.POSITIVE_INFINITY],
			said: "No value: 3 values.",
		},
		{
			name: "only",
			values: [null, Number.NaN],
			said: "Histogram of Response time, 2 values. No value: 2 values.",
		},
	])("says how many values had no value to draw, with $name missing", ({ values, said }) => {
		expect(histogramChart(values, { measure: ms }, env).summary).toContain(said);
	});

	it("draws 300,000 values without running out of stack", () => {
		const many = Array.from({ length: 300_000 }, (_v, i) => (i * 7919) % 1000);
		const scene = histogramChart(many, { measure: ms, highlight: [100, 200] }, env);
		expect(of(scene, "bar", "rect").length).toBeGreaterThan(1);
		expect(scene.summary).toContain("300,000 values");
	});

	it("moves a reference's name down a line when both sides of its line are taken", () => {
		const references = [
			{ label: "Median", value: 400 },
			{ label: "Mean", value: 405 },
			{ label: "Mode", value: 410 },
		];
		const scene = histogramChart([100, 200, 300, 400, 500], { measure: ms, references }, env);
		expect(new Set(of(scene, "reference", "text").map((t) => t.y)).size).toBe(2);
	});

	it("leaves out a reference's name with no free place, and keeps its line", () => {
		const references = Array.from({ length: 9 }, (_v, i) => ({
			label: `Mark ${String(i)}`,
			value: 300,
		}));
		const scene = histogramChart([100, 300, 500], { measure: ms, references }, env);
		expect(texts(scene, "reference")).toHaveLength(8);
		expect(of(scene, "reference", "line")).toHaveLength(9);
	});

	it("draws a level at the far end of a one-value run, where the run's end is a float sum that fell a hair short of it", () => {
		// 99.9988 - (99.9988 + 1949) is -1948.9999999999998 in floats: the run stopped short of -1949.
		const scene = histogramChart(
			[99.9988],
			{ measure: ms, references: [{ value: -1949, label: "Floor" }] },
			sized(240, 240),
		);
		expect(of(scene, "reference", "line")).toHaveLength(1);
	});
});
