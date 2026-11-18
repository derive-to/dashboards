import { type Box, pairKey, type Scene, type TextMeasurer, type TimeTable } from "../src/index";
import { settled } from "./arbitraries";
import { panelsIn } from "./multiples-panels";
import { allBounds, closed, flat, stopsOf } from "./scene";
import { paintsOff, palette } from "./scene-reads";
import { calendarTitled, untitled } from "./time-reads";

export { titlesOf } from "./time-reads";

// What the laws of small multiples read off a scene past where its values stand: the colour each
// panel wears, how far each line's end dot reaches, which series the summary owes as highest
// and lowest at the end,
// which stops stray from their own panel's point, and the scene's stops keyed by bucket alone,
// so the shared law of titles (`time-reads.ts`) can read a chart whose stops are keyed by series
// and bucket.

/** A series' last value, as the summary writes it: the host's own words for it or its measure's, "so far" while its period runs. */
function endOf(series: TimeTable["series"][number], table: TimeTable) {
	const at = series.values.findLastIndex((v) => settled(v) !== null);
	const value = settled(series.values[at] ?? null);
	if (series.other === true || value === null) return [];
	const own = series.texts?.[at];
	const partial = table.x.buckets[at]?.partial;
	const open = partial === "end" || partial === "both" ? " so far" : "";
	const text = `${own === undefined || own === "" ? series.measure.text(value) : own}${open}`;
	return [{ label: series.label, value, text }];
}

/**
 * Every way a summary names the series highest and lowest at the end other than the table owes:
 * of two series or more with a value (Other aside), the one whose last value is the largest
 * and the one whose is the smallest, each with its last value; and neither among equals. A
 * series named where none is owed is a fault too.
 */
export function endsOff(summary: string, table: TimeTable): string[] {
	const ends = table.series.flatMap((s) => endOf(s, table));
	const reads = table.series[0]?.measure.text ?? String;
	const owedOf = (word: string, way: 1 | -1) => {
		const [first, second] = ends.toSorted((a, b) => way * (b.value - a.value));
		const tied = second === undefined || reads(second.value) === reads(first?.value ?? 0);
		return { word, owed: tied ? undefined : first };
	};
	return [owedOf("Highest", 1), owedOf("Lowest", -1)].flatMap(({ word, owed }) => {
		const count = summary.split(`${word} at the end: `).length - 1;
		if (owed === undefined) return count === 0 ? [] : [`${word} said, none owed`];
		const said = closed(`${word} at the end: ${owed.label}, ${owed.text}`);
		return count === 1 && summary.includes(said) ? [] : [`owed: ${said}`];
	});
}

/**
 * The scene with each stop keyed by its bucket alone, as a chart over time of one plot keys it:
 * a stop of small multiples is keyed by its series and its bucket. A stop of no bucket keeps its
 * key.
 */
function byBucket(scene: Scene, table: TimeTable): Scene {
	const buckets = new Map(
		table.series.flatMap((s) =>
			table.x.buckets.map((b) => [pairKey(s.key, b.label), b.label] as const),
		),
	);
	const stops = stopsOf(scene).map((stop) => ({ ...stop, key: buckets.get(stop.key) ?? stop.key }));
	return { ...scene, hover: { snap: "nearest", stops } };
}

/**
 * The chart drawn with each bucket the host gave no title (an empty one, or none) titled as the
 * same chart with no titles names it: what the chart must call such a bucket, in its tooltip
 * and its summary.
 */
export const calendarNamed = (table: TimeTable, draw: (given: TimeTable) => Scene): Scene =>
	draw(calendarTitled(table, byBucket(draw(untitled(table)), table)));

/**
 * Every colour a panel is drawn in that it does not owe (`paintsOff`), on its line, its wash, its
 * comparison period, its end dot and in its tooltip: the series' own colour when it brings one;
 * else the quiet grey when it is Other; else the one hue every panel shares, the palette's at
 * the chart's slot. A series' own slot is not read.
 */
export const wrongHues = (scene: Scene, table: TimeTable, slot: number | undefined): string[] =>
	paintsOff(
		scene,
		table.series.map((s) => ({ keys: [s.key], color: s.color, other: s.other })),
		palette(slot ?? 0),
	);

/** Whether a dot's outer edge, `outer` from its centre, comes inside a box. */
const into = (dot: { cx: number; cy: number }, outer: number, box: Box) =>
	dot.cx + outer > box.x &&
	dot.cx - outer < box.x + box.width &&
	dot.cy + outer > box.y &&
	dot.cy - outer < box.y + box.height;

/**
 * The end dots that reach, their ring or their own stroke included, past the picture's edge or
 * into another panel's plot. The side of a panel is not drawn, so another panel's plot is where
 * its room ends.
 */
export function dotsPast(scene: Scene): string[] {
	const plots = stopsOf(scene).flatMap((stop) =>
		stop.plot === undefined ? [] : [{ key: stop.items[0]?.key, plot: stop.plot }],
	);
	return panelsIn(scene).flatMap((group) =>
		flat([group]).flatMap((dot) => {
			if (dot.kind !== "circle" || dot.part !== "end") return [];
			const outer = dot.r + (dot.strokeWidth ?? 0) / 2;
			const out =
				dot.cx - outer < 0 ||
				dot.cy - outer < 0 ||
				dot.cx + outer > scene.width ||
				dot.cy + outer > scene.height;
			const theirs = plots.some(({ key, plot }) => key !== group.key && into(dot, outer, plot));
			return out || theirs
				? [`${String(group.key)}: its end dot reaches ${String(outer)} from ${String(dot.cx)}`]
				: [];
		}),
	);
}

/** Whether a point lies in a box, to half a pixel. */
const within = (point: { x: number; y: number }, box: Box | undefined) =>
	box !== undefined &&
	point.x >= box.x - 0.5 &&
	point.x <= box.x + box.width + 0.5 &&
	point.y >= box.y - 0.5 &&
	point.y <= box.y + box.height + 0.5;

/**
 * The stops whose point is not inside the marks of the series its one row names, or not inside
 * the plot it says it is in (the one its lit line is drawn down).
 */
export function offPanel(scene: Scene, measure: TextMeasurer) {
	const boundsOf = (key: string) => {
		const group = panelsIn(scene).find((n) => n.key === key);
		return group === undefined ? [] : allBounds({ ...scene, nodes: [group] }, measure);
	};
	return stopsOf(scene).filter((stop) => {
		const [item] = stop.items;
		const boxes = item === undefined ? [] : boundsOf(item.key);
		const on = boxes.some((b) =>
			within(stop, { x: b.left, y: b.top, width: b.right - b.left, height: b.bottom - b.top }),
		);
		return stop.items.length !== 1 || item?.y !== stop.y || !on || !within(stop, stop.plot);
	});
}

/** The keys that more than one stop has. */
export const sharedKeys = (scene: Scene) => {
	const keys = stopsOf(scene).map((stop) => stop.key);
	return keys.filter((key, i) => keys.indexOf(key) !== i);
};
