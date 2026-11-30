import { describe, expect, it } from "vitest";
import {
	type ChartInputError,
	columnChart,
	fillPaint,
	gridChart,
	measure,
	type Scene,
	seriesPaint,
} from "../src/index";
import { LINE, MARK, SPACE, TEXT } from "../src/theme";
import { count, env, first, of, sized, strengthIn, table, texts, usd } from "./helpers";

// One case for each rule of columns shaded by their value (`shade`) that a law over all data
// cannot say: what the least and the deepest strengths are, that a loss keeps the hue, how a
// period that is not whole is drawn, what the key says and where it stands, that it is the
// heatmap's key, when it gives way, and what is refused.

/** The least strength a shaded column wears, stated here apart from `src`. */
const LEAST = 0.3;

/** The strength the rule owes a column that is `along` the way from zero to the furthest from it: evenly, to the colour itself. */
const owed = (along: number) => LEAST + (1 - LEAST) * along;

/** The strength of the column furthest from zero: the deepest, as the rule's sum comes to it in a float. */
const DEEPEST = owed(1);

/** How strong each column is drawn, in the columns' order: full strength where none is set. */
const strengths = (scene: Scene) => of(scene, "bar", "rect").map((bar) => strengthIn(bar));

/** The steps of the key's ramp: the rectangles of the legend that stand for no series. */
const steps = (scene: Scene) => of(scene, "legend", "rect").filter((n) => n.key === undefined);

/** How wide and how tall each step of a key's ramp is. */
const rampSize = (scene: Scene) => steps(scene).map((step) => [step.width, step.height]);

/** How the line round a key's ramp is drawn. */
const rampFrame = (scene: Scene) =>
	of(scene, "legend", "path").map((path) => [path.stroke, path.strokeWidth, path.fill]);

/** The room a key's two numbers keep from its ramp: the least before its first step, the most after its last. */
function rampGaps(scene: Scene) {
	const words = of(scene, "legend", "text");
	const least = first(words);
	const most = first(words.slice(1));
	const from = first(steps(scene));
	const to = first(steps(scene).slice(-1));
	return {
		before: from.x - least.x - env.measure(least.text, TEXT.tick),
		after: most.x - to.x - to.width,
	};
}

// Vitest types its asymmetric matcher as any; toThrow reads the exception name and field.
const invalid = (field: string): Pick<ChartInputError, "field" | "name"> =>
	expect.objectContaining({ name: "ChartInputError", field }) as Pick<
		ChartInputError,
		"field" | "name"
	>;

describe("columns shaded by their value", () => {
	it("draws each column as strong as its value is far from zero, from three tenths to the deepest", () => {
		const scene = columnChart(table([[10, 40, 20, 30]]), { shade: true }, env);
		const drawn = strengths(scene);
		for (const [i, along] of [0.25, 1, 0.5, 0.75].entries())
			expect(drawn[i]).toBeCloseTo(owed(along), 9);
		expect(drawn[1]).toBeCloseTo(1, 9);
	});

	it("draws a value at zero at the least strength, not as nothing", () => {
		const scene = columnChart(table([[0, 40]], { rate: true }), { shade: true }, env);
		expect(strengths(scene)).toEqual([LEAST, DEEPEST]);
	});

	it("keeps one hue below zero, a loss as strong as a gain as far from zero", () => {
		const scene = columnChart(table([[-40, 40, 10]]), { shade: true }, env);
		const bars = of(scene, "bar", "rect");
		expect(new Set(bars.map((bar) => fillPaint(bar.fill)))).toEqual(new Set([seriesPaint(0)]));
		expect(bars.map((bar) => strengthIn(bar))).toEqual([DEEPEST, DEEPEST, owed(0.25)]);
	});

	it("draws a period still running as today, lighter, and shades the rest without it", () => {
		const given = table([[10, 40, 20, 90]], { running: true });
		const scene = columnChart(given, { shade: true }, env);
		expect(strengths(scene)).toEqual([owed(0.25), DEEPEST, owed(0.5), MARK.partialFill]);
		expect(of(scene, "bar", "rect").at(-1)?.dash).toBe(MARK.moment);
		expect(texts(scene, "legend")).toEqual(["$0", "$40"]);
	});

	it("says what it said unshaded", () => {
		const given = table([[10, 40, 20, 30]]);
		expect(columnChart(given, { shade: true }, env).summary).toBe(
			columnChart(given, {}, env).summary,
		);
	});

	it("is as today when shade is false", () => {
		const given = table([[10, 40, 20, 30]]);
		expect(columnChart(given, { shade: false }, env).nodes).toEqual(
			columnChart(given, {}, env).nodes,
		);
	});
});

describe("the key of shaded columns", () => {
	const header = { title: "Signups", subtitle: "By month" };
	const scene = columnChart(table([[10, 40, 20, 30]]), { ...header, shade: true }, env);

	it("names zero and the value furthest from zero, in the small grey words", () => {
		const words = of(scene, "legend", "text");
		expect(words.map((word) => word.text)).toEqual(["$0", "$40"]);
		for (const word of words)
			expect([word.size, word.fill, word.weight]).toEqual([
				TEXT.tick.size,
				TEXT.tick.fill,
				TEXT.tick.weight,
			]);
	});

	it("names a loss as it is written when it is the furthest from zero", () => {
		const loss = columnChart(table([[-40, 10]]), { shade: true }, env);
		expect(texts(loss, "legend")).toEqual([usd.tick(0), usd.tick(-40)]);
	});

	it("is a ramp of five steps of the columns' hue, from the least strength to the deepest", () => {
		const ramp = steps(scene);
		expect(ramp.map((step) => strengthIn(step))).toEqual(
			[0, 0.25, 0.5, 0.75, 1].map((a) => owed(a)),
		);
		expect(new Set(ramp.map((step) => fillPaint(step.fill)))).toEqual(new Set([seriesPaint(0)]));
	});

	it("stands under the header and over the plot, from the picture's left edge", () => {
		const marks = [...steps(scene), ...of(scene, "legend", "text")];
		const subtitle = first(of(scene, "header", "text").slice(1));
		const middle = scene.plot.y - SPACE.under - LINE.tick / 2;
		expect(Math.min(...marks.map((mark) => mark.x))).toBe(0);
		expect(of(scene, "legend", "text").map((word) => word.y)).toEqual([middle, middle]);
		expect(middle - LINE.tick / 2).toBeGreaterThanOrEqual(subtitle.y + TEXT.subtitle.size);
	});

	it("is the heatmap's key: a ramp as wide, as tall and of as many steps, in a hairline frame", () => {
		const grid = gridChart(
			{
				rows: [{ label: "A" }, { label: "B" }],
				columns: [{ label: "x" }, { label: "y" }],
				values: [
					[1, 2],
					[3, 4],
				],
			},
			// The grid's key of its best cell is no part of the ramp.
			{ measure: measure("Count"), best: false },
			env,
		);
		expect(rampSize(scene)).toEqual(rampSize(grid));
		expect(rampFrame(scene)).toEqual(rampFrame(grid));
		// The words stand as far from the ramp in both: before its first step, and after its last.
		expect(rampGaps(scene).before).toBeCloseTo(rampGaps(grid).before, 9);
		expect(rampGaps(scene).after).toBeCloseTo(rampGaps(grid).after, 9);
	});

	it.each([
		["a picture with room for it", 80, 2],
		["a picture too low for a plot under it", 60, 0],
	])("gives way before the plot does: %s", (_name, height, words) => {
		const low = columnChart(table([[10, 40, 20, 30]]), { shade: true }, sized(240, height));
		expect(count(low, "bar")).toBe(4);
		expect(of(low, "legend", "text")).toHaveLength(words);
		expect(strengths(low)[1]).toBe(DEEPEST);
	});

	it("is left out when every column is at zero: a ramp between two of one number says nothing", () => {
		const flat = columnChart(table([[0, 0, 0]], { rate: true }), { shade: true }, env);
		expect(count(flat, "legend")).toBe(0);
		expect(strengths(flat)).toEqual([LEAST, LEAST, LEAST]);
	});

	it("stands under the legend when the one series is named in one", () => {
		const named = columnChart(table([[10, 40, 20, 30]]), { shade: true, naming: "legend" }, env);
		const words = of(named, "legend", "text");
		const name = first(words);
		const least = first(words.slice(1));
		expect([name.text, least.text]).toEqual(["Series 1", "$0"]);
		expect(least.y - name.y).toBeGreaterThanOrEqual(LINE.tick);
	});
});

describe("what shaded columns refuse", () => {
	const two = table([
		[10, 20],
		[5, 5],
	]);

	it.each([
		["stacked", {}],
		["side by side", { arrange: "grouped" as const }],
		["as shares", { arrange: "share" as const }],
	])("two series, %s: colour then says which series", (_name, options) => {
		expect(() => columnChart(two, { ...options, shade: true }, env)).toThrow(invalid("shade"));
	});

	it("draws two series when shade is false", () => {
		expect(count(columnChart(two, { shade: false }, env), "bar")).toBe(4);
	});

	it("a shade that is neither true nor false", () => {
		// @ts-expect-error The runtime entry point checks JavaScript too.
		expect(() => columnChart(table([[1, 2]]), { shade: "deep" }, env)).toThrow(invalid("shade"));
	});
});
