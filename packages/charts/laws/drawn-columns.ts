import {
	type HoverStop,
	nearestItem,
	nearestStop,
	pairKey,
	type Scene,
	type TimeTable,
} from "../src/index";
import { allOf, noZero, owed, reach, readsOf, stacksOf, valuesOf, zeroOf } from "./drawn";
import { of } from "./scene";
import { type Datum, HAIR, LEAST, offScale, type Placed } from "./scene-data";
import { axisUp } from "./scene-ticks";

// A column chart's bars read off its scene and paired with the values they stand for, for
// `offScale`: each bar's height in value, read from where its ends fall, and whether it is
// drawn whole between them; the numbers up its value axis, held to the bars' scale; and whether
// a pointer in a column finds that column's value.

/** A column's bars, by the x they stand at. */
function columnsOf<T extends { x: number }>(bars: readonly T[]): T[][] {
	const columns = new Map<string, T[]>();
	for (const bar of bars) {
		const at = bar.x.toFixed(6);
		columns.set(at, [...(columns.get(at) ?? []), bar]);
	}
	return [...columns.values()];
}

type Bar = { key?: string; x: number; y: number; height: number };

/** How far apart two heights may be and be one height: far under anything a picture shows. */
const SAME = 1e-9;

/** A bar's extent as read: how tall it is in value from its ends, and whether it is drawn whole between them. */
type Extent = { mark: Placed; loose: boolean };

/**
 * Whether a bar is drawn as tall as its ends say: the room between them, less a hair of surface
 * where it stands on another segment, and never under its least height.
 */
const loose = (bar: Bar, room: number, hair: number) =>
	Math.abs(bar.height - Math.max(LEAST, room - hair)) > 1e-6;

/**
 * How tall each segment of a column's stacks is in value, up or down from zero. A segment's
 * end away from zero above it, and its end toward zero below it, are where its stack's sums
 * fall; its other end is the next segment's, or zero's. Only the last segment below zero is
 * read by its height, with the hair of surface parting it from the one above given back.
 */
function stackedExtents(column: readonly Bar[], zero: number, onUnread = false): Extent[] {
	// Two segments whose tops fall at one height (one too small to see, kept at its least
	// height on the other) are told apart by their bottoms: the one reaching lower is under.
	// One height is one to a float's rounding: a top worked out from a sum and one from a
	// height taken off a base differ in their last digit.
	const level = (a: Bar, b: Bar) => Math.abs(a.y - b.y) <= SAME;
	const up = column
		.filter((bar) => bar.y < zero)
		.toSorted((a, b) => (level(a, b) ? b.y + b.height - (a.y + a.height) : b.y - a.y));
	const down = column.filter((bar) => bar.y >= zero).toSorted((a, b) => a.y - b.y);
	const ups = up.map((bar, i) => {
		const under = up[i - 1];
		// A segment kept off the zero line at its least height ends past its stack's sum: the one
		// over it stands on that sum, which the picture does not show, so is read by its height.
		if (under !== undefined && under.y + under.height >= zero)
			return { mark: { key: bar.key, at: bar.height + HAIR }, loose: false };
		const room = (under?.y ?? zero) - bar.y;
		return {
			mark: { key: bar.key, at: room },
			loose: loose(bar, room, under === undefined ? 0 : HAIR),
		};
	});
	const downs = down.map((bar, i) => {
		// A segment stands on the one before it, past a hair; the first only when off zero, or
		// when it stands on one too small to read (`onUnread`), kept at zero at its least height.
		const hair = i > 0 || bar.y !== zero || onUnread ? HAIR : 0;
		const next = down[i + 1]?.y;
		const room = (next ?? bar.y + bar.height + hair) - bar.y;
		return {
			mark: { key: bar.key, at: -room },
			loose: next !== undefined && loose(bar, room, hair),
		};
	});
	return [...ups, ...downs];
}

/** How tall each bar side by side is from the zero line: up to its top, or down by its height. */
const groupedExtents = (column: readonly Bar[], zero: number): Extent[] =>
	column.map((bar) => {
		const up = bar.y < zero;
		const room = up ? zero - bar.y : bar.height;
		return { mark: { key: bar.key, at: up ? room : -room }, loose: up && loose(bar, room, 0) };
	});

/** A column chart's bars, each as tall as its value: from the zero line, or (stacked) from the segment under it. */
export function columnsOffData(scene: Scene, table: TimeTable, stacked: boolean): string[] {
	const zero = zeroOf(scene);
	const bars = of(scene, "bar", "rect");
	const all = owed(scene, valuesOf(table));
	if (zero === undefined) return noZero(all);
	const read = stacked ? stackedExtents : groupedExtents;
	const columns = columnsOf(bars);
	// A segment of a stack too small to place off zero is kept at its least height there, and the
	// next stands where the stack's sum falls, zero's place again: which of two at zero stands on
	// which cannot be read, so one at its least height is not. Two of real height both at zero are
	// losses drawn over each other, and are read, and fail.
	const unread = new Set(
		stacked
			? columns.flatMap((column) => {
					const atZero = column.filter((bar) => bar.y === zero);
					return atZero.length > 1 ? atZero.filter((bar) => bar.height <= LEAST) : [];
				})
			: [],
	);
	const reads = columns.flatMap((column) =>
		read(
			column.filter((bar) => !unread.has(bar)),
			zero,
			column.some((bar) => unread.has(bar)),
		),
	);
	const skipped = new Set([...unread].map((bar) => bar.key));
	const marks = reads.map((one) => one.mark);
	const loosed = reads.flatMap((one) =>
		one.loose ? [`${String(one.mark.key)} is not drawn whole`] : [],
	);
	// A stacked value of zero is a segment of no height: nothing to draw. One too small to move
	// the float its stack ends at may be drawn or not.
	const largest = Math.max(0, ...all.map((d) => Math.abs(d.value)));
	const keys = new Set(bars.map((bar) => bar.key));
	const owedBar = (d: Datum) =>
		d.value !== 0 && (Math.abs(d.value) > 1e-12 * largest || keys.has(d.key));
	const data = stacked ? all.filter((d) => owedBar(d) && !skipped.has(d.key)) : all;
	const span = stacked ? stacksOf(table) : reach(allOf(table), { reads: readsOf(table) });
	const least = stacked ? LEAST + HAIR : LEAST;
	const axis = axisUp(scene, zero, readsOf(table));
	return [...loosed, ...offScale(marks, data, { zero: 0, least, span, ...axis })];
}

/**
 * Every column or segment big enough to point at (two pixels each way) whose middle does not
 * find its own value: of its bucket's stop, the value nearest a pointer there (`nearestItem`,
 * what every renderer asks) is its series'. A click in a column means that column.
 */
export function misfound(scene: Scene, table: TimeTable): string[] {
	const hover = scene.hover;
	if (hover === undefined) return [];
	const bars = new Map(of(scene, "bar", "rect").map((bar) => [bar.key, bar]));
	return table.series.flatMap((series) =>
		table.x.buckets.flatMap((bucket) => {
			const bar = bars.get(pairKey(series.key, bucket.label));
			if (bar === undefined || Math.min(bar.width, bar.height) < 2) return [];
			const middle = { x: bar.x + bar.width / 2, y: bar.y + bar.height / 2 };
			const stop = nearestStop(hover, middle.x, middle.y);
			const found = nearestItem(stop?.items ?? [], middle)?.key;
			return found === series.key ? [] : [`${String(bar.key)} finds ${String(found)}`];
		}),
	);
}

/**
 * Every column or segment a pointer finds a bucket of another column from, at its left end, its
 * middle or its right end. A bar is keyed by the first bucket of the column it is drawn in, and
 * a bucket that shares a column says which buckets it shares it with (`HoverStop.span`): so the
 * bucket found is one drawn in the bar's own column, however far the column reaches past its
 * buckets' own stretches of time.
 *
 * The pointer is at the height of the bar's middle, or on the plot's edge where that is past
 * it: a value too small to see is kept at its least height from the zero line, and where the
 * zero line is the plot's edge its bar hangs past the plot. A column is lit over the plot's
 * height and no further, in every chart, so a pointer past the plot is in no band and finds the
 * bucket whose own middle is nearest: this law says nothing of it there.
 */
export function strayed(scene: Scene, table: TimeTable): string[] {
	const hover = scene.hover;
	if (hover === undefined) return [];
	const bars = new Map(of(scene, "bar", "rect").map((bar) => [bar.key, bar]));
	/** The first bucket of the column a stop's bucket is drawn in: the bucket itself, in a column of its own. */
	const columnOf = (stop: HoverStop | undefined) =>
		hover.stops[stop?.span?.[0] ?? -1]?.key ?? stop?.key;
	const { plot } = scene;
	return table.series.flatMap((series) =>
		table.x.buckets.flatMap((bucket) => {
			const bar = bars.get(pairKey(series.key, bucket.label));
			if (bar === undefined) return [];
			const y = Math.min(plot.y + plot.height, Math.max(plot.y, bar.y + bar.height / 2));
			return [0, 0.5, 1].flatMap((along) => {
				const x = bar.x + along * bar.width;
				const found = columnOf(nearestStop(hover, x, y));
				return found === bucket.label
					? []
					: [`${String(bar.key)} finds ${String(found)} at ${String(x)}`];
			});
		}),
	);
}
