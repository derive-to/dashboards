import { describe, expect, it } from "vitest";
import { runsOf } from "../laws/scene-data";
import {
	type DensityOptions,
	densityChart,
	ENGLISH,
	measure,
	pairKey,
	type Scene,
	type SwarmPoint,
	type Value,
} from "../src/index";
import { MARK } from "../src/theme";
import { env, first, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a density chart that a law over all data cannot say: the exact words
// of its summary, its legend and its tooltip, where its curve stands on its bands, which groups
// get a curve and which a fill, what it says under the plot, how it bends with no room, and the
// input it refuses.

const score = measure("Health score", { whole: true });

/** Points of a group: `counts[i]` of them at the value `i + 1`. */
const group = (name: string, counts: readonly number[]): SwarmPoint<Value>[] =>
	counts.flatMap((count, at) =>
		Array.from({ length: count }, (_v, i) => ({
			key: `${name}-${String(at)}-${String(i)}`,
			label: `${name} ${String(i)}`,
			value: at + 1,
			group: name,
		})),
	);

/**
 * Forty deals won and thirty lost, scored 1 to 5. Whole scores from 1 to 5 are cut into four
 * bands a score wide (the last holds 4 and 5): Won has 4, 8, 16 and 12 in them, Lost 12, 9, 6
 * and 3.
 */
const WON = group("Won", [4, 8, 16, 8, 4]);
const LOST = group("Lost", [12, 9, 6, 2, 1]);
const DEALS = [...WON, ...LOST];

/** Eight trials, too few for a curve: three scored 1 and five scored 2. */
const TRIAL = group("Trial", [3, 5]);

/** The same forty deals in no group. */
const UNGROUPED = WON.map(({ group: _group, ...point }) => point);

/** A density chart of the deals, with these options. */
const drawn = (options: Partial<DensityOptions> = {}, points = DEALS, room = env): Scene =>
	densityChart(points, { measure: score, ...options }, room);

/** The deals with each group's palette place on its points, as a dashboard's book gives them. */
const PLACED = DEALS.map((point) => ({ ...point, slot: point.group === "Won" ? 4 : 1 }));

/** The curves' lines, in drawing order. */
const lines = (scene: Scene) => of(scene, "line", "path");

/** Points with their values times a number: a missing value is none to scale, and these have none. */
const scaled = (points: readonly SwarmPoint<Value>[], by: number) =>
	points.map((point) => ({ ...point, value: Number(point.value) * by }));

/** Whether a place across lies within the plot. */
const across = (scene: Scene, x: number) =>
	x >= scene.plot.x && x <= scene.plot.x + scene.plot.width;

/**
 * Where a group's curve stands astray of its shares: the foot at the plot's two ends, and each
 * band's share at the band's middle, the four bands a quarter of the plot each, the tallest share
 * drawn (40%) at the plot's top. A path's numbers are written to a tenth of a pixel.
 */
function astray(scene: Scene, key: string, shares: readonly number[]) {
	const { plot } = scene;
	const foot = plot.y + plot.height;
	const owed = [
		{ x: plot.x, y: foot },
		...shares.map((share, band) => ({
			x: plot.x + ((band + 0.5) / 4) * plot.width,
			y: foot - (share / 0.4) * plot.height,
		})),
		{ x: plot.x + plot.width, y: foot },
	];
	const passed = through(scene, key);
	return owed.filter((point, i) => {
		const [at] = [...passed.slice(i, i + 1), { x: Number.NaN, y: Number.NaN }];
		return !(Math.hypot(point.x - at.x, point.y - at.y) <= 0.1);
	});
}

/** The points a group's line passes through. */
const through = (scene: Scene, key: string) =>
	runsOf(first(lines(scene).filter((line) => line.key === key)).d).flatMap((run) => run.vertices);

describe("a density chart says", () => {
	it.each([
		[
			"its groups with their counts, its bands, and each group's median",
			drawn(),
			"Density chart of Health score for Won (40) and Lost (30), 4 bands. Median: Won 3, Lost 2.",
		],
		[
			"its points and their median when they are in no group",
			drawn({}, UNGROUPED),
			"Density chart of Health score, 40 points, 4 bands. Median: 3.",
		],
		[
			"which groups have too few values for a curve, their medians still said",
			drawn({}, [...DEALS, ...TRIAL]),
			"Density chart of Health score for Won (40), Lost (30) and Trial (8), 4 bands. Median: Won 3, Lost 2, Trial 2. Too few for a curve: Trial (8).",
		],
		[
			"how many points had no value",
			drawn({}, [
				...DEALS,
				{ label: "Open", value: null, group: "Won" },
				{ label: "?", value: null },
			]),
			"Density chart of Health score for Won (40) and Lost (30), 4 bands. Median: Won 3, Lost 2. No value: 2 points.",
		],
		[
			"that nine tenths of the values fall in one band, when they do",
			drawn({}, group("Seats", [57, 1, 1, 0, 0, 0, 0, 0, 1])),
			"Density chart of Health score for Seats (60), 8 bands. Median: Seats 1. 95% of values fall in one band, 1 to 2.",
		],
		[
			"values that all read alike as that value, with no band and no median to say",
			drawn({}, group("Seats", [0, 0, 40])),
			"Density chart of Health score for Seats (40). All values: 3.",
		],
	])("%s", (_case, scene, words) => {
		expect(scene.summary).toBe(words);
	});
});

describe("a density chart draws", () => {
	it("a legend over the plot that names each group with its count", () => {
		expect(texts(drawn(), "legend")).toEqual(["Won · 40", "Lost · 30"]);
	});

	it("no legend for points in no group, and their median named as a swarm's is", () => {
		const scene = drawn({}, UNGROUPED);
		expect(texts(scene, "legend")).toEqual([]);
		expect(texts(scene, "reference")).toEqual(["median 3"]);
	});

	it("no numbers up the side, and the measure along the foot", () => {
		const scene = drawn();
		expect(of(scene, "tick", "text").filter((tick) => tick.anchor === "end")).toEqual([]);
		expect(texts(scene, "tick")).toEqual(["1", "2", "3", "4", "5"]);
		expect(texts(scene, "axis-name")).toEqual(["Health score"]);
	});

	it("each group's curve through its share in each band at the band's middle, falling to the foot at the outer edges", () => {
		const scene = drawn();
		expect(through(scene, "Won")).toHaveLength(6);
		expect(astray(scene, "Won", [0.1, 0.2, 0.4, 0.3])).toEqual([]);
		expect(astray(scene, "Lost", [0.4, 0.3, 0.2, 0.1])).toEqual([]);
	});

	it("each curve a line in its group's palette place, in the order given, over a pale fill of it", () => {
		const paints = (scene: Scene) => ({
			lines: lines(scene).map((line) => [line.key, line.stroke]),
			fills: of(scene, "wash", "path").map((fill) => [fill.key, fill.fill, fill.opacity]),
		});
		expect(paints(drawn())).toEqual({
			lines: [
				["Won", "--dd-series-1"],
				["Lost", "--dd-series-2"],
			],
			fills: [
				["Won", "--dd-series-1", MARK.wash],
				["Lost", "--dd-series-2", MARK.wash],
			],
		});
		expect(paints(drawn({ slot: 2 })).lines).toEqual([
			["Won", "--dd-series-3"],
			["Lost", "--dd-series-4"],
		]);
	});

	it("each group in the palette place its points ask for, one with no place in the first left", () => {
		const strokes = (points: readonly SwarmPoint<Value>[]) =>
			lines(drawn({}, points)).map((line) => [line.key, line.stroke]);
		expect(strokes(PLACED)).toEqual([
			["Won", "--dd-series-5"],
			["Lost", "--dd-series-2"],
		]);
		expect(strokes([...PLACED, ...group("Open", [30])])).toEqual([
			["Won", "--dd-series-5"],
			["Lost", "--dd-series-2"],
			["Open", "--dd-series-1"],
		]);
	});

	it("a dashed median line for each group, named with its group and its value, left to right", () => {
		const scene = drawn();
		expect(texts(scene, "reference")).toEqual(["Lost median 2", "Won median 3"]);
		expect(of(scene, "reference", "line").map((line) => line.dash)).toEqual(["4 4", "4 4"]);
	});

	it("each median in the axis's short form when that is shorter, every one in one form", () => {
		const usd = measure("Deal size", { currency: "USD" });
		const deals = [
			...scaled(group("Won", [0, 0, 10, 10, 10]), 2461.25),
			...scaled(group("Lost", [10, 10, 10]), 1500),
		];
		const scene = densityChart(deals, { measure: usd }, env);
		expect(texts(scene, "reference")).toEqual(["Lost median $3K", "Won median $9.85K"]);
		expect(scene.summary).toContain("Median: Won $9,845; Lost $3,000.");
	});

	it("the cut-offs a host names, upright, before the medians, one past the bands too", () => {
		const references = [
			{ value: 4, label: "Solid" },
			{ value: 9, label: "Goal" },
		];
		const scene = drawn({ references });
		expect(texts(scene, "reference")).toEqual([
			"Solid 4",
			"Goal 9",
			"Lost median 2",
			"Won median 3",
		]);
		const outside = of(scene, "reference", "line").filter((line) => !across(scene, line.x1));
		expect(of(scene, "reference", "line")).toHaveLength(4);
		expect(outside).toEqual([]);
	});

	it("no curve for a group under thirty values: its median still drawn, and said under the plot", () => {
		const scene = drawn({}, [...DEALS, ...TRIAL]);
		expect(lines(scene).map((line) => line.key)).toEqual(["Won", "Lost"]);
		expect(texts(scene, "legend")).toEqual(["Won · 40", "Lost · 30"]);
		expect(texts(scene, "reference")).toContain("Trial median 2");
		expect(texts(scene, "more")).toEqual(["Too few for a curve: Trial (8)"]);
	});

	it.each([
		["twenty-nine values draw no curve", [15, 14], []],
		["thirty values draw one", [15, 15], ["Edge"]],
	])("the least count for a curve is thirty: %s", (_case, counts, curved) => {
		const scene = drawn({}, [...DEALS, ...group("Edge", counts)]);
		expect(
			lines(scene)
				.filter((line) => line.key === "Edge")
				.map((line) => line.key),
		).toEqual(curved);
	});

	it("a group that comes first and has no curve still holds its palette place", () => {
		const scene = drawn({}, [...TRIAL, ...DEALS]);
		expect(lines(scene).map((line) => [line.key, line.stroke])).toEqual([
			["Won", "--dd-series-2"],
			["Lost", "--dd-series-3"],
		]);
	});

	it("fills for three groups at most: past three, the smallest are lines without fill, keyed so in the legend", () => {
		const four = [
			...group("North", [5, 10, 20, 10, 5]),
			...group("South", [3, 6, 12, 6, 3]),
			...group("East", [6, 12, 24, 12, 6]),
			...group("West", [4, 8, 16, 8, 4]),
		];
		const scene = drawn({}, four);
		expect(lines(scene).map((line) => line.key)).toEqual(["North", "South", "East", "West"]);
		expect(of(scene, "wash", "path").map((fill) => fill.key)).toEqual(["North", "East", "West"]);
		expect(of(scene, "legend", "rect").map((swatch) => swatch.key)).toEqual([
			"North",
			"East",
			"West",
		]);
		expect(of(scene, "legend", "line").map((swatch) => swatch.key)).toEqual(["South"]);
	});

	it("how many points had no value under the plot, after what has too few for a curve", () => {
		const scene = drawn({}, [...DEALS, ...TRIAL, { label: "Open", value: null, group: "Won" }]);
		expect(texts(scene, "more")).toEqual(["Too few for a curve: Trial (8) · No value: 1 point"]);
	});

	it("bands of whole things never narrower than one", () => {
		const titles = stopsOf(drawn()).map((stop) => stop.title);
		expect(titles).toEqual(["1 to 2", "2 to 3", "3 to 4", "4 to 5"]);
	});

	it.each([
		[
			"says beside the picture that nine tenths of the values fall in one band, in the host's words",
			group("Seats", [57, 1, 1, 0, 0, 0, 0, 0, 1]),
			"95% in one band, 1 to 2",
		],
		["says nothing beside the picture of values spread over its bands", DEALS, undefined],
	])("%s", (_case, points, note) => {
		const crowded = (percent: string, band: string) => `${percent} in one band, ${band}`;
		const words = { ...ENGLISH, density: { ...ENGLISH.density, crowded } };
		expect(drawn({}, points, { ...env, words }).footnote).toBe(note);
	});
});

describe("a pointer on a density chart", () => {
	it("finds a band, keyed and titled by its two edges, with each group's share and how many of its values that is", () => {
		const stop = first(stopsOf(drawn()));
		expect(stop.key).toBe(pairKey("1", "2"));
		expect(stop.title).toBe("1 to 2");
		expect(stop.items.map((i) => [i.key, i.label, i.value, i.aside, i.color])).toEqual([
			["Won", "Won", "10%", "4 of 40", "--dd-series-1"],
			["Lost", "Lost", "40%", "12 of 30", "--dd-series-2"],
		]);
	});

	it("is told nothing of a group with no curve, whose shares are not drawn", () => {
		const keys = stopsOf(drawn({}, [...DEALS, ...TRIAL])).map((stop) =>
			stop.items.map((i) => i.key),
		);
		expect(keys).toEqual(Array.from({ length: 4 }, () => ["Won", "Lost"]));
	});

	it("is told the one group of points in no group by the measure's name", () => {
		const stop = first(stopsOf(drawn({}, UNGROUPED)));
		expect(stop.items.map((i) => [i.label, i.value, i.aside])).toEqual([
			["Health score", "10%", "4 of 40"],
		]);
	});

	it("reads the host's own words", () => {
		const words = {
			...ENGLISH,
			density: {
				counted: (name: string, count: string) => `${name} (${count})`,
				median: (name: string) => `Median ${name}`,
				of: (count: string, total: string) => `${count} von ${total}`,
				tooFew: (named: readonly string[]) => `Zu wenige: ${named.join(", ")}`,
				crowded: (percent: string, band: string) => `${percent} in einem Band, ${band}`,
			},
		};
		const scene = drawn({}, [...DEALS, ...TRIAL], { ...env, words });
		expect(texts(scene, "legend")).toEqual(["Won (40)", "Lost (30)"]);
		expect(texts(scene, "reference")).toContain("Median Won 3");
		expect(texts(scene, "more")).toEqual(["Zu wenige: Trial (8)"]);
		expect(first(stopsOf(scene)).items.map((i) => i.aside)).toEqual(["4 von 40", "12 von 30"]);
	});
});

describe("a density chart with too little", () => {
	it.each([
		["no points", drawn({}, []), ["No rows"], "Density chart of Health score, 0 points."],
		[
			"no point with a value",
			drawn({}, [{ label: "A", value: null, group: "Won" }]),
			["Every value is missing"],
			"Density chart of Health score, 1 point. No value: 1 point.",
		],
	])("%s is its header and why, and says what it was given", (_case, scene, why, words) => {
		expect(texts(scene, "more")).toEqual(why);
		expect(stopsOf(scene)).toEqual([]);
		expect(scene.summary).toBe(words);
	});

	it("no room draws no curve, and still says what it was given, but no bands", () => {
		const scene = drawn({ title: "A title" }, DEALS, sized(120, 60));
		expect(lines(scene)).toEqual([]);
		expect(stopsOf(scene)).toEqual([]);
		expect(scene.summary).toBe(
			"Density chart of Health score for Won (40) and Lost (30). Median: Won 3, Lost 2.",
		);
	});

	it("values all alike draws no curve: each group's median stands at the value", () => {
		const scene = drawn({}, group("Seats", [0, 0, 40]));
		expect(lines(scene)).toEqual([]);
		expect(texts(scene, "reference")).toEqual(["Seats median 3"]);
	});
});

describe("a density chart refuses", () => {
	it.each([
		["an option it does not take", { fokus: ["a"] }, "options.fokus"],
		["a palette place given as text", { slot: "1" }, "slot"],
		["a palette place past the last", { slot: 9 }, "slot"],
		["a cut-off with no name", { references: [{ value: 3 }] }, "references[0].label"],
		["cut-offs for two axes, as a scatter takes them", { references: { x: [] } }, "references"],
	])("%s", (_case, options, field) => {
		// Refused input is what a JavaScript caller may send past the types.
		const asked = { measure: score, ...options } as unknown as DensityOptions;
		expect(() => densityChart(DEALS, asked, env)).toThrow(expect.objectContaining({ field }));
	});

	it("no measure", () => {
		const asked = {} as unknown as DensityOptions;
		expect(() => densityChart(DEALS, asked, env)).toThrow(
			expect.objectContaining({ field: "measure" }),
		);
	});

	it.each([
		["a key a point does not take", [{ label: "A", value: 1, colour: "red" }], "points[0].colour"],
		[
			"a value that is endless, at its path",
			[
				{ label: "A", value: 1 },
				{ label: "B", value: Number.NEGATIVE_INFINITY },
			],
			"points[1].value",
		],
	])("%s", (_case, points, field) => {
		const given = points as unknown as SwarmPoint<Value>[];
		expect(() => densityChart(given, { measure: score }, env)).toThrow(
			expect.objectContaining({ field }),
		);
	});
});

const DAY = 86_400;
/** A duration measure whose ticks name the unit they are written in. */
const wait = {
	...measure("Wait", { whole: true }),
	units: [DAY, 3600, 60, 1],
	tick: (value: number, unit?: number) =>
		unit === DAY ? `${String(value / DAY)} days` : `${String(value)} sec`,
};
/** The numbered edges a scene writes, in days or seconds. */
const edgesOf = (scene: Scene) =>
	scene.nodes.flatMap((node) =>
		node.kind === "text" && /^[\d.]+ (days|sec)$/u.test(node.text) ? [node.text] : [],
	);

describe("a density chart of a duration", () => {
	it("writes its numbered edges in one unit, so zero reads in days beside days", () => {
		const points = scaled(UNGROUPED, DAY).map((point) => ({
			...point,
			value: point.value - DAY,
		}));
		const scene = densityChart(points, { measure: wait }, env);
		const edges = edgesOf(scene);
		expect(edges.length).toBeGreaterThan(1);
		expect(edges.every((text) => text.endsWith(" days"))).toBe(true);
	});
});
