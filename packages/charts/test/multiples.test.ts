import { describe, expect, it } from "vitest";
import { buckets } from "../gallery/time";
import {
	type Env,
	measure,
	type RectNode,
	type Scene,
	type SceneNode,
	type TextNode,
	type TimeTable,
	tableMeasure,
} from "../src/index";
import { histogramChart } from "../src/kinds/histogram";
import { multiplesChart } from "../src/kinds/multiples";

// One case for each rule small multiples and histograms keep that a law over all data cannot
// say: where the same value sits in each panel, which panels name the axes, what an empty
// histogram draws, and how a bin and a highlighted range read.

const env: Env = { width: 720, height: 420, measure: tableMeasure, locale: "en-US" };
const users = measure("Users", { whole: true });
const ms = {
	label: "Response time",
	tick: (v: number) => `${String(v)} ms`,
	text: (v: number) => `${String(v)} ms`,
};

const table = (rows: readonly (readonly (number | null)[])[], running = false): TimeTable => ({
	x: buckets("2026-01-05", { grain: "week", count: rows[0]?.length ?? 0, running }),
	series: rows.map((values, i) => ({
		key: `s${String(i)}`,
		label: `Region ${String(i + 1)}`,
		slot: i,
		values,
		measure: users,
	})),
});

/** Every node of a scene, groups opened. */
const flat = (nodes: readonly SceneNode[]): SceneNode[] =>
	nodes.flatMap((n) => [n, ...(n.kind === "group" ? flat(n.children) : [])]);
const texts = (scene: Scene, part: string) =>
	flat(scene.nodes).filter((n): n is TextNode => n.kind === "text" && n.part === part);
const rects = (scene: Scene, part: string) =>
	flat(scene.nodes).filter((n): n is RectNode => n.kind === "rect" && n.part === part);

/** The heights of the panels' end dots, in drawing order. */
const endHeights = (scene: Scene) =>
	flat(scene.nodes).flatMap((n) => (n.kind === "circle" && n.part === "end" ? [n.cy] : []));

/** The value axis' tick labels: right-aligned beside a level line. */
const valueTicks = (scene: Scene) =>
	texts(scene, "tick").filter((t) => t.anchor === "end" && t.baseline === "middle");

/** The time axis' labels, hung under a plot. */
const timeLabels = (scene: Scene) => texts(scene, "tick").filter((t) => t.baseline === "hanging");

/** A scene's hover stops; none when it has no hover. */
const stopsOf = (scene: Scene) => scene.hover?.stops ?? [];

/** The stops at a period still running. */
const runningStops = (scene: Scene) => stopsOf(scene).filter((s) => s.note !== undefined);

/** The room between each bar and the one before it, to the hundredth of a pixel. */
const gapsOf = (bars: readonly RectNode[]) =>
	bars.slice(1).map((b, i) => {
		const before = bars[i];
		return before === undefined ? 0 : Math.round((b.x - before.x - before.width) * 100) / 100;
	});

const NINE = Array.from({ length: 9 }, (_v, i) => [100 * (i + 1), 200, 300, 400]);

describe("small multiples", () => {
	it("puts the same value at the same height in every panel of a row on a shared axis", () => {
		const scene = multiplesChart(
			table([
				[0, 500, 900, 400],
				[900, 100, 300, 400],
				[10, 20, 30, 400],
			]),
			{},
			env,
		);
		expect(new Set(endHeights(scene)).size).toBe(1);
	});

	it("gives each panel its own axis when not shared, and says so", () => {
		const rows = [
			[0, 500, 900, 400],
			[9000, 100, 3000, 400],
		];
		const scene = multiplesChart(table(rows), { shared: false }, env);
		expect(scene.summary).toContain("its own scale");
		expect(new Set(texts(scene, "tick").map((t) => t.text)).size).toBeGreaterThan(4);
	});

	it("names the value ticks in the left column only, and the time under the lowest panels only", () => {
		const scene = multiplesChart(table(NINE), {}, { ...env, width: 640 });
		expect(new Set(valueTicks(scene).map((t) => t.x)).size).toBe(1);
		const times = timeLabels(scene);
		expect(new Set(times.map((t) => t.text))).toEqual(new Set(["Jan 5", "26"]));
	});

	it("leaves out the series that do not fit and says how many", () => {
		const many = Array.from({ length: 30 }, () => [1, 2, 3]);
		const scene = multiplesChart(table(many), { title: "T" }, { ...env, height: 220 });
		const [more] = texts(scene, "more");
		expect(more?.text).toMatch(/^and \d+ more$/u);
		expect(scene.summary).toMatch(/\d+ more series are not drawn/u);
	});

	it("names the highest and lowest series at the end", () => {
		const scene = multiplesChart(
			table([
				[1, 5],
				[9, 2],
				[4, 8],
			]),
			{},
			env,
		);
		expect(scene.summary).toContain("Highest at the end: Region 3, 8; lowest: Region 2, 2.");
	});

	it("titles a stop with its bucket's whole name and holds one value", () => {
		const scene = multiplesChart(
			table(
				[
					[1, 5],
					[9, 2],
				],
				true,
			),
			{},
			env,
		);
		const stops = runningStops(scene);
		expect(stops.map((s) => s.title.replaceAll(/\s/gu, " "))).toEqual([
			"Jan 12 – 18, 2026",
			"Jan 12 – 18, 2026",
		]);
		expect(stops.map((s) => s.items.map((i) => i.value))).toEqual([["5"], ["2"]]);
		expect(scene.hover?.snap).toBe("nearest");
	});
});

describe("a histogram", () => {
	it("draws no bars for no values, and says there is no data", () => {
		const scene = histogramChart([], { title: "Empty", measure: ms }, env);
		expect(rects(scene, "bar")).toHaveLength(0);
		expect(scene.nodes.every((n) => n.part === "header")).toBe(true);
		expect(scene.summary).toContain("no data");
	});

	it("parts touching bars by a pixel and rounds their tops only", () => {
		const scene = histogramChart([1, 2, 2, 3, 3, 3, 4, 4, 5], { measure: ms, bins: 5 }, env);
		const bars = rects(scene, "bar");
		expect(new Set(gapsOf(bars))).toEqual(new Set([1]));
		expect(new Set(bars.map((b) => JSON.stringify(b.radius)))).toEqual(new Set(["[2,2,0,0]"]));
	});

	it("titles a bin by its two edges and gives its count with its share", () => {
		const scene = histogramChart([400, 410, 420, 460, 490], { measure: ms, bins: 2 }, env);
		const [first] = stopsOf(scene);
		expect(first?.title).toBe("400 ms–450 ms");
		expect(first?.items.map((i) => [i.value, i.aside])).toEqual([["3", "60%"]]);
	});

	it("keeps a highlighted range in colour and greys the rest", () => {
		const values = [100, 150, 250, 350, 450, 550, 650];
		const scene = histogramChart(values, { measure: ms, bins: 7, highlight: [200, 400] }, env);
		const fills = rects(scene, "bar").map((b) => b.fill);
		expect(fills.filter((f) => f === "--dd-series-1")).toHaveLength(2);
		expect(scene.summary).toContain("28.6% of values fall between 200 ms and 400 ms");
	});

	it("draws 300,000 values without running out of stack", () => {
		const many = Array.from({ length: 300_000 }, (_v, i) => (i * 7919) % 1000);
		const scene = histogramChart(many, { measure: ms, highlight: [100, 200] }, env);
		expect(rects(scene, "bar").length).toBeGreaterThan(1);
		expect(scene.summary).toContain("300,000 values");
	});

	it("colours the bin a narrow range falls in, and says the share of that bin", () => {
		const hundred = Array.from({ length: 100 }, (_v, i) => i);
		const scene = histogramChart(hundred, { measure: ms, bins: 20, highlight: [44, 46] }, env);
		const coloured = rects(scene, "bar").filter((b) => b.fill === "--dd-series-1");
		expect(coloured.length).toBeGreaterThan(0);
		expect(scene.summary).toContain("10% of values fall between 40 ms and 50 ms");
	});

	it("names close edges in full when the short form would read them alike", () => {
		const close = Array.from({ length: 100 }, (_v, i) => 1000 + i / 10);
		const scene = histogramChart(close, { measure: measure("Value") }, env);
		const titles = stopsOf(scene).map((s) => s.title);
		expect(new Set(titles).size).toBe(titles.length);
		const edges = timeLabels(scene).map((t) => t.text);
		expect(new Set(edges).size).toBe(edges.length);
	});

	it("moves a reference's name down a line when it would meet another's", () => {
		const scene = histogramChart(
			[100, 200, 300, 400, 500],
			{
				measure: ms,
				references: [
					{ label: "Median", value: 400 },
					{ label: "Mean", value: 410 },
				],
			},
			env,
		);
		expect(new Set(texts(scene, "reference").map((t) => t.y)).size).toBe(2);
	});
});
