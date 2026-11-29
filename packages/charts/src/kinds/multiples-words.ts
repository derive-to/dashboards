import { textAt, topAsWritten } from "../data/format";
import { lastAt, pairKey, rankable } from "../data/rows";
import type { Env, TimeTable } from "../data/types";
import { periodNote, wordsOf } from "../data/words";
import { coursesSaid, missingOf, openingOf, shownOf, soFar, summary } from "../describe";
import { pointsOf } from "../marks/series-line";
import { bucketTitles } from "../scale/calendar";
import { lazyHover } from "../scene/lazy";
import type { Hover, HoverStop } from "../scene/types";
import { mergedWords } from "./columns-words";
import type { PanelPlace } from "./multiples-layout";
import { barsOf, colorOf, type MultiplesAt } from "./multiples-marks";
import type { Painted } from "./time-chart";
import { timeStops } from "./time-stops";

// What small multiples say: what a pointer finds at each point, and the summary. The summary
// opens, and says what had no value, as every chart over time's does (`openingOf`,
// `missingOf`); its own sentences are how many series were shown when some were left out,
// whether the panels share a scale, and which series is highest and lowest at the end. Panels
// of columns say the same, and, where buckets share a column, that a column is an average, as a
// column chart says it.

/** What a panel's stops are read with: the table, its buckets' titles, the panel's place among the panels, and the chart's colour and room. */
type Read = {
	table: TimeTable;
	titles: readonly string[];
	column: number;
	at: Pick<MultiplesAt, "own" | "env">;
};

/** The stops of a panel that draws a line: one on each point its line is drawn through. */
function lineStops({ series, place, time, plot }: PanelPlace, read: Read): HoverStop[] {
	const { table, titles, column, at } = read;
	const points = pointsOf(series.values, { buckets: table.x.buckets, center: time.center, place });
	const stopsAt = {
		plot,
		center: time.center,
		y: (_s: unknown, i: number) => points[i]?.y,
		titles,
		paints: [colorOf(series, at)],
	};
	return timeStops({ x: table.x, series: [series] }, at.env, stopsAt, (fields, row) => {
		// A stop stands where the panel has a point (where the series has a value): on it.
		const point = points[row];
		const key = pairKey(series.key, fields.key);
		return point === undefined
			? undefined
			: { ...fields, key, y: point.y, plot, cell: [row, column] };
	});
}

/**
 * The stops of a panel that draws columns: one for each bucket the series has a value at, across
 * at the bucket's own middle and down at the middle of the column it is drawn in, with the
 * bucket's band down the panel's plot, so a pointer anywhere over a short column finds it. A
 * bucket drawn in a column of several says so beside its name, as a column chart's does.
 */
function barStops(panel: PanelPlace, bars: Painted, read: Read): HoverStop[] {
	const { series, time, plot } = panel;
	const { table, titles, column, at } = read;
	const { markAt, band } = bars;
	const merged = panel.bars === undefined ? {} : mergedWords(panel.bars.merge, table.x, at.env);
	const stopsAt = {
		plot,
		center: time.center,
		titles,
		paints: [colorOf(series, at)],
		noteAt: merged.noteAt,
		...(markAt === undefined ? {} : { markAt }),
		...(band === undefined ? {} : { band }),
	};
	return timeStops({ x: table.x, series: [series] }, at.env, stopsAt, (fields, row) => {
		// A column of several buckets stands over one with no value too: that one has no stop.
		const mark = (series.values[row] ?? null) === null ? undefined : markAt?.(series, row);
		const key = pairKey(series.key, fields.key);
		return mark === undefined
			? undefined
			: { ...fields, key, y: mark.y, plot, cell: [row, column] };
	});
}

/**
 * Each panel's stops: the shared stops of a chart over time, over a table of the panel's one
 * series, each set at its value's place, so the nearest stop to a pointer is the point it is
 * over. Near a panel's edge, a point of the panel beside it may be nearer. A stop is keyed by
 * its series and its bucket, and carries its panel's plot, so the lit line runs down that panel.
 * With a stop at each point of every panel, the stops are made when first read (`lazyHover`).
 */
export function hoverOf(
	table: TimeTable,
	panels: readonly PanelPlace[],
	at: Pick<MultiplesAt, "x" | "own" | "env">,
): Hover {
	const titles = bucketTitles(table.x, at.env.locale);
	const words = wordsOf(at.env);
	const rows = table.x.buckets.map((bucket, i) => {
		const label = titles[i] ?? bucket.label;
		const note = panels.length === 0 ? undefined : periodNote(bucket, words);
		return { key: bucket.label, label: note === undefined ? label : `${label} (${note})` };
	});
	const stops = () =>
		panels.flatMap((panel, column) => {
			const bars = barsOf(panel, at);
			const read = { table, titles, column, at };
			return bars === undefined ? lineStops(panel, read) : barStops(panel, bars, read);
		});
	// The table holds every series: those drawn, then those the chart had no room for.
	const drawn = new Set(panels.map((panel) => panel.series));
	const all = [...drawn, ...table.series.filter((series) => !drawn.has(series))];
	const columns = all.map(({ key, label }) => ({ key, label }));
	const cell = (row: number, column: number) => {
		const series = all[column];
		return series === undefined ? undefined : textAt(series, row);
	};
	return lazyHover({ snap: "nearest", matrix: { rows, columns, cell } }, stops);
}

/**
 * The series' last values: the highest and the lowest at the end, by name, "so far" when that
 * value's period is still running. Other is never ranked. Each is named only when it reads
 * above (or below) every other ranked series' last value as written, so a tie names no one; a
 * chart of one ranked series names none.
 */
function ends(table: TimeTable): string[] {
	const last = rankable(table.series).flatMap((s) => {
		const at = lastAt(s.values);
		const value = s.values[at] ?? null;
		const open = soFar(table.x.buckets[at]);
		return value === null ? [] : [{ s, value, text: `${textAt(s, at) ?? ""}${open}` }];
	});
	const reads = last[0]?.s.measure.text;
	if (reads === undefined) return [];
	const high = topAsWritten(last, (end) => end.value, reads);
	const low = topAsWritten(
		last,
		(end) => -end.value,
		(value) => reads(-value),
	);
	return [
		high === undefined ? undefined : `Highest at the end: ${high.s.label}, ${high.text}`,
		low === undefined ? undefined : `Lowest at the end: ${low.s.label}, ${low.text}`,
	].filter((line) => line !== undefined);
}

/**
 * What small multiples' words are written with: whether the panels share a scale, the buckets'
 * titles, and what the chart says of its columns where several buckets share one (`mergedOf`).
 */
export type Wording = { shared: boolean; titles: readonly string[]; also?: readonly string[] };

/** The wording of a chart asked for one scale or each its own (`shared`), in a place. */
export const wordingOf = (table: TimeTable, options: { shared?: boolean }, env: Env): Wording => ({
	shared: options.shared !== false,
	titles: bucketTitles(table.x, env.locale),
});

/**
 * What panels of columns say of buckets drawn several to a column, as a column chart says it:
 * a sentence for the summary and a line under the chart. Nothing for panels of lines, for a
 * column a bucket, and for a chart that drew no panel: nothing drawn is said to be merged.
 */
export function mergedOf(panels: readonly PanelPlace[], x: TimeTable["x"], env: Env) {
	const merge = panels[0]?.bars?.merge;
	const { also, footnote } = merge === undefined ? {} : mergedWords(merge, x, env);
	return {
		...(also === undefined ? {} : { also }),
		...(footnote === undefined ? {} : { footnote }),
	};
}

/**
 * What the chart shows, in words: opened as every chart over time's summary is, with how many
 * series were shown when some were drawn and some left out; then what each series did, as
 * every chart over time says it; whether the panels share a scale; the ends; and what had no
 * value to draw.
 */
export function describeMultiples(table: TimeTable, at: Wording & { shown: number }): string {
	const { titles } = at;
	const total = table.series.length;
	const count =
		at.shown > 0 && at.shown < total ? shownOf(total, at.shown, "series", "series") : undefined;
	return summary(openingOf(table, { what: "Small multiples", titles, count }), [
		coursesSaid(table, titles),
		at.shared
			? undefined
			: "Each panel has its own scale, so heights cannot be compared across panels",
		...ends(table),
		...(at.also ?? []),
		...missingOf(table),
	]);
}
