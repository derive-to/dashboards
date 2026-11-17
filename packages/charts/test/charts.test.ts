import { describe, expect, it } from "vitest";
import { buckets } from "../gallery/time";
import {
	areaChart,
	barChart,
	columnChart,
	type Env,
	lineChart,
	measure,
	paintsOf,
	renderSvg,
	type Scene,
	type SceneNode,
	statTile,
	THEMES,
	type TimeTable,
	tableMeasure,
} from "../src/index";

// One case for each rule a chart keeps that a law over all data cannot say: what an unfinished
// period looks like, what is never stacked, where a line breaks, and which colour a series wears.

const env: Env = { width: 640, height: 320, measure: tableMeasure, locale: "en-US" };
const usd = measure("Revenue", { currency: "USD" });
const rate = measure("Churn", { percent: true, better: "down" });

const table = (
	values: readonly (readonly (number | null)[])[],
	how: { running?: boolean; rate?: boolean } = {},
): TimeTable => ({
	x: buckets("2026-01-01", {
		grain: "month",
		count: values[0]?.length ?? 0,
		...(how.running === true ? { running: true } : {}),
	}),
	series: values.map((row, i) => ({
		key: `s${String(i)}`,
		label: `Series ${String(i + 1)}`,
		slot: i,
		values: row,
		measure: how.rate === true ? rate : usd,
	})),
});

/** Every node of a scene with a part name, groups opened. */
const parts = (nodes: readonly SceneNode[], part: string): SceneNode[] =>
	nodes.flatMap((node) => [
		...(node.part === part ? [node] : []),
		...(node.kind === "group" ? parts(node.children, part) : []),
	]);
const count = (scene: Scene, part: string) => parts(scene.nodes, part).length;

/** The parts of a scene that are of one kind of node, typed as it. */
const of = <K extends SceneNode["kind"]>(scene: Scene, part: string, kind: K) =>
	parts(scene.nodes, part).filter((n): n is Extract<SceneNode, { kind: K }> => n.kind === kind);
/** The first of a list that must not be empty. */
function first<T>(list: readonly T[]): T {
	const [one] = list;
	if (one === undefined) throw new Error("Expected at least one.");
	return one;
}
/** Whether a mark's key starts with some text: the marks of one series. */
const keyed = (node: { key?: string }, start: string) => (node.key ?? "").startsWith(start);
/** How many times a path's text holds a command. */
const times = (d: string, command: string) => d.split(command).length - 1;

describe("a period still running", () => {
	it("is a dotted last step and a hollow end dot on a line, and says so to a pointer", () => {
		const scene = lineChart(table([[10, 20, 30, 12]], { running: true }), {}, env);
		expect(of(scene, "line", "path").map((n) => n.dash)).toEqual([undefined, "1 5"]);
		const [end] = parts(scene.nodes, "end");
		expect(end).toMatchObject({ fill: "--dd-surface", stroke: "--dd-series-1" });
		expect(scene.hover?.stops.map((s) => s.note)).toEqual([
			undefined,
			undefined,
			undefined,
			"so far",
		]);
	});

	it("is a faint column", () => {
		const scene = columnChart(table([[10, 20, 30, 12]], { running: true }), {}, env);
		expect(parts(scene.nodes, "bar").map((n) => n.opacity)).toEqual([
			undefined,
			undefined,
			undefined,
			0.45,
		]);
	});

	it("is left out of a stat tile's course", () => {
		const whole = statTile(
			table([[10, 20, 30, 12]]),
			{ label: "MRR", measure: usd, value: 30 },
			env,
		);
		const open = statTile(
			table([[10, 20, 30, 12]], { running: true }),
			{ label: "MRR", measure: usd, value: 30 },
			env,
		);
		expect(whole.hover?.stops).toHaveLength(4);
		expect(open.hover?.stops).toHaveLength(3);
	});
});

describe("what is stacked", () => {
	const two = [
		[10, 20, 30],
		[5, 5, 5],
	];

	it("values that add up: the axis reaches their sum", () => {
		const scene = columnChart(table(two), {}, env);
		expect(scene.summary).toContain("Column chart");
		// Three buckets, two series: six segments, the last column 35 tall on an axis to 40.
		expect(count(scene, "bar")).toBe(6);
		expect(of(scene, "tick", "text").map((n) => n.text)).toContain("$40");
	});

	it("a rate is never stacked: columns stand side by side, and an area chart draws lines", () => {
		const columns = columnChart(table(two, { rate: true }), { arrange: "stacked" }, env);
		// Side by side, every bar stands on the zero line; stacked, the second series would not.
		const bottoms = of(columns, "bar", "rect").map((n) => Math.round(n.y + n.height));
		expect(new Set(bottoms).size).toBe(1);
		const area = areaChart(table(two, { rate: true }), {}, env);
		expect(count(area, "band")).toBe(0);
		expect(count(area, "line")).toBe(2);
	});

	it("a loss hangs below zero", () => {
		const scene = columnChart(
			table([
				[10, 20],
				[-5, -8],
			]),
			{},
			env,
		);
		const zero = first(of(scene, "zero", "line"));
		const losses = of(scene, "bar", "rect").filter((n) => keyed(n, "1:"));
		expect(losses).toHaveLength(2);
		expect(Math.min(...losses.map((n) => n.y))).toBeGreaterThanOrEqual(zero.y1 - 0.5);
	});
});

describe("missing values", () => {
	it("break a line, and a value alone between gaps is a dot", () => {
		const scene = lineChart(table([[10, null, 30, null, 50, 60]]), { wash: false }, env);
		const line = first(of(scene, "line", "path"));
		// Three runs: two values alone, then the last two joined. Nothing is drawn across a gap.
		expect(times(line.d, "M")).toBe(3);
		expect(times(line.d, "L")).toBe(1);
		expect(count(scene, "dot")).toBe(2);
	});

	it("leave a ranked bar's row named but empty", () => {
		const scene = barChart(
			[
				{ label: "A", value: 3 },
				{ label: "B", value: null },
			],
			{ measure: usd },
			env,
		);
		expect(count(scene, "name")).toBe(2);
		expect(count(scene, "bar")).toBe(1);
	});
});

describe("colour", () => {
	const series = (slot: number | undefined, extra: object = {}) => ({
		key: "k",
		label: "L",
		values: [],
		measure: usd,
		...(slot === undefined ? {} : { slot }),
		...extra,
	});

	it("follows the series' slot, so a filter repaints no survivor", () => {
		expect(paintsOf([series(0), series(2), series(4)])).toEqual([
			"--dd-series-1",
			"--dd-series-3",
			"--dd-series-5",
		]);
		expect(paintsOf([series(2), series(4)])).toEqual(["--dd-series-3", "--dd-series-5"]);
	});

	it("gives Other the quiet grey, keeps a series' own colour, and shares none within the palette", () => {
		expect(paintsOf([series(0, { other: true }), series(1, { color: "#123456" })])).toEqual([
			"--dd-other",
			"#123456",
		]);
		// Slots 0 and 6 are the same place: the second takes the first place still free.
		expect(paintsOf([series(0), series(6)])).toEqual(["--dd-series-1", "--dd-series-2"]);
	});

	it("is grey for every series out of focus", () => {
		const scene = lineChart(
			table([
				[1, 2],
				[2, 3],
			]),
			{ focus: ["s1"] },
			env,
		);
		expect(of(scene, "line", "path").map((n) => n.stroke)).toEqual(["--dd-muted", "--dd-series-2"]);
	});
});

describe("the SVG", () => {
	const scene = lineChart(table([[10, 20, 30]]), { title: 'Tom & "Jerry" <b>' }, env);

	it("escapes text, and names tokens as CSS variables", () => {
		const svg = renderSvg(scene);
		expect(svg).toContain("Tom &amp; &quot;Jerry&quot; &lt;b&gt;");
		expect(svg).toContain('stroke="var(--dd-series-1)"');
	});

	it("stands alone with a theme: every token is written as its colour", () => {
		const svg = renderSvg(scene, { theme: THEMES.dark, id: "one" });
		expect(svg).not.toContain("var(--dd-");
		expect(svg).toContain(THEMES.dark["--dd-series-1"]);
		expect(svg).toContain('id="one-f0"');
	});
});
