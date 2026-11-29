import { describe, expect, it } from "vitest";
import { runsOf } from "../laws/scene-data";
import {
	measure,
	renderSvg,
	type Scene,
	type SwarmOptions,
	type SwarmPoint,
	swarmChart,
	type Value,
} from "../src/index";
import { MARK } from "../src/theme";
import { env, first, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a swarm's curves that a law over all data cannot say: the exact words
// it adds to the summary, where a row's curve stands on the bands, its colour, which rows get
// one, and that the option changes nothing else and is refused when it is not true or false.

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

/** Eight trials, too few for a curve. */
const TRIAL = group("Trial", [3, 5]);

/** The forty deals won, in no group. */
const UNGROUPED = WON.map(({ group: _group, ...point }) => point);

/** A wide room, so every dot is its own. */
const WIDE = sized(900, 520);

/** A swarm of the deals, with these options. */
const drawn = (options: Partial<SwarmOptions> = {}, points = DEALS, room = WIDE): Scene =>
	swarmChart(points, { measure: score, curve: true, ...options }, room);

/** The curves' lines, in drawing order. */
const lines = (scene: Scene) => of(scene, "line", "path");

/** The places a row's line passes through. */
const through = (scene: Scene, key: string) =>
	runsOf(first(lines(scene).filter((line) => line.key === key)).d).flatMap((run) => run.vertices);

/**
 * Where a curve's places stand astray of its shares: each band's share at the band's middle (the
 * bands run from 1 to 5 a score wide, the last two wide, so their middles are a quarter apart
 * from an eighth in), as a height over its foot scaled to its tallest share at the top.
 */
function astray(passed: readonly { x: number; y: number }[], shares: readonly number[]) {
	const [left, right] = [first(passed), first(passed.slice(-1))];
	const top = Math.min(...passed.map((point) => point.y));
	const peak = Math.max(...shares);
	return shares.flatMap((share, i) => {
		const owed = {
			x: left.x + ((i + 0.5) / 4) * (right.x - left.x),
			y: left.y - (share / peak) * (left.y - top),
		};
		const at = first(passed.slice(i + 1));
		return Math.hypot(owed.x - at.x, owed.y - at.y) <= 0.15 ? [] : [{ owed, at }];
	});
}

/** The places of every curve that lie outside the plot. */
function outsidePlot(scene: Scene) {
	const { plot } = scene;
	return lines(scene)
		.flatMap((line) => runsOf(line.d).flatMap((run) => run.vertices))
		.filter(
			(point) =>
				point.x < plot.x ||
				point.x > plot.x + plot.width ||
				point.y < plot.y ||
				point.y > plot.y + plot.height,
		);
}

/** A scene with its curves taken out. */
const uncurved = (scene: Scene): Scene => ({
	...scene,
	nodes: scene.nodes.filter((node) => node.part !== "line" && node.part !== "wash"),
});

describe("a swarm with curves says", () => {
	it.each([
		[
			"that each row's curve is scaled to its own peak, after all a swarm says",
			DEALS,
			"Each row's curve is scaled to its own peak.",
		],
		[
			"which rows have too few values for a curve",
			[...DEALS, ...TRIAL],
			"Each row's curve is scaled to its own peak. Too few for a curve: Trial (8).",
		],
		["nothing of a peak for its one row", UNGROUPED, undefined],
		[
			"how many points it has when its one row has too few",
			UNGROUPED.slice(0, 12),
			"Too few for a curve: 12 points.",
		],
	])("%s", (_case, points, added) => {
		const plain = swarmChart(points, { measure: score }, WIDE).summary;
		expect(drawn({}, points).summary).toBe([plain, added].join(" ").trim());
	});
});

describe("a swarm with curves draws", () => {
	it.each([
		["Won", [0.1, 0.2, 0.4, 0.3]],
		["Lost", [0.4, 0.3, 0.2, 0.1]],
	])(
		"%s's curve through its share in each band at the band's middle, its tallest share at its pile's top",
		(key, shares) => {
			const passed = through(drawn(), key);
			expect(passed).toHaveLength(6);
			expect(astray(passed, shares)).toEqual([]);
			expect(first(passed.slice(-1)).y).toBe(first(passed).y);
		},
	);

	it("each curve a thin line in its row's colour over a pale fill of it, under the dots", () => {
		const scene = drawn({ colors: "group" });
		expect(lines(scene).map((line) => [line.key, line.stroke, line.strokeWidth])).toEqual([
			["Won", "--dd-series-1", MARK.context],
			["Lost", "--dd-series-2", MARK.context],
		]);
		expect(of(scene, "wash", "path").map((fill) => [fill.key, fill.fill, fill.opacity])).toEqual([
			["Won", "--dd-series-1", MARK.wash],
			["Lost", "--dd-series-2", MARK.wash],
		]);
		const order = scene.nodes.map((node) => JSON.stringify(node));
		const lastLine = order.findLastIndex((node) => node.includes('"part":"line"'));
		expect(lastLine).toBeLessThan(order.findIndex((node) => node.includes('"part":"dot"')));
	});

	it("in the chart's own colour when the rows share one", () => {
		expect(lines(drawn({ slot: 3 })).map((line) => line.stroke)).toEqual([
			"--dd-series-4",
			"--dd-series-4",
		]);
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

	it("no curve for values all alike", () => {
		expect(lines(drawn({}, group("Seats", [0, 0, 40])))).toEqual([]);
	});

	it("every curve inside the plot", () => {
		const scene = drawn({}, DEALS, env);
		expect(lines(scene)).toHaveLength(2);
		expect(outsidePlot(scene)).toEqual([]);
	});

	it("dots, medians, names and stops just as with no curve", () => {
		const off = swarmChart(DEALS, { measure: score }, WIDE);
		const on = drawn();
		expect(uncurved(on).nodes).toEqual(off.nodes);
		expect(stopsOf(on)).toEqual(stopsOf(off));
		expect(texts(on, "reference")).toEqual(texts(off, "reference"));
	});

	it("nothing new with the option off: the same picture as with none", () => {
		const off = swarmChart(DEALS, { measure: score, curve: false }, WIDE);
		const none = swarmChart(DEALS, { measure: score }, WIDE);
		expect(renderSvg(off)).toBe(renderSvg(none));
		expect(off.summary).toBe(none.summary);
	});

	it("no curve and no word of one with no room for a row", () => {
		const scene = drawn({ title: "A title" }, DEALS, sized(120, 60));
		expect(lines(scene)).toEqual([]);
		expect(scene.summary).not.toContain("curve");
	});
});

describe("a swarm refuses", () => {
	it.each([
		["a curve given as a word", "smooth"],
		["a curve given as a number", 1],
	])("%s", (_case, curve) => {
		// Refused input is what a JavaScript caller may send past the types.
		const asked = { measure: score, curve } as unknown as SwarmOptions;
		expect(() => swarmChart(DEALS, asked, env)).toThrow(
			expect.objectContaining({ field: "curve" }),
		);
	});
});
