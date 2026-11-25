import { describe, expect, it } from "vitest";
import {
	BAD,
	type FunnelStep,
	funnelChart,
	GOOD,
	MUTED,
	measure,
	type Scene,
	type Value,
} from "../src/index";
import { TEXT } from "../src/theme";
import { env, first, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a funnel that a law over all data cannot say: how the step that lost
// the most is marked, by the measure's better way, which way a rate's arrow points, what the
// tooltip and the summary say, and what a step with no value, a first step of zero, a step below
// zero, a rate that reads as 100% and a funnel with no value at all show.

const people = measure("People", { whole: true });
const draw = (steps: readonly FunnelStep<Value>[], room = env, how = people): Scene =>
	funnelChart(steps, { measure: how }, room);

/** The words between the rows: every conversion, the leak among them, top to bottom. */
const conversions = (scene: Scene) =>
	of(scene, "rate", "text")
		.concat(of(scene, "leak", "text"))
		.toSorted((a, b) => a.y - b.y)
		.map((n) => n.text);

/** Where the zero line starts and ends down the rows, and where the rows drawn start and end. */
function zeroAndRows(scene: Scene) {
	const zero = first(of(scene, "zero", "line"));
	const bands = stopsOf(scene).flatMap((s) => s.band ?? []);
	const top = first(bands).y;
	const last = bands.at(-1) ?? first(bands);
	return { zero: [zero.y1, zero.y2], rows: [top, last.y + last.height] };
}

/** The words between the rows with how they are set. */
const setIn = (scene: Scene) =>
	of(scene, "rate", "text").map((n) => ({ text: n.text, fill: n.fill, weight: n.weight }));

const SIGNUPS = [
	{ label: "Visited pricing", value: 1000 },
	{ label: "Started trial", value: 500 },
	{ label: "Added a teammate", value: 100 },
	{ label: "Paid", value: 80 },
];

const GAPPED = [
	{ label: "Visited pricing", value: 1000 },
	{ label: "Started trial", value: null },
	...SIGNUPS.slice(2),
];

describe("a funnel", () => {
	const scene = draw(SIGNUPS);

	it("draws one zero line from the top of the first row to the foot of the last", () => {
		expect(of(scene, "zero", "line")).toHaveLength(1);
		const { zero, rows } = zeroAndRows(scene);
		expect(zero).toEqual(rows);
	});

	it("marks the step that lost the most in words, and the others plainly", () => {
		expect(texts(scene, "leak")).toEqual(["↓ 20% continue · largest drop"]);
		expect(texts(scene, "rate")).toEqual(["↓ 50% continue", "↓ 80% continue"]);
	});

	it.each([
		[
			"red with a value's weight, and worse, when more is better",
			{ better: "up" as const },
			{ fill: BAD, weight: TEXT.value.weight },
			"20% continue, which is worse.",
		],
		[
			"green, and better, when fewer is better",
			{ better: "down" as const },
			{ fill: GOOD, weight: TEXT.value.weight },
			"20% continue, which is better.",
		],
		[
			"in the tick's style, and neither, when no way is better",
			{},
			{ fill: MUTED, weight: TEXT.tick.weight },
			"20% continue.",
		],
	])("colours and says the largest drop %s", (_name, style, look, said) => {
		const drawn = draw(SIGNUPS, env, measure("People", style));
		const leak = first(of(drawn, "leak", "text"));
		expect({ fill: leak.fill, weight: leak.weight }).toEqual(look);
		expect(drawn.summary).toContain(said);
	});

	it("writes the largest drop like any other step when its words do not fit", () => {
		const narrow = draw(SIGNUPS, sized(240, 320), measure("People", { better: "up" }));
		expect(of(narrow, "leak", "text")).toEqual([]);
		expect(setIn(narrow)).toContainEqual({
			text: "↓ 20% continue",
			fill: MUTED,
			weight: TEXT.tick.weight,
		});
	});

	it("reads each value against the first step and the one before, in its tooltip", () => {
		const stops = stopsOf(scene);
		expect(stops.map((s) => s.key)).toEqual(SIGNUPS.map((s) => s.label));
		expect(stops.map((s) => s.items[0]?.key)).toEqual(["value", "value", "value", "value"]);
		expect(stops.map((s) => s.items[0]?.aside)).toEqual([
			undefined,
			"50% of the first step",
			"10% of the first step, 20% of the step before",
			"8.0% of the first step, 80% of the step before",
		]);
	});

	it("shows a step with no value by its name alone, and works out nothing across it", () => {
		const gap = draw(GAPPED);
		expect(texts(gap, "name")).toHaveLength(4);
		expect(of(gap, "bar", "rect")).toHaveLength(3);
		// A rate not known could be the lowest, so no step is marked as the largest drop.
		expect(conversions(gap)).toEqual(["↓ 80% continue"]);
		expect(gap.hover?.stops[1]?.items).toEqual([]);
	});

	it("marks nothing when no step dropped, and points each arrow the way it went", () => {
		const grew = draw([
			{ label: "A", value: 100 },
			{ label: "B", value: 120 },
			{ label: "C", value: 120 },
			{ label: "D", value: 150 },
		]);
		expect(conversions(grew)).toEqual(["↑ 120% continue", "100% continue", "↑ 125% continue"]);
		expect(of(grew, "leak", "text")).toEqual([]);
		expect(grew.summary).not.toContain("drop");
	});

	it("writes a rate a hair under the whole to the places that tell it from 100%, and marks no drop of two that read alike", () => {
		const flat = draw([
			{ label: "A", value: 1000.2 },
			{ label: "B", value: 1000 },
			{ label: "C", value: 999.8 },
		]);
		expect(conversions(flat)).toEqual(["↓ 99.98% continue", "↓ 99.98% continue"]);
		expect(of(flat, "leak", "text")).toEqual([]);
		expect(flat.summary).toBe("Funnel of People, 3 steps. Overall: A to C, 99.96% continue.");
	});

	it("writes a rate of the whole as 100% with no arrow, and marks no drop for it", () => {
		const flat = draw([
			{ label: "A", value: 1000 },
			{ label: "B", value: 1000 },
		]);
		expect(conversions(flat)).toEqual(["100% continue"]);
		expect(of(flat, "leak", "text")).toEqual([]);
	});

	it("marks no drop between steps whose numbers read alike, whatever their rates", () => {
		const cents = draw(
			[
				{ label: "Item 1", value: 1000.001 },
				{ label: "Item 2", value: 1000.004 },
				{ label: "Item 3", value: 1000.002 },
				{ label: "Item 4", value: 1000.003 },
			],
			env,
			measure("Spend", { currency: "USD", better: "up" }),
		);
		expect(texts(cents, "value")).toEqual(["$1,000", "$1,000", "$1,000", "$1,000"]);
		expect(of(cents, "leak", "text")).toEqual([]);
		expect(cents.summary).toBe(
			"Funnel of Spend, 4 steps. Overall: Item 1 to Item 4, 100% continue.",
		);
	});

	it("writes the share of all from the third step on, in ink on the pale remainder and grey past it", () => {
		const shares = of(draw(SIGNUPS), "share", "text").map((n) => [n.text, n.fill]);
		expect(shares).toEqual([
			["10% of all", TEXT.value.fill],
			["8.0% of all", TEXT.tick.fill],
		]);
	});

	it("leaves the share out when it does not fit, and keeps the value", () => {
		const narrow = draw(
			[
				{ label: "A", value: 1000 },
				{ label: "B", value: 990 },
			],
			sized(240, 320),
		);
		expect(texts(narrow, "value")).toEqual(["1,000", "990"]);
		expect(texts(narrow, "share")).toEqual([]);
	});

	it("writes no number at all when the widest has no room, so no step's number stands alone", () => {
		const thin = draw(SIGNUPS, sized(150, 320));
		expect(of(thin, "bar", "rect")).toHaveLength(4);
		expect(texts(thin, "value")).toEqual([]);
		expect(texts(thin, "share")).toEqual([]);
	});

	it("takes a step below zero as missing, in the picture and in the words", () => {
		const below = draw([
			{ label: "A", value: 100 },
			{ label: "B", value: -60 },
		]);
		expect(of(below, "bar", "rect")).toHaveLength(1);
		expect(below.summary).toBe(
			"Funnel of People, 2 steps. Overall: A to B, not known, as B has no value. No value: 1 step.",
		);
	});
});

describe("a funnel's summary", () => {
	it.each([
		[
			"names the overall share and the largest drop",
			SIGNUPS,
			"Funnel of People, 4 steps. Overall: Visited pricing to Paid, 8.0% continue. Largest drop: Started trial to Added a teammate, 20% continue.",
		],
		["counts one step as one", [{ label: "Visited", value: 10 }], "Funnel of People, 1 step."],
		[
			"says a first step of zero is zero",
			[
				{ label: "A", value: 0 },
				{ label: "B", value: 0 },
			],
			"Funnel of People, 2 steps. Overall: A to B, not known, as A is zero.",
		],
		[
			"says which end has no value, names no drop past a rate not known, and counts the steps with none",
			[...SIGNUPS, { label: "Renewed", value: null }],
			"Funnel of People, 5 steps. Overall: Visited pricing to Renewed, not known, as Renewed has no value. No value: 1 step.",
		],
		[
			"says why the overall share is not known when no step has a value",
			[
				{ label: "A", value: null },
				{ label: "B", value: Number.NaN },
			],
			"Funnel of People, 2 steps. Overall: A to B, not known, as A has no value. No value: 2 steps.",
		],
		[
			"names no largest drop when the lowest two rates read alike",
			[
				{ label: "A", value: 1000 },
				{ label: "B", value: 500 },
				{ label: "C", value: 250.2 },
			],
			"Funnel of People, 3 steps. Overall: A to C, 25% continue.",
		],
		[
			"counts the steps there was no room for",
			Array.from({ length: 20 }, (_v, i) => ({ label: `S${String(i)}`, value: 100 })),
			"Funnel of People, 20 steps, 7 shown. Overall: S0 to S19, 100% continue.",
		],
	])("%s", (_name, steps, said) => {
		expect(draw(steps, sized(640, 160)).summary).toBe(said);
	});
});
