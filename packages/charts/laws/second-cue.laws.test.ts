import { describe, expect, it } from "vitest";
import {
	areaChart,
	columnChart,
	lineChart,
	measure,
	OTHER,
	PALETTE,
	type Scene,
	type SceneNode,
	type TimeTable,
	tableMeasure,
	timeBuckets,
} from "../src/index";
import { flat } from "./scene";

// Law: past the palette, no two series wear one colour with nothing else to tell them apart. A
// series whose colour an earlier one already wears is drawn with a second cue: its line, its
// band's edge and its legend swatch dashed, its columns hollow and dashed. Checked for every
// count of series from one to three palettes, in every kind that draws many series, named in a
// legend and at their ends.

const visits = measure("Visits", { additive: true });

const table = (count: number): TimeTable => ({
	x: timeBuckets("2026-01-01", { grain: "month", count: 6 }),
	series: Array.from({ length: count }, (_s, i) => ({
		key: `s${String(i)}`,
		label: `Team ${String(i)}`,
		measure: visits,
		values: Array.from({ length: 6 }, (_v, j) => 10 + i + j),
	})),
});

const KINDS: Record<string, (t: TimeTable, width: number) => Scene> = {
	line: (t, width) => lineChart(t, {}, { width, height: 480, measure: tableMeasure }),
	area: (t, width) => areaChart(t, {}, { width, height: 480, measure: tableMeasure }),
	column: (t, width) => columnChart(t, {}, { width, height: 480, measure: tableMeasure }),
};

/** A mark's colour: its stroke, else its fill. */
const colorOf = (node: SceneNode) =>
	"stroke" in node && node.stroke !== undefined
		? node.stroke
		: "fill" in node && node.fill !== undefined
			? JSON.stringify(node.fill)
			: undefined;

/**
 * The series a mark's key names: its own key, or the first of a pair (a column's series and
 * bucket), which `pairKey` leads with its length.
 */
function seriesOf(key: string): string {
	const pair = /^(\d+):/u.exec(key);
	return pair === null ? key : key.slice(pair[0].length, pair[0].length + Number(pair[1]));
}

/** The colour each series' marks wear, and whether any of them has a second cue, by series. */
function looks(scene: Scene): Map<string, { color: string; cued: boolean }> {
	const keyed = (nodes: readonly SceneNode[], key?: string): [SceneNode, string | undefined][] =>
		nodes.flatMap((node) => {
			const own = node.key === undefined ? key : seriesOf(node.key);
			return node.kind === "group" ? keyed(node.children, own) : [[node, own]];
		});
	const out = new Map<string, { color: string; cued: boolean }>();
	for (const [node, key] of keyed(scene.nodes)) {
		const color = colorOf(node);
		if (key === undefined || color === undefined || node.kind === "text") continue;
		const seen = out.get(key);
		out.set(key, {
			color: seen?.color ?? color,
			cued: seen?.cued === true || ("dash" in node && node.dash !== undefined),
		});
	}
	return out;
}

/** The colours of a scene worn by more than one series with no second cue. */
function uncued(scene: Scene): string[] {
	const byColor = new Map<string, boolean[]>();
	for (const { color, cued } of looks(scene).values())
		if (color !== OTHER) byColor.set(color, [...(byColor.get(color) ?? []), cued]);
	// Of the series wearing one colour, all but one are cued.
	return [...byColor].flatMap(([color, cues]) =>
		cues.filter((c) => !c).length > 1 ? [color] : [],
	);
}

describe("law: past the palette, two series in one colour are told apart by a second cue", () => {
	it.each(Object.entries(KINDS))("%s", (_kind, draw) => {
		const counts = Array.from({ length: 3 * PALETTE }, (_v, i) => i + 1);
		for (const width of [320, 900])
			for (const count of counts) expect(uncued(draw(table(count), width))).toEqual([]);
		expect(flat(draw(table(1), 320).nodes).length).toBeGreaterThan(0);
	});
});
