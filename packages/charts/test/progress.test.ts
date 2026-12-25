import { describe, expect, it } from "vitest";
import { runsOf } from "../laws/scene-data";
import { type ChartInputError, measure, progressChart, type Scene } from "../src/index";
import { of, sized, stopsOf } from "./helpers";

// One case for each rule of a progress ring a law over all data cannot say: its words, what a
// pointer finds, its colours, what is drawn when there is no ring to draw, and each input refused.

const signups = measure("Signups", { whole: true });
const spend = measure("Spend", { currency: "USD", better: "down" });
const BOX = sized(56, 56);

/** What a ring draws past nothing: each mark's part and key. */
const marks = (scene: Scene) => scene.nodes.map((node) => [node.part, node.key]);

/** Where a ring's arc starts: the first point its path passes through. */
const startOf = (scene: Scene) => runsOf(of(scene, "bar", "path")[0]?.d ?? "")[0]?.vertices[0];

/** Vitest types its asymmetric matcher as any; toThrow reads the error's name and field. */
const invalid = (field: string): Pick<ChartInputError, "field" | "name"> =>
	expect.objectContaining({ name: "ChartInputError", field }) as Pick<
		ChartInputError,
		"field" | "name"
	>;

describe("a progress ring", () => {
	const scene = progressChart({ value: 360, goal: 500 }, { measure: signups }, BOX);

	it("recognizes an exact value past its limit even when both coordinates coincide", () => {
		const ring = progressChart(
			{ value: "9007199254740993", goal: "9007199254740992" },
			{ measure: spend },
			BOX,
		);
		expect(ring.summary).toContain(", over");
	});

	it("says the value, its share of the goal, and the goal", () => {
		expect(scene.summary).toBe("Progress of Signups. 360, 72% of Goal 500.");
	});

	it("is a track in Other's grey and an arc over it in the chart's colour, and nothing else: no header, no axis, no number", () => {
		expect(marks(scene)).toEqual([
			["band", "goal"],
			["bar", "value"],
		]);
		expect(of(scene, "band", "path").map((path) => path.fill)).toEqual(["--dd-other"]);
		expect(of(scene, "bar", "path").map((path) => path.fill)).toEqual(["--dd-series-1"]);
	});

	it("starts its arc at twelve o'clock, as wide as its box is across", () => {
		expect(startOf(scene)).toEqual({ x: 28, y: 0 });
		expect(scene.plot).toEqual({ x: 0, y: 0, width: 56, height: 56 });
	});

	it("is drawn in the middle of whatever box it is given, as wide as the box's shorter side", () => {
		const wide = progressChart({ value: 360, goal: 500 }, { measure: signups }, sized(120, 40));
		expect(wide.plot).toEqual({ x: 40, y: 0, width: 40, height: 40 });
	});

	it("takes the palette place it is given", () => {
		const drawn = progressChart({ value: 360, goal: 500 }, { measure: signups, slot: 3 }, BOX);
		expect(of(drawn, "bar", "path").map((path) => path.fill)).toEqual(["--dd-series-4"]);
	});

	it("tells a pointer the share, the value and the goal", () => {
		expect(stopsOf(scene)).toMatchObject([
			{
				key: "value",
				title: "72%",
				items: [
					{ key: "value", label: "Signups", value: "360", color: "--dd-series-1" },
					{ key: "goal", label: "Goal", value: "500", color: "--dd-other" },
				],
			},
		]);
	});

	it("says a share past the goal as it is, and never laps: the ring is whole", () => {
		const past = progressChart({ value: 560, goal: 500 }, { measure: signups }, BOX);
		expect(past.summary).toBe("Progress of Signups. 560, 112% of Goal 500.");
		expect(stopsOf(past)[0]?.title).toBe("112%");
		expect(of(past, "bar", "path").map((path) => path.fill)).toEqual(["--dd-series-1"]);
	});

	it("past a goal its measure says is a limit, is the bad colour and says over, in words too", () => {
		const over = progressChart({ value: 46_000, goal: 40_000 }, { measure: spend }, BOX);
		expect(of(over, "bar", "path").map((path) => path.fill)).toEqual(["--dd-danger"]);
		expect(stopsOf(over)[0]).toMatchObject({ title: "115%", note: "over" });
		expect(over.summary).toBe(
			"Progress of Spend. $46,000, 115% of Goal $40,000, over, which is worse.",
		);
	});

	it("within a limit is the chart's own colour, and says nothing of over", () => {
		const within = progressChart({ value: 31_000, goal: 40_000 }, { measure: spend }, BOX);
		expect(of(within, "bar", "path").map((path) => path.fill)).toEqual(["--dd-series-1"]);
		expect(stopsOf(within)[0]?.note).toBeUndefined();
		expect(within.summary).toBe("Progress of Spend. $31,000, 77.5% of Goal $40,000.");
	});

	it("writes a value given as decimal text with every digit", () => {
		const exact = progressChart(
			{ value: "9007199254740993.25", goal: "18014398509481986.5" },
			{ measure: measure("Revenue") },
			BOX,
		);
		expect(exact.summary).toBe(
			"Progress of Revenue. 9,007,199,254,740,993.25, 50% of Goal 18,014,398,509,481,986.5.",
		);
	});

	it("draws the track alone for a value of zero, and still tells a pointer", () => {
		const none = progressChart({ value: 0, goal: 500 }, { measure: signups }, BOX);
		expect(marks(none)).toEqual([["band", "goal"]]);
		expect(stopsOf(none)[0]?.title).toBe("0%");
	});

	it.each([
		["no value", { value: null, goal: 500 }, signups, "Progress of Signups. No value."],
		["no goal", { value: 360, goal: null }, signups, "Progress of Signups. 360. No goal."],
		[
			"a goal of zero",
			{ value: 360, goal: 0 },
			signups,
			"Progress of Signups. 360 against Goal 0.",
		],
		[
			"a goal below zero",
			{ value: 360, goal: -5 },
			signups,
			"Progress of Signups. 360 against Goal −5.",
		],
		[
			"a value below zero",
			{ value: -20, goal: 500 },
			signups,
			"Progress of Signups. −20 against Goal 500.",
		],
		[
			"a measure that does not add up",
			{ value: 4.2, goal: 5 },
			measure("Avg minutes", { additive: false }),
			"Progress of Avg minutes. 4.2 against Goal 5. Its values do not fill toward a goal, so no ring is drawn.",
		],
	])("draws no ring for %s, and keeps its words", (_name, given, reads, summary) => {
		const drawn = progressChart(given, { measure: reads }, BOX);
		expect(drawn.nodes).toEqual([]);
		expect(stopsOf(drawn)).toEqual([]);
		expect(drawn.summary).toBe(summary);
	});

	it("draws nothing in a box under the least a plot may be, and keeps its words", () => {
		const small = progressChart({ value: 360, goal: 500 }, { measure: signups }, sized(20, 20));
		expect(small.nodes).toEqual([]);
		expect(small.summary).toBe(scene.summary);
	});

	it.each([
		["a value that is not a number", { value: "many", goal: 500 }, {}, "value"],
		["an endless goal", { value: 1, goal: Number.POSITIVE_INFINITY }, {}, "goal"],
		["a key it does not take", { value: 1, goal: 2, target: 3 }, {}, "target"],
		["data that is no object", 360, {}, "data"],
		["an option it does not take", { value: 1, goal: 2 }, { title: "Signups" }, "options.title"],
		["a palette place between two", { value: 1, goal: 2 }, { slot: 1.5 }, "slot"],
		["no measure", { value: 1, goal: 2 }, { measure: undefined }, "measure"],
	])("refuses %s", (_name, given, options, field) => {
		// A host calling from JavaScript can send any shape: the cast stands for that.
		const asked = { measure: signups, ...options } as never;
		const draw = () => progressChart(given as never, asked, BOX);
		expect(draw).toThrow(invalid(field));
	});
});
