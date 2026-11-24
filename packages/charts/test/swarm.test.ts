import { describe, expect, it } from "vitest";
import {
	measure,
	type Scene,
	type SwarmOptions,
	type SwarmPoint,
	swarmChart,
	type Value,
} from "../src/index";
import { env, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a swarm that a law over all data cannot say: the exact words of its
// summary, what a pointer is told at a dot, the median's words, which names it writes, how it
// bends when there is no room, and the input it refuses. A crowded swarm's own rules, its
// handfuls and the medians' names it gives up, are in `swarm-crowded.test.ts`.

const score = measure("Health score", { whole: true });
const mrr = measure("MRR", { currency: "USD" });

/** Six accounts in two plans, one with no value. */
const ACCOUNTS: SwarmPoint<Value>[] = [
	{ key: "a", label: "Amber Labs", value: 92, group: "Pro" },
	{ key: "b", label: "Birch Works", value: 71, group: "Pro" },
	{ key: "c", label: "Cobalt Freight", value: 64, group: "Pro" },
	{ key: "d", label: "Delta Studio", value: 18, group: "Starter" },
	{ key: "e", label: "Ember Health", value: 55, group: "Starter" },
	{ key: "f", label: "Fjord Foods", value: 60, group: "Starter" },
	{ key: "g", label: "Granite Cloud", value: null, group: "Starter" },
];

const UNGROUPED = ACCOUNTS.map(({ group: _group, ...p }) => p);

/** A swarm of the accounts, with these options. */
const drawn = (options: Partial<SwarmOptions>, points = ACCOUNTS, room = env): Scene =>
	swarmChart(points, { measure: score, ...options }, room);

/** The names written beside dots: a row's name has no halo. */
const dotNames = (scene: Scene) =>
	of(scene, "name", "text")
		.filter((n) => n.halo === true)
		.map((n) => n.text);

describe("a swarm says", () => {
	it.each([
		[
			"its groups, median, ends and what had no value",
			drawn({}),
			"Swarm of Health score, 7 points in 2 groups. Median: 62. Lowest: Delta Studio, 18. Highest: Amber Labs, 92. No value: 1 point.",
		],
		[
			"no groups when it has none",
			drawn({}, UNGROUPED),
			"Swarm of Health score, 7 points. Median: 62. Lowest: Delta Studio, 18. Highest: Amber Labs, 92. No value: 1 point.",
		],
		[
			"what is in focus",
			drawn({ focus: ["d", "a"] }),
			"Swarm of Health score, 7 points in 2 groups. Median: 62. Lowest: Delta Studio, 18. Highest: Amber Labs, 92. In focus: Delta Studio, Amber Labs. No value: 1 point.",
		],
		[
			"a point in focus that has no value, and so no dot",
			drawn({ focus: ["d", "g"] }),
			"Swarm of Health score, 7 points in 2 groups. Median: 62. Lowest: Delta Studio, 18. Highest: Amber Labs, 92. In focus: Delta Studio, Granite Cloud (no value). No value: 1 point.",
		],
	])("%s", (_case, scene, words) => {
		expect(scene.summary).toBe(words);
	});
});

/** Three deals in each of some regions, as MRR. */
const regions = (medians: readonly number[]) =>
	medians.flatMap((median, r) =>
		[median - 900, median, median + 7000].map((value, i) => ({
			key: `r${String(r)}-${String(i)}`,
			label: `Deal ${String(r)}-${String(i)}`,
			value,
			group: `Region ${String(r)}`,
		})),
	);

describe("a swarm draws", () => {
	it("a dashed median line in each row of three or more, named in its lane with its value", () => {
		const scene = drawn({});
		expect(texts(scene, "reference")).toEqual(["median 71", "median 55"]);
		expect(of(scene, "reference", "line").map((l) => l.dash)).toEqual(["4 4", "4 4"]);
	});

	it.each([
		["short, as the axis writes it", [20_361.5], ["median $20.4K"]],
		[
			"in full when short it would read as another row's",
			[20_380, 20_361.5],
			["median $20,380", "median $20,361.50"],
		],
	])("each median %s", (_case, medians, words) => {
		const scene = swarmChart(regions(medians), { measure: mrr }, sized(640, 300));
		expect(texts(scene, "reference")).toEqual(words);
	});

	it("the highest median's row first, and the rows' names at the left", () => {
		expect(of(drawn({}), "name", "text").map((n) => n.text)).toEqual(["Pro", "Starter"]);
	});

	it.each([
		["no names by default", drawn({}), []],
		["the names in focus", drawn({ focus: ["e"] }), ["Ember Health"]],
		[
			"the ends of each row when asked",
			drawn({ label: "ends" }, UNGROUPED),
			["Delta Studio", "Amber Labs"],
		],
	])("%s", (_case, scene, names) => {
		expect(dotNames(scene)).toEqual(names);
	});

	it("out of focus grey, and each row its own colour only when asked", () => {
		const fills = (scene: Scene) => [...new Set(of(scene, "dot", "circle").map((d) => d.fill))];
		expect(fills(drawn({}))).toEqual(["--dd-series-1"]);
		expect(fills(drawn({ colors: "group" }))).toEqual(["--dd-series-1", "--dd-series-2"]);
		expect(fills(drawn({ focus: ["a"], slot: 2 }))).toEqual(["--dd-other", "--dd-series-3"]);
	});

	it("each dot's area by its size, and a dot with no size hollow and counted", () => {
		const points = [10, 1000, 4000, null].map((size, i) => ({
			key: `s${String(i)}`,
			label: `S${String(i)}`,
			value: 10 + i * 20,
			size,
		}));
		const scene = swarmChart(points, { measure: score, size: mrr }, env);
		const radii = of(scene, "dot", "circle")
			.slice(0, 3)
			.map((d) => d.r);
		expect(new Set(radii).size).toBe(3);
		expect(radii).toEqual(radii.toSorted((a, b) => a - b));
		expect(of(scene, "dot", "circle").at(-1)?.fill).toBe("--dd-surface");
		expect(scene.summary).toBe(
			"Swarm of Health score, 4 points, sized by MRR. Median: 40. Lowest: S0, 10. Highest: S3, 70. No value: 1 point with no size.",
		);
	});
});

describe("a pointer at a swarm's dot", () => {
	it("is told its name, its value and its group", () => {
		expect(stopsOf(drawn({})).find((s) => s.key === "d")).toMatchObject({
			title: "Delta Studio",
			items: [
				{ key: "value", label: "Health score", value: "18" },
				{ key: "group", label: "Group", value: "Starter" },
			],
		});
	});

	it("is told a value given as decimal text with every digit, and so is the summary", () => {
		const exact = swarmChart(
			[
				{ key: "a", label: "Big", value: "9007199254740993.25", size: "9007199254740993.75" },
				{ key: "b", label: "Small", value: 1, size: 1 },
			],
			{ measure: measure("Revenue"), size: measure("Seats") },
			env,
		);
		expect(stopsOf(exact).find((s) => s.key === "a")?.items).toMatchObject([
			{ key: "value", value: "9,007,199,254,740,993.25" },
			{ key: "size", value: "9,007,199,254,740,993.75" },
		]);
		expect(exact.summary).toContain("Highest: Big, 9,007,199,254,740,993.25.");
	});

	it("names the points in focus that have no value in one order, whatever order they came in", () => {
		const points = [
			{ key: "b", label: "Birch", value: null },
			{ key: "a", label: "Amber", value: null },
			{ key: "c", label: "Cedar", value: 5 },
		];
		const said = (given: typeof points) =>
			swarmChart(given, { measure: score, focus: ["a", "b"] }, env).summary;
		expect(said(points)).toBe(said(points.toReversed()));
		expect(said(points)).toContain("In focus: Amber (no value), Birch (no value).");
	});

	it("is told its size when the dots show sizes", () => {
		const points = [
			{ label: "One", value: 1, size: 40 },
			{ label: "Two", value: 2, size: 2000 },
		];
		const stop = stopsOf(swarmChart(points, { measure: score, size: mrr }, env))[0];
		expect(stop?.items.map((i) => [i.key, i.value])).toEqual([
			["value", "1"],
			["size", "$40"],
		]);
	});
});

describe("a swarm with too little", () => {
	it.each([
		["no point with a value", drawn({}, [{ label: "A", value: null }])],
		["no room", drawn({ title: "A title" }, ACCOUNTS, sized(120, 60))],
	])("%s is its header alone, and still says what it was given", (_case, scene) => {
		expect(of(scene, "dot", "circle")).toEqual([]);
		expect(stopsOf(scene)).toEqual([]);
		expect(scene.summary).toMatch(/^Swarm of Health score, \d+ points?/u);
	});
});

describe("a swarm refuses", () => {
	it.each([
		["an option it does not take", { fokus: ["a"] }, "options.fokus"],
		["names chosen in a way it does not know", { label: "all" }, "label"],
		["colours chosen in a way it does not know", { colors: "rainbow" }, "colors"],
		["a word for its points that is not text", { unit: 5 }, "unit"],
		["a focus on a key no point has, at its place", { focus: ["a", "zz"] }, "focus[1]"],
	])("%s", (_case, options, field) => {
		// Refused input is what a JavaScript caller may send past the types.
		const asked = { measure: score, ...options } as unknown as SwarmOptions;
		expect(() => swarmChart(ACCOUNTS, asked, env)).toThrow(expect.objectContaining({ field }));
	});

	it("a value that is endless, at its path", () => {
		const points = [
			{ label: "A", value: 1 },
			{ label: "B", value: Number.POSITIVE_INFINITY },
		];
		expect(() => swarmChart(points, { measure: score }, env)).toThrow(
			expect.objectContaining({ field: "points[1].value" }),
		);
	});
});
