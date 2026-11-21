import { describe, expect, it } from "vitest";
import { ENGLISH, type Measure, MUTED, measure, type StatOptions, statChart } from "../src/index";
import { env, first, sized, stopsOf, table, textRuns, texts, usd } from "./helpers";

// One case for each rule a stat keeps that a law over all data cannot say: which periods its
// course leaves out; how its change is written by room and said, for a share (two that read
// alike too), from zero and from below it; what it is read against when that has no name; and
// a host's own words, empty ones too.

describe("its course", () => {
	it.each([
		["whole periods all", table([[10, 20, 30, 12]]), 4],
		["a period still running without it", table([[10, 20, 30, 12]], { running: true }), 3],
		[
			"a period the data starts part of the way into without it",
			table([[4, 20, 30, 40]], { late: true }),
			3,
		],
	])("draws %s", (_name, given, stops) => {
		const scene = statChart(given, { title: "MRR", measure: usd, value: 30 }, env);
		expect(stopsOf(scene)).toHaveLength(stops);
	});
});

const up = measure("Signups", { better: "up" });
const down = measure("Churn", { better: "down" });
const neither = measure("Tickets");

describe("its change", () => {
	it("is a fall between two values under a hundredth, each written by its first figures and never as zero", () => {
		const options = { title: "p50", measure: down, value: 0.0031, against: 0.0042 };
		const scene = statChart(undefined, { ...options, againstLabel: "last week" }, env);
		expect(scene.summary).toContain("0.0031");
		expect(scene.summary).not.toContain("No change");
		expect(first(texts(scene, "change"))).toBe("↓ 26% vs last week");
	});

	it.each([
		["all of it when it fits", 240, "↑ 10% vs last month"],
		["its arrow and how far alone when what it is against does not fit", 100, "↑ 10%"],
		["none of it when even those do not fit", 30, undefined],
	])("is written %s", (_name, width, written) => {
		const options = {
			title: "T",
			measure: up,
			value: 110,
			against: 100,
			againstLabel: "last month",
		};
		const [change] = texts(statChart(undefined, options, sized(width, 200)), "change");
		expect(change).toBe(written);
	});

	const profit = measure("Profit", { currency: "USD" });
	const month = { against: 100, againstLabel: "last month" };
	it.each([
		["better", up, 110, month, "Up 10% vs last month, which is better."],
		["worse", up, 90, month, "Down 10% vs last month, which is worse."],
		["better when down is", down, 90, month, "Down 10% vs last month, which is better."],
		["neither", neither, 110, month, "Up 10% vs last month."],
		["no change", up, 100, month, "No change vs last month."],
		["two numbers that read alike", up, 100.001, month, "No change vs last month."],
		[
			"from zero, with no amount",
			up,
			5,
			{ ...month, against: 0 },
			"Up vs last month, which is better.",
		],
		["from below zero, with no percent", profit, -100, { against: -50 }, "Down vs −$50."],
	])("is said in words in the summary: %s", (_name, of, value, options, words) => {
		const given = { title: "This month", measure: of, value, ...options };
		expect(statChart(undefined, given, env).summary).toContain(words);
	});
});

/** A stat of churn, a share: 3.0% read against 4.0%. */
const churn = (options: Partial<StatOptions>) =>
	statChart(
		undefined,
		{
			title: "Churn",
			measure: measure("Churn", { percent: true, better: "down" }),
			value: 0.03,
			against: 0.04,
			...options,
		},
		env,
	);

/** A change in points, as a host writes it: the arrow says which way. */
const points = (change: number) => `${String(Math.round(Math.abs(change) * 100))} pt`;

describe("the change of a share", () => {
	it.each([
		["without a way to write points, is its arrow and what it is against", {}, "↓ vs 4.0%"],
		["with one, is written in points", { points }, "↓ 1 pt vs 4.0%"],
	])("%s, never a percent of a percent", (_name, options, said) => {
		expect(texts(churn(options), "change")).toEqual([said]);
	});
});

/** A share written in whole percents, where up is better: 40.04% and 40.06% are both "40%". */
const wholePercent: Measure = {
	...measure("Share", { percent: true, better: "up" }),
	text: (value: number) => `${String(Math.round(value * 100))}%`,
};

describe("the change of a share whose two numbers read alike", () => {
	it.each([
		["with no way to write points", {}],
		["with one", { points }],
	])("%s is level and grey, never an arrow", (_name, options) => {
		const scene = statChart(
			undefined,
			{ title: "Share", measure: wholePercent, value: 0.4006, against: 0.4004, ...options },
			env,
		);
		expect(first(textRuns(scene, "change"))).toMatchObject({ text: "→", fill: MUTED });
		expect(scene.summary).toContain("No change vs 40%.");
	});
});

/** A stat of revenue, $1,100, with any other options. */
const revenue = (options: Partial<StatOptions>, room = env) =>
	statChart(undefined, { title: "MRR", measure: usd, value: 1100, ...options }, room);

describe("what it is read against", () => {
	it("is its value when it has no name, in the picture and the summary", () => {
		const scene = revenue({ against: 1000 });
		expect(texts(scene, "change")).toEqual(["↑ 10% vs $1,000"]);
		expect(scene.summary).toContain("Up 10% vs $1,000.");
	});
});

describe("a host's own words", () => {
	it("that are empty are no words: the measure writes the number", () => {
		const scene = revenue({ text: "" });
		expect(texts(scene, "value")).toEqual(["$1,100"]);
		expect(scene.summary).toBe("Stat of Revenue, $1,100.");
	});

	it("in another language are the words its change is read against with", () => {
		const words = { ...ENGLISH, versus: (what: string) => `gegenüber ${what}` };
		const german = revenue({ against: 1000, againstLabel: "letzter Monat" }, { ...env, words });
		expect(texts(german, "change")).toEqual(["↑ 10% gegenüber letzter Monat"]);
	});
});
