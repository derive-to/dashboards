import { pairKey, type Scene, SURFACE, type TextMeasurer, type TimeTable } from "../src/index";
import { of, stopsOf, textBoxes, texts } from "./scene";
import { type Painted, paintsIn } from "./scene-paints";

// What the laws of the charts over time read off a scene past where each mark is: its series as
// the palette rule paints them, whether several colours are drawn with nothing to name them,
// how wide a legend's names are, and what a bucket with an empty title is called. Worked out
// from the scene and the data alone, as the rest of the law helpers are.

/** A host's title when it says something: an empty one says nothing. */
const saying = (title: string | undefined) => (title === undefined || title === "" ? [] : [title]);

/**
 * The table with each bucket the host gave no title of its own (an empty one, or none) titled
 * by what a chart of the same table with no titles calls it, read off that chart's stops: what
 * a chart must call such a bucket. A bucket that chart has no stop for keeps no title.
 */
export function calendarTitled(table: TimeTable, untitled: Scene): TimeTable {
	const calendar = new Map(stopsOf(untitled).map((stop) => [stop.key, stop.title]));
	const titles = table.x.buckets.map(
		(bucket, i) => [...saying(table.x.titles?.[i]), ...saying(calendar.get(bucket.label))][0],
	);
	return { ...table, x: { ...table.x, titles } };
}

/** The table with no titles of the host's own: every bucket named by the calendar. */
export const untitled = (table: TimeTable): TimeTable => {
	const { titles: _titles, ...x } = table.x;
	return { ...table, x };
};

/** Each stop's title, by its key. */
export const titlesOf = (scene: Scene) => stopsOf(scene).map((stop) => [stop.key, stop.title]);

/**
 * What a chart of a table calls its buckets, as drawn and as owed: each stop's title and the
 * summary, from the table given and from the table with every bucket the host gave no title
 * (an empty one, or none) titled as the chart with no titles at all calls it. The two are equal
 * when an empty title is no title: the chart names such a bucket as it names one the host gave
 * nothing, in its tooltip and its summary. What the calendar calls a bucket is the examples' to
 * say. `draw` is the chart of a table, every other option fixed: any kind that takes a table
 * and its titles keeps this law.
 */
export function emptyTitles(draw: (table: TimeTable) => Scene, table: TimeTable) {
	const drawn = draw(table);
	const named = draw(calendarTitled(table, draw(untitled(table))));
	return {
		drawn: { titles: titlesOf(drawn), summary: drawn.summary },
		owed: { titles: titlesOf(named), summary: named.summary },
	};
}

/**
 * A table's series as the things the palette rule paints (`paintsOff`): each by the keys its
 * marks carry (its own, and its value's at each bucket), with the slot and the colour it brings
 * and whether it is Other. With one series in `focus`, every other is grey context: it keeps
 * its place in the palette, so the one in focus wears the colour it has among them all.
 */
export const paintedSeries = (table: TimeTable, focus?: string): Painted[] =>
	table.series.map((s) => ({
		keys: [s.key, ...table.x.buckets.map((b) => pairKey(s.key, b.label))],
		slot: s.slot,
		color: s.color,
		other: s.other,
		quiet: focus !== undefined && s.key !== focus,
	}));

/**
 * Every way a chart over time misnames the columns of a table of its stops: a column for every
 * series of the table, by its key and its name, one with no value at any stop too, and no
 * other. A chart that is its header alone has no stops and owes none.
 */
export function columnsOff(scene: Scene, table: TimeTable): string[] {
	if (scene.hover === undefined) return [];
	const named = (columns: readonly { key: string; label: string }[]) =>
		columns.map(({ key, label }) => `${key}: ${label}`).toSorted();
	const drawn = named(scene.hover.columns ?? []);
	const owed = named(table.series);
	return JSON.stringify(drawn) === JSON.stringify(owed)
		? []
		: [`columns ${JSON.stringify(drawn)}, owed ${JSON.stringify(owed)}`];
}

/** The marks a chart draws its series with: a line's group, a column's bar, an area's band. */
const seriesMarks = (scene: Scene) => [
	...of(scene, "series", "group"),
	...of(scene, "bar", "rect"),
	...of(scene, "band", "path"),
];

/**
 * Whether a chart draws its series in several colours with nothing to name them: no legend
 * and no names at the series' ends. The colours are read off the series' marks as drawn, their
 * strokes and their fills (the surface a mark is ringed with aside), not off what a pointer
 * finds, which may say less.
 */
export function unnamedColours(scene: Scene): boolean {
	const colours = new Set(paintsIn(seriesMarks(scene)).filter((paint) => paint !== SURFACE));
	const named = texts(scene, "legend").length + texts(scene, "end-label").length;
	return colours.size > 1 && named === 0;
}

/** The most a name in a legend takes across, in every kind, and the measure's rounding past it. */
const LEGEND_CAP = 140;
const ROUNDING = 0.01;

/**
 * Every name a legend writes wider than the legend's cap beside another name in its row, as it
 * is drawn: its words and its width. A name alone on its row shares it with none, so it may take
 * the row; a name past the scene's width is never right.
 */
export function wideLegendNames(scene: Scene, measure: TextMeasurer): string[] {
	const names = textBoxes(scene, measure).filter((text) => text.part === "legend");
	const rowOf = (box: { top: number; bottom: number }) => Math.round((box.top + box.bottom) / 2);
	const perRow = new Map<number, number>();
	for (const { box } of names) perRow.set(rowOf(box), (perRow.get(rowOf(box)) ?? 0) + 1);
	return names.flatMap(({ text, box }) => {
		const wide = box.right - box.left;
		const alone = perRow.get(rowOf(box)) === 1;
		const most = alone ? scene.width : LEGEND_CAP;
		return wide <= most + ROUNDING ? [] : [`"${text}" is ${String(wide)} wide`];
	});
}
