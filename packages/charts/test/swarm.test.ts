import { describe, expect, it } from "vitest";
import {
	ENGLISH,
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
			"Swarm of Health score, 7 points in 2 groups. Median: 62. Lowest: Delta Studio, 18. Highest: Amber Labs, 92. No value: Granite Cloud.",
		],
		[
			"no groups when it has none",
			drawn({}, UNGROUPED),
			"Swarm of Health score, 7 points. Median: 62. Lowest: Delta Studio, 18. Highest: Amber Labs, 92. No value: Granite Cloud.",
		],
		[
			"what is in focus",
			drawn({ focus: ["d", "a"] }),
			"Swarm of Health score, 7 points in 2 groups. Median: 62. Lowest: Delta Studio, 18. Highest: Amber Labs, 92. In focus: Delta Studio, Amber Labs. No value: Granite Cloud.",
		],
		[
			"a point in focus that has no value, and so no dot",
			drawn({ focus: ["d", "g"] }),
			"Swarm of Health score, 7 points in 2 groups. Median: 62. Lowest: Delta Studio, 18. Highest: Amber Labs, 92. In focus: Delta Studio, Granite Cloud (no value). No value: Granite Cloud.",
		],
		[
			"each end's value and, when points tie there, each of them by name, in the order of their keys",
			swarmChart(
				[
					{ key: "b", label: "Birch", value: 94 },
					{ key: "a", label: "Amber", value: 94 },
					{ key: "c", label: "Cedar", value: 70 },
					{ key: "e", label: "Ember", value: 12 },
					{ key: "d", label: "Delta", value: 12 },
				],
				{ measure: score },
				env,
			),
			"Swarm of Health score, 5 points. Median: 70. Lowest: 12 (Delta, Ember). Highest: 94 (Amber, Birch).",
		],
		[
			"the first few points tied at an end, and how many more",
			swarmChart(
				[0, 0, 0, 0, 0, 0, 5].map((value, i) => ({ label: `P${String(i)}`, value })),
				{ measure: score },
				env,
			),
			"Swarm of Health score, 7 points. Median: 0. Lowest: 0 (P0, P1, P2, P3, and 2 more). Highest: P6, 5.",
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

	it("each dot's area by its size, and a dot with no size hollow and counted apart from those with no value", () => {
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
			"Swarm of Health score, 4 points, sized by MRR. Median: 40. Lowest: S0, 10. Highest: S3, 70. Drawn hollow, no MRR: 1 point.",
		);
	});

	it("a size below zero as below zero, with its value, drawn hollow as one with no size is, and each apart", () => {
		const points = [10, 1000, -5, null, 4000].map((size, i) => ({
			key: `s${String(i)}`,
			label: `S${String(i)}`,
			value: 10 + i * 20,
			size,
		}));
		const scene = swarmChart(points, { measure: score, size: mrr }, env);
		const fills = Object.fromEntries(of(scene, "dot", "circle").map((d) => [d.key, d.fill]));
		expect(fills).toMatchObject({ s2: "--dd-surface", s3: "--dd-surface" });
		expect(scene.summary).toBe(
			"Swarm of Health score, 5 points, sized by MRR. Median: 50. Lowest: S0, 10. Highest: S4, 90. Drawn hollow, no MRR: 1 point. Drawn hollow, MRR below zero: S2, −$5.",
		);
		expect(stopsOf(scene).find((stop) => stop.key === "s2")?.items).toMatchObject([
			{ key: "value", value: "50" },
			{ key: "size", value: "−$5", aside: "below zero, not drawn" },
		]);
	});
});

/** Forty accounts sized by MRR from $200 to $6,050, scores spread over the axis. */
const SIZED = Array.from({ length: 40 }, (_v, i) => ({
	key: `k${String(i)}`,
	label: `A${String(i)}`,
	value: 20 + ((i * 37) % 70),
	size: 200 + i * 150,
}));

/** The same accounts, the eighth with no MRR, so its dot is hollow. */
const RINGED = SIZED.map((p, i) => (i === 7 ? { ...p, size: null } : p));

/** Those, the tenth with an MRR below zero, so hollow too. */
const BELOW = RINGED.map((p, i) => (i === 9 ? { ...p, size: -40 } : p));

describe("a sized swarm's key under its axis", () => {
	it.each([
		[
			"two dots, a small round value and the round value under the largest, then the size's name",
			640,
			["$200", "$6K"],
			"MRR",
		],
		["the size's name in words when the dots find no room", 180, [], "Dot area: MRR"],
	])("%s", (_case, width, values, words) => {
		const scene = swarmChart(SIZED, { measure: score, size: mrr }, sized(width, 240));
		expect(texts(scene, "legend")).toEqual(values);
		expect(of(scene, "legend", "circle")).toHaveLength(values.length);
		expect(texts(scene, "more")).toEqual([words]);
	});

	it("draws the smaller value's dot smaller, each in the chart's own colour", () => {
		const key = of(
			swarmChart(SIZED, { measure: score, size: mrr }, sized(640, 240)),
			"legend",
			"circle",
		);
		expect(key.map((d) => d.r)).toEqual(key.map((d) => d.r).toSorted((a, b) => a - b));
		expect(key.map((d) => d.fill)).toEqual(["--dd-series-1", "--dd-series-1"]);
	});

	it("says the size in the host's words", () => {
		const room = {
			...sized(180, 240),
			words: { ...ENGLISH, dotArea: (name: string) => `Fläche: ${name}` },
		};
		expect(texts(swarmChart(SIZED, { measure: score, size: mrr }, room), "more")).toEqual([
			"Fläche: MRR",
		]);
	});

	it.each([
		[
			"a ring and what it stands for after the size's name",
			640,
			["$200", "$6K"],
			1,
			["MRR", "no MRR"],
		],
		[
			"the ring and its words after the size's name in words, when the dots find no room",
			260,
			[],
			1,
			["Dot area: MRR", "no MRR"],
		],
		[
			"the ring and its words, before the size's name, when both find no room",
			200,
			[],
			1,
			["no MRR"],
		],
	])(
		"says what a hollow dot is, a point with no size: %s",
		(_case, width, values, rings, words) => {
			const scene = swarmChart(RINGED, { measure: score, size: mrr }, sized(width, 240));
			const hollow = of(scene, "legend", "circle").filter((c) => c.fill === "--dd-surface");
			expect(texts(scene, "legend")).toEqual(values);
			expect(hollow).toHaveLength(rings);
			expect(texts(scene, "more")).toEqual(words);
		},
	);

	it.each([
		["a ring and what it stands for", 640, ["MRR", "no MRR, MRR below zero"]],
		[
			"the ring and its words alone, when the dots and the ring find no room together",
			260,
			["no MRR, MRR below zero"],
		],
	])(
		"says what a hollow dot is, a point with no size or one below zero: %s",
		(_case, width, words) => {
			const scene = swarmChart(BELOW, { measure: score, size: mrr }, sized(width, 240));
			expect(texts(scene, "more")).toEqual(words);
		},
	);

	it("is not drawn when the dots are not sized", () => {
		const points = SIZED.map((p) => ({ key: p.key, label: p.label, value: p.value }));
		const scene = swarmChart(points, { measure: score }, sized(640, 240));
		expect([...of(scene, "legend", "circle"), ...texts(scene, "legend")]).toEqual([]);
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

	it.each([
		[
			"the middle point's, of an odd count",
			["9007199254740993.25", "9007199254740995.5", "1"],
			"9,007,199,254,740,993.25",
		],
		[
			"halfway between the two middle points, of an even count",
			["9007199254740993", "9007199254740996", "1", "9007199254740999"],
			"9,007,199,254,740,994.5",
		],
		[
			"a value given as a number beside text, as a reader reads it",
			["9007199254740993.5", 1, 3],
			"3",
		],
	])(
		"writes its median with every digit when the points carry text: %s",
		(_case, values, median) => {
			const points = values.map((value, i) => ({
				key: `p${String(i)}`,
				label: `P${String(i)}`,
				value,
			}));
			const scene = swarmChart(points, { measure: measure("Revenue") }, env);
			expect(scene.summary).toContain(`Median: ${median}.`);
		},
	);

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
		["a palette place given as text", { slot: "1" }, "slot"],
		["a palette place below the first", { slot: -1 }, "slot"],
		["a palette place between two", { slot: 1.5 }, "slot"],
		["a palette place past the last", { slot: 9 }, "slot"],
	])("%s", (_case, options, field) => {
		// Refused input is what a JavaScript caller may send past the types.
		const asked = { measure: score, ...options } as unknown as SwarmOptions;
		expect(() => swarmChart(ACCOUNTS, asked, env)).toThrow(expect.objectContaining({ field }));
	});

	it("two points of one key, at the second's key, naming the first", () => {
		// A point is found by its key (a focus, a host's onSelect); its label is its key when it has none.
		const points = [
			{ label: "Amber Labs", value: 1 },
			{ label: "Birch Works", value: 2 },
			{ label: "Amber Labs", value: 3 },
		];
		expect(() => swarmChart(points, { measure: score, focus: ["Amber Labs"] }, env)).toThrow(
			expect.objectContaining({
				field: "points[2].key",
				message: 'points[2].key: Expected a key no other point has; points[0] has "Amber Labs".',
			}),
		);
	});

	it("points that carry sizes, with no measure to draw them by, naming the option to pass", () => {
		const points = [
			{ label: "A", value: 1 },
			{ label: "B", value: 2, size: 40 },
		];
		expect(() => swarmChart(points, { measure: score }, env)).toThrow(
			expect.objectContaining({
				field: "size",
				message:
					"size: Expected a measure for the points' sizes: points[1] has a size. Pass size: measure(\"…\") to draw them, or leave the points' size out.",
			}),
		);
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
