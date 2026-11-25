import { pairKey, type Scene, type TimeTable } from "../src/index";
import { settled } from "./arbitraries";
import { of, stopsOf } from "./scene";

// A column chart with more buckets than pixels, as the laws state it apart from `src`: how many
// buckets a column must hold to be a pixel wide in the plot it is drawn in, which buckets share
// a column, and the average each column is as tall as. Worked out from the data and the plot's
// width alone; the columns drawn are then held to it like any other chart's.

/** The share of its bucket's band a column fills: the house's number, stated here. */
const FILL = 0.72;

/** A width a float's rounding under what is needed is wide enough. */
const ROUNDING = 1e-9;

/** The length of the shortest bucket, in milliseconds. */
const shortestOf = (table: TimeTable) =>
	table.x.buckets.reduce((least, b) => Math.min(least, b.to - b.from), Number.POSITIVE_INFINITY);

/** How wide the band of a table's shortest bucket is in a plot: buckets take the plot's width in proportion to their time. */
function bandIn(table: TimeTable, width: number): number {
	const [first] = table.x.buckets;
	const last = table.x.buckets.at(-1);
	if (first === undefined || last === undefined || last.to <= first.from) return width;
	return (width * shortestOf(table)) / (last.to - first.from);
}

/** What a bucket's own column must be wide to be drawn: a pixel in a stack, a pixel a series side by side. */
const neededOf = (table: TimeTable, stacked: boolean) =>
	stacked ? 1 : Math.max(1, table.series.length);

/**
 * How many buckets a column holds in a plot of a width: the fewest that make it as wide as it
 * must be, one when a bucket's own column is.
 */
function sizeOwed(table: TimeTable, width: number, stacked: boolean): number {
	const band = bandIn(table, width);
	return Math.max(1, Math.ceil(neededOf(table, stacked) / (band * FILL) - ROUNDING));
}

/**
 * The column each bucket is drawn in, by the bucket's place, for columns of `size` buckets:
 * time in equal stretches from the first bucket's start, each `size` of the shortest bucket
 * long, a bucket in the stretch its middle falls in, the last stretch running to the end.
 */
function stretchesOf(table: TimeTable, size: number): number[] {
	const [first] = table.x.buckets;
	const last = table.x.buckets.at(-1);
	if (size <= 1 || first === undefined || last === undefined)
		return table.x.buckets.map((_b, i) => i);
	const span = size * shortestOf(table);
	const count = Math.max(1, Math.floor((last.to - first.from) / span));
	return table.x.buckets.map((b) =>
		Math.min(count - 1, Math.floor(((b.from + b.to) / 2 - first.from) / span)),
	);
}

/** The buckets of each column, by their places, in the columns' order. */
function heldIn(stretches: readonly number[]): number[][] {
	const held = new Map<number, number[]>();
	for (const [i, at] of stretches.entries()) held.set(at, [...(held.get(at) ?? []), i]);
	return [...held.values()];
}

/** A series' value at a bucket, a number that is not finite taken as missing. */
const at = (values: readonly (number | null)[], i: number) => settled(values[i] ?? null);

/**
 * The average a column is as tall as, for one series: the sum of its values in the column's
 * buckets over how many of them count. Stacked, every bucket where any series has a value
 * counts (a part missing where another is not adds nothing, as in a column of one bucket); side
 * by side, the buckets where the series itself has a value. None when it has no value there.
 */
function averageIn(table: TimeTable, series: number, held: readonly number[], stacked: boolean) {
	const values = table.series[series]?.values ?? [];
	const own = held.filter((i) => at(values, i) !== null);
	if (own.length === 0) return null;
	const any = held.filter((i) => table.series.some((s) => at(s.values, i) !== null));
	const over = stacked ? any.length : own.length;
	const sum = own.reduce((total, i) => total + (at(values, i) ?? 0), 0);
	// A sum of values near the largest a float holds is past it: there, each value's share of
	// the average, added up.
	if (!Number.isFinite(sum))
		return own.reduce((total, i) => total + (at(values, i) ?? 0) / over, 0);
	// The sum over the count, not shares added up: a third of 2, of −6 and of 4 add up to a hair
	// under nothing, and the side of zero a column stands on is its average's. A sum too small
	// to divide (−5e−324 over two) is kept whole, which keeps its side.
	const average = sum / over;
	return average === 0 ? sum : average;
}

/**
 * A table as a column chart draws it in a plot of a width: a bucket a column when a bucket's
 * own column is wide enough, else one bucket for each column (its first, whose name the
 * column's marks carry) holding each series' average over the column's buckets.
 */
export function columnsOwed(table: TimeTable, scene: Scene, stacked: boolean): TimeTable {
	const size = sizeOwed(table, scene.plot.width, stacked);
	if (size <= 1) return table;
	const columns = heldIn(stretchesOf(table, size));
	const buckets = columns.flatMap((held) => table.x.buckets[held[0] ?? -1] ?? []);
	return {
		x: { ...table.x, buckets },
		series: table.series.map(({ previous: _previous, texts: _texts, ...s }, n) => ({
			...s,
			values: columns.map((held) => averageIn(table, n, held, stacked)),
		})),
	};
}

/**
 * Every bar that lies over the bar before it across: columns drawn wider than the room they
 * have. Stacked, a series' bars are read column to column (its segments stand on one another
 * within a column); side by side, every bar is read against the one before it.
 */
export function overlapping(scene: Scene, table: TimeTable, stacked: boolean): string[] {
	const bars = new Map(of(scene, "bar", "rect").map((bar) => [bar.key, bar]));
	const rowOf = (key: string) =>
		table.x.buckets.flatMap((bucket) => bars.get(pairKey(key, bucket.label)) ?? []);
	const rows = stacked ? table.series.map((s) => rowOf(s.key)) : [[...bars.values()]];
	return rows.flatMap((row) => {
		const across = row.toSorted((a, b) => a.x - b.x);
		return across.flatMap((bar, i) => {
			const before = across[i - 1];
			const over = before !== undefined && bar.x < before.x + before.width - SAME;
			return over ? [`${String(bar.key)} lies over ${String(before.key)}`] : [];
		});
	});
}

/** How far two edges may differ and be one: far under anything a picture shows. */
const SAME = 1e-6;

/** How many buckets each column holds, by the bucket's place: what a bucket's stop must say of its column. */
function heldWith(table: TimeTable, size: number): number[] {
	const stretches = stretchesOf(table, size);
	const counts = new Map<number, number>();
	for (const stretch of stretches) counts.set(stretch, (counts.get(stretch) ?? 0) + 1);
	return stretches.map((stretch) => counts.get(stretch) ?? 1);
}

/** What a chart says of its columns being averages: the sentence in its summary, and each bucket's note that says so. */
export function mergedSaid(scene: Scene) {
	const said = /Merged: each column is the average of (?:about )?(?<count>[\d,]+) /u.exec(
		scene.summary,
	);
	return {
		summary: said?.groups?.count === undefined ? 1 : Number(said.groups.count.replaceAll(",", "")),
		stops: stopsOf(scene).map((stop) => {
			const noted = /drawn as an average of (?<count>\d+)/u.exec(stop.note ?? "");
			return noted?.groups?.count === undefined ? 1 : Number(noted.groups.count);
		}),
	};
}

/**
 * What a chart owes to say of its columns: in its summary how many buckets a column holds (one
 * when none are merged, and for a chart that is its header alone), and beside each bucket how
 * many its own column holds.
 */
export function mergedOwed(table: TimeTable, scene: Scene, stacked: boolean) {
	const size = stopsOf(scene).length === 0 ? 1 : sizeOwed(table, scene.plot.width, stacked);
	return {
		summary: size,
		stops: stopsOf(scene).length === 0 ? [] : heldWith(table, size),
	};
}
