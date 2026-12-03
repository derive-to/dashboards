import { isRunning } from "@derive-to/dashboards-core";
import { textAt } from "../data/format";
import { lastAt } from "../data/rows";
import type { Bucket, Env, Series, TimeTable } from "../data/types";
import { type AllWords, periodNote, wordsOf } from "../data/words";
import { lazyStop } from "../scene/lazy";
import type { Box, HoverItem, HoverStop, Paint } from "../scene/types";
import { paintAt } from "../theme";

// What a pointer finds on a chart over time: one stop per bucket, with every series' value
// there. A scene carries its stops as data, so any renderer (a React layer, a few lines of
// script on a static page) can draw the same crosshair and tooltip.

export type StopPlace = {
	plot: Box;
	center: (index: number) => number;
	/** Where a series' value sits at a bucket, in pixels; the stop's own top when left out. */
	y?: (series: Series, index: number) => number | undefined;
	/** Where a series' own mark stands at a bucket, when its values there stand apart: its middle. */
	markAt?: (series: Series, index: number) => { x: number; y: number; bounds?: Box } | undefined;
	spanAt?: (i: number) => readonly [number, number] | undefined;
	titles: readonly string[];
	paints: readonly Paint[];
	/** Each bucket's band across, by the bucket's place, for charts that light the bucket and not a line. */
	band?: (bucket: number) => Pick<Box, "x" | "width">;
	/** What the kind says beside a bucket's name, by the bucket's place: that its column is an average. */
	noteAt?: ((bucket: number) => string | undefined) | undefined;
	/** The series are stacked: their items are listed from the top of the stack down, as it reads. */
	topFirst?: boolean | undefined;
	/** What the kind says of a series' value at a bucket in place of the words and colour here (`TimePlan.itemAt`). */
	itemAt?:
		| ((series: Series, bucket: number) => { aside?: string; color?: Paint } | undefined)
		| undefined;
};

/**
 * A series' last value as it is written beside its name (an end label, a legend, a panel's
 * head), "so far" after one whose period is still running, as a pointer and the summary say it.
 */
export function lastSaid(series: Series, buckets: readonly Bucket[], words: AllWords) {
	const last = lastAt(series.values);
	const text = textAt(series, last);
	const running = text !== undefined && isRunning(buckets[last]);
	return { last, running, value: running ? `${text} ${words.soFar}` : text };
}

/** What a stop says beside its bucket's name: that the data covers only part of it, then what the kind says of it. */
function noteOf(said: readonly (string | undefined)[]): { note?: string } {
	const notes = said.filter((one) => one !== undefined);
	return notes.length === 0 ? {} : { note: notes.join(", ") };
}

/**
 * Where a series' value is found at a bucket: where its own mark is, when the kind says where;
 * else at the bucket's middle, at its height along a line or at the stop's top.
 */
const foundAt = (series: Series, index: number, at: StopPlace): { x: number; y: number } =>
	at.markAt?.(series, index) ?? {
		x: at.center(index),
		y: at.y?.(series, index) ?? at.plot.y,
	};

/** The series that have a value at a bucket, each as a stop's item. */
function itemsAt(table: TimeTable, i: number, at: StopPlace & { words: AllWords }): HoverItem[] {
	const items = table.series.flatMap((series, s): HoverItem[] => {
		const value = textAt(series, i);
		if (value === undefined) return [];
		const before = series.previous?.[i] ?? null;
		return [
			{
				key: series.key,
				label: series.label,
				value,
				color: paintAt(at.paints, s),
				...foundAt(series, i, at),
				...(before === null ? {} : { aside: at.words.before(series.measure.text(before)) }),
				...at.itemAt?.(series, i),
			},
		];
	});
	return at.topFirst === true ? items.toReversed() : items;
}

/** A stop's own fields, set by a kind that places its stops apart (a panel's): none to leave the bucket out. */
type Shape = (
	fields: Omit<HoverStop, "items">,
	bucket: number,
) => Omit<HoverStop, "items"> | undefined;

/**
 * One stop per bucket, each with the series that have a value there; a kind may `shape` each
 * stop's fields, or leave a bucket out. A stop's values are written when it is first read
 * (`lazyStop`): building the scene writes none.
 */
export function timeStops(table: TimeTable, env: Env, at: StopPlace, shape?: Shape): HoverStop[] {
	const words = wordsOf(env);
	return table.x.buckets.flatMap((bucket, i): HoverStop[] => {
		const x = at.center(i);
		const span = at.spanAt?.(i);
		const fields = {
			key: bucket.label,
			x,
			y: at.plot.y,
			title: at.titles[i] ?? bucket.label,
			...(span === undefined ? {} : { span }),
			...noteOf([periodNote(bucket, words), at.noteAt?.(i)]),
			...(at.band === undefined ? {} : { band: bandDown(at.band(i), at.plot) }),
		};
		const shaped = shape === undefined ? fields : shape(fields, i);
		return shaped === undefined
			? []
			: [lazyStop(shaped, () => itemsAt(table, i, { ...at, words }))];
	});
}

/** The band a pointer lights at a bucket: its stretch across, the plot's height. */
const bandDown = (across: Pick<Box, "x" | "width">, plot: Box): Box => ({
	x: across.x,
	y: plot.y,
	width: across.width,
	height: plot.height,
});
