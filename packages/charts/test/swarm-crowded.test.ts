import { describe, expect, it } from "vitest";
import { measure, type Scene, type SwarmOptions, type SwarmPoint, swarmChart } from "../src/index";
import { of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a crowded swarm that a law over all data cannot say: how it gives
// up the medians' names before it gives up one point a dot, how many points a handful holds and
// what it says of them, under the plot and to a pointer, and how it bends when rows run out.

const score = measure("Health score", { whole: true });

/** A swarm of some points, with these options. */
const drawn = (
	options: Partial<SwarmOptions>,
	points: readonly SwarmPoint[],
	room = sized(640, 120),
): Scene => swarmChart(points, { measure: score, ...options }, room);

/** A crowd of the same value: far more dots than a short row holds. */
const CROWD = Array.from({ length: 400 }, (_v, i) => ({
	key: `k${String(i)}`,
	label: `T${String(i)}`,
	value: 5,
}));

/** Nine hundred scores, thirty of each, from 0 to 29: more than a small box holds one a dot. */
const SPREAD = Array.from({ length: 900 }, (_v, i) => ({
	key: `s${String(i)}`,
	label: `S${String(i)}`,
	value: i % 30,
}));

/** Three thousand scores in one group, ten of each from 0 to 299. */
const THRONG = Array.from({ length: 3000 }, (_v, i) => ({
	key: `a${String(i)}`,
	label: `A${String(i)}`,
	value: Math.floor(i / 10),
	group: "All",
}));

/** Three teams of 24 scores each, close together: their piles are tall for a short card. */
const TEAMS = ["Billing", "Platform", "Support"].flatMap((group, t) =>
	Array.from({ length: 24 }, (_v, i) => ({
		key: `${group}-${String(i)}`,
		label: `${group} ${String(i)}`,
		value: 40 + t * 10 + (i % 6),
		group,
	})),
);

/** Three teams of 60 scores each, every ninth with no value: handfuls in a short card, some missing. */
const GAPPED = ["Billing", "Platform", "Support"].flatMap((group, t) =>
	Array.from({ length: 60 }, (_v, i) => ({
		key: `${group}-${String(i)}`,
		label: `${group} ${String(i)}`,
		value: i % 9 === 4 ? null : 40 + t * 10 + (i % 6),
		group,
	})),
);

/** The dots that stand for one point alone: each its key, its fill and its ring's colour. */
const alone = (scene: Scene) =>
	of(scene, "dot", "circle")
		.filter((d) => d.key?.includes("…") === false)
		.map((d) => [d.key, d.fill, d.stroke]);

describe("a crowded swarm gives up", () => {
	it("the medians' names, every row's, before one point a dot: the lines stay, the line under the plot says what they are, and the summary names each", () => {
		const scene = drawn({}, TEAMS, sized(400, 150));
		expect(of(scene, "dot", "circle")).toHaveLength(72);
		expect(texts(scene, "reference")).toEqual([]);
		expect(of(scene, "reference", "line")).toHaveLength(3);
		expect(texts(scene, "more")).toEqual(["Dashed lines: median"]);
		expect(scene.summary).toBe(
			"Swarm of Health score, 72 points in 3 groups. Median: 52.5. Medians: Support 62.5, Platform 52.5, Billing 42.5. Lowest: 40 (Billing 0, Billing 12, Billing 18, Billing 6). Highest: 65 (Support 11, Support 17, Support 23, Support 5).",
		);
	});

	it("what the dashed lines are, and the lines with them, before what had no value, which a reader is told on the picture while it holds a word", () => {
		const scene = drawn({}, GAPPED, sized(340, 160));
		expect(of(scene, "reference", "line")).toEqual([]);
		expect(texts(scene, "more")).toEqual(["Each dot is 2 points · No value: 21 points"]);
		expect(scene.summary).toMatch(/Medians: Support 62, Platform 52, Billing 42\./u);
	});

	it("nothing when there is room for the medians' names and every point's dot", () => {
		const scene = drawn({}, TEAMS, sized(400, 180));
		expect(of(scene, "dot", "circle")).toHaveLength(72);
		expect(texts(scene, "reference")).toEqual(["median 62.5", "median 52.5", "median 42.5"]);
		expect(texts(scene, "more")).toEqual([]);
		expect(scene.summary).toBe(
			"Swarm of Health score, 72 points in 3 groups. Median: 52.5. Lowest: 40 (Billing 0, Billing 12, Billing 18, Billing 6). Highest: 65 (Support 11, Support 17, Support 23, Support 5).",
		);
	});

	it("one point a dot only when it does not fit even without the names, which come back over the handfuls", () => {
		const scene = drawn({}, CROWD.slice(1));
		expect(scene.summary).toMatch(/each dot stands for 50\./u);
		expect(texts(scene, "reference")).toEqual(["median 5"]);
	});

	it("the medians' names over handfuls when that keeps the handfuls smaller", () => {
		const scene = swarmChart(THRONG, { measure: score }, sized(220, 100));
		expect(scene.summary).toMatch(/each dot stands for 10\./u);
		expect(texts(scene, "reference")).toEqual([]);
		expect(texts(scene, "more")).toEqual(["Each dot is 10 points"]);
	});
});

describe("a crowded swarm says", () => {
	it("how many points each dot stands for, when they are too many for one a dot", () => {
		expect(drawn({}, CROWD, sized(300, 120)).summary).toBe(
			"Swarm of Health score, 400 points, each dot stands for 50. Median: 5.",
		);
	});

	it.each([
		[
			"what each dot stands for and what had no value",
			drawn({}, CROWD.concat([{ key: "x", label: "X", value: Number.NaN }]), sized(640, 120)),
			["Each dot is 50 points · No value: 1 point"],
		],
		[
			"that a ring holds fewer, in the host's word for the points",
			drawn({ unit: "accounts" }, CROWD.slice(1), sized(640, 120)),
			["Each dot is 50 accounts · a ring holds fewer"],
		],
		[
			"only what each dot stands for, when the rest has no room",
			drawn({}, CROWD.slice(1), sized(200, 120)),
			["Each dot is 50 points"],
		],
	])("under the plot %s, and names its measure", (_case, scene, more) => {
		expect(texts(scene, "more")).toEqual(more);
		expect(texts(scene, "axis-name")).toEqual(["Health score"]);
	});
});

describe("a crowded swarm draws", () => {
	it("a crowded row taller than an even share, and a sparse one shorter", () => {
		const dense = Array.from({ length: 120 }, (_v, i) => ({
			label: `D${String(i)}`,
			value: i % 6,
			group: "Dense",
		}));
		const sparse = [0, 20, 40, 60, 80].map((value) => ({
			label: `P${String(value)}`,
			value,
			group: "Sparse",
		}));
		const scene = swarmChart([...dense, ...sparse], { measure: score }, sized(640, 300));
		const spanOf = (group: string) => {
			const ys = stopsOf(scene)
				.filter((s) => s.items.some((i) => i.value === group))
				.map((s) => s.y);
			return Math.max(...ys) - Math.min(...ys);
		};
		expect(spanOf("Dense")).toBeGreaterThan(scene.plot.height / 2);
		expect(of(scene, "name", "text").map((n) => n.text)).toEqual(["Sparse", "Dense"]);
	});

	it("each handful at the middle of its values, a last one that holds fewer as a ring", () => {
		const scene = drawn({}, CROWD.slice(1), sized(640, 120));
		const dots = of(scene, "dot", "circle");
		expect(dots.filter((d) => d.fill === "--dd-surface").map((d) => d.key)).toEqual(["k55…k99"]);
		expect(new Set(dots.map((d) => d.cx)).size).toBe(1);
	});

	it.each([
		// Thirty points share each value, far apart across: with one standing alone, the rest of
		// its value leave one over, a handful of one, itself, alone, and grey.
		[
			"the points in focus",
			{ focus: ["s7"] },
			[
				["s97", "--dd-other"],
				["s7", "--dd-series-1"],
			],
		],
		// Three ends a side, and the one left over at each end's value, a handful of one.
		[
			"the ends named",
			{ label: "ends" as const },
			["s0", "s120", "s150", "s90", "s839", "s869", "s89", "s899"].map((key) => [
				key,
				"--dd-series-1",
			]),
		],
	])("%s each as its own dot among handfuls, a ring", (_case, options, rings) => {
		const scene = drawn(options, SPREAD, sized(400, 140));
		expect(scene.summary).toMatch(/each dot stands for 2\./u);
		expect(alone(scene)).toEqual(rings.map(([key, ring]) => [key, "--dd-surface", ring]));
	});

	it("a handful, telling a pointer how many points it holds, the span of their values and its group", () => {
		const scene = swarmChart(THRONG, { measure: score }, sized(200, 90));
		expect(scene.summary).toMatch(/each dot stands for 20\./u);
		expect(stopsOf(scene)[0]).toMatchObject({
			key: "a0…a19",
			title: "20 points",
			items: [
				{ key: "range", label: "Health score", value: "0 to 1" },
				{ key: "group", label: "Group", value: "All" },
			],
		});
	});

	it("room for its rows draws the first and names the rest under the axis", () => {
		const points = Array.from({ length: 40 }, (_v, i) => ({
			label: `P${String(i)}`,
			value: i,
			group: `Team ${String(i % 8)}`,
		}));
		const scene = swarmChart(points, { measure: score }, sized(400, 200));
		expect(scene.left?.length).toBeGreaterThan(0);
		expect(texts(scene, "more")[0]).toMatch(/^Not shown: \u2068Team/u);
	});
});
