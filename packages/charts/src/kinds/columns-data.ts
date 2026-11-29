import { least } from "../data/range";
import type { Series, TimeX, Value } from "../data/types";
import { type Stack, stackOf } from "../layout/stack";

// More buckets than pixels. A column narrower than a pixel cannot be drawn: ten thousand of
// them would lie over one another. So where a bucket's own column would be under a pixel wide,
// neighbouring buckets share a column, and the column is as tall as the average of their
// values. The average, not the sum: it keeps the axis, the names at the columns' ends and what a
// pointer finds in one unit (a day's value beside columns of days' averages), it does not
// change the numbers on the axis when the picture is resized, and a column of fewer buckets
// (the last, or one with a value missing) is not drawn shorter for it. The rule is the same for
// a measure that adds up and one that does not: an average of rates is said as an average.
// What a pointer finds is not merged: every bucket keeps its own stop and its own value, and
// each says it is drawn in an average.

/** A column fills this much of its bucket's band. */
export const FILL = 0.72;

/** A width a float's rounding under what is needed is wide enough. */
const ROUNDING = 1e-9;

/**
 * How many buckets a column holds so that it is `needed` pixels wide, where one bucket's band
 * is `band` wide: the fewest that are enough, and one when a bucket's own column is.
 */
export const sizeFor = (band: number, needed: number, fill = FILL) =>
	band > 0 ? Math.max(1, Math.ceil(needed / (band * fill) - ROUNDING)) : 1;

/** A column: the buckets drawn in it, and the stretch of time it stands over. */
type Slot = {
	/** The places of its first bucket and of the first bucket after it. */
	from: number;
	to: number;
	/** Its first instant and the first instant after it, in milliseconds. */
	start: number;
	end: number;
	/** The name of its first bucket, which its marks are keyed by. */
	label: string;
	/** Whether the data covers only part of one of its buckets. */
	partial: boolean;
};

/** How buckets are drawn in columns: how many a column holds, the columns, and each bucket's column. */
export type Merge = { size: number; slots: readonly Slot[]; slotOf: readonly number[] };

/** Every bucket in a column of its own. */
const apart = (x: TimeX): Merge => ({
	size: 1,
	slots: x.buckets.map((bucket, i) => ({
		from: i,
		to: i + 1,
		start: bucket.from,
		end: bucket.to,
		label: bucket.label,
		partial: bucket.partial !== undefined,
	})),
	slotOf: x.buckets.map((_bucket, i) => i),
});

/**
 * The buckets in columns of `size`: time is cut into equal stretches, each as long as `size` of
 * the shortest bucket, from the first bucket's start; a bucket is drawn in the stretch its
 * middle falls in, and the last stretch runs to the end, so no column is narrower than the
 * rest. A stretch with no bucket has no column: a gap that wide still shows.
 */
export function mergeOf(x: TimeX, size: number): Merge {
	const [first] = x.buckets;
	const last = x.buckets.at(-1);
	const span = size * least(x.buckets.map((bucket) => bucket.to - bucket.from));
	if (size <= 1 || first === undefined || last === undefined || !(span > 0)) return apart(x);
	const count = Math.max(1, Math.floor((last.to - first.from) / span));
	const stretch = x.buckets.map((bucket) =>
		Math.min(count - 1, Math.floor(((bucket.from + bucket.to) / 2 - first.from) / span)),
	);
	const slots: Slot[] = [];
	const slotOf = x.buckets.map((bucket, i) => {
		const at = stretch[i] ?? 0;
		if (at !== stretch[i - 1]) {
			const start = first.from + at * span;
			const end = at === count - 1 ? last.to : start + span;
			slots.push({ from: i, to: i + 1, start, end, label: bucket.label, partial: false });
		}
		const slot = slots.at(-1);
		if (slot !== undefined) {
			slot.to = i + 1;
			slot.partial ||= bucket.partial !== undefined;
		}
		return slots.length - 1;
	});
	return { size, slots, slotOf };
}

/** How many of a column's buckets have a value in any series: what a stack's parts are averaged over. */
function valuedIn(series: readonly Series[], slot: Slot): number {
	let count = 0;
	for (let i = slot.from; i < slot.to; i++)
		if (series.some((one) => (one.values[i] ?? null) !== null)) count += 1;
	return count;
}

/**
 * The sum of some values over how many they are, where a float holds the sum; else `running`,
 * the average worked out a value at a time. The sum over the count is the one that leaves
 * nothing over from rounding: 2, −6 and 4 average nothing, where an average worked out as it
 * goes can end a hair to one side of it, and the column would stand on that side. A sum too
 * small to divide (−5e−324 over two) is kept whole, so its side of zero is kept.
 */
function averageOf(sum: number, count: number, running: number): number {
	if (!Number.isFinite(sum)) return running;
	const average = sum / count;
	return average === 0 ? sum : average;
}

/**
 * The average of a series' values in a column; none when it has no value there. Over `of`
 * buckets when given (a stack's part counts as nothing where it is missing and another part
 * is not, as it does in a column of one bucket), else over the buckets where it has a value.
 */
export function meanIn(
	values: readonly Value[],
	slot: Pick<Slot, "from" | "to">,
	of?: number,
): Value {
	let running = 0;
	let sum = 0;
	let count = 0;
	for (let i = slot.from; i < slot.to; i++) {
		const value = values[i] ?? null;
		if (value === null) continue;
		count += 1;
		sum += value;
		// For values near the largest a float holds, whose sum is past it. Each term is divided
		// before it is taken away: the largest less the least is past a float too.
		running += value / count - running / count;
	}
	if (count === 0) return null;
	const kept = averageOf(sum, count, running);
	return of === undefined ? kept : kept * (count / of);
}

/**
 * The series as their columns are drawn: one value a column, the average of the column's
 * buckets. With every bucket in a column of its own, the series as they are.
 */
function mergedSeries(series: readonly Series[], merge: Merge, stack: boolean): Series[] {
	if (merge.size <= 1) return [...series];
	const over = merge.slots.map((slot) => (stack ? valuedIn(series, slot) : undefined));
	return series.map((one) => {
		// An average is a new number: the series' own texts and comparison period do not go with it.
		const { previous: _previous, texts: _texts, ...rest } = one;
		return { ...rest, values: merge.slots.map((slot, k) => meanIn(one.values, slot, over[k])) };
	});
}

/** The series as their columns are drawn (a value a column), and their stack when they stack. */
export type DrawnColumns = { series: Series[]; stack: Stack | undefined };

/** The series drawn in some columns, stacked once when they stack. */
export function drawnIn(series: readonly Series[], merge: Merge, stack: boolean): DrawnColumns {
	const drawn = mergedSeries(series, merge, stack);
	const values = drawn.map((s) => s.values);
	return { series: drawn, stack: stack ? stackOf(values, merge.slots.length) : undefined };
}

/** Every height the axis must reach: the stacks' ends, or each bar's own value. */
export function heightsOf(drawn: DrawnColumns): number[] {
	if (drawn.stack !== undefined) return [...drawn.stack.reach];
	return drawn.series.flatMap((s) => s.values).filter((v) => v !== null);
}

/**
 * How columns shaded by their value are read: the value furthest from zero among the columns of
 * whole periods, and how far along the way from zero to it a value is, from 0 to 1. A column's
 * height and its strength share one scale: both are counted from zero.
 */
export type Shade = { furthest: number; along: (value: number) => number };

/** Of two values, the one further from zero; of two as far, the one above it. */
const further = (a: number, b: number) =>
	Math.abs(b) > Math.abs(a) || (Math.abs(b) === Math.abs(a) && b > a) ? b : a;

/**
 * The shade of one series' columns as drawn; nothing when no column of a whole period has a
 * value. A column of a period the data covers part of is drawn faint, not by its value, so it
 * has no say in which value is the furthest: a period still running never sets the scale the
 * whole ones are read on. Where every value is zero, each is no way along.
 */
export function shadeIn(drawn: DrawnColumns, merge: Merge): Shade | undefined {
	const values = drawn.series[0]?.values ?? [];
	const [first, ...rest] = merge.slots.flatMap((slot, i) => {
		const value = values[i] ?? null;
		return slot.partial || value === null ? [] : [value];
	});
	if (first === undefined) return undefined;
	const furthest = rest.reduce((far, value) => further(far, value), first);
	const reach = Math.abs(furthest);
	return {
		furthest,
		along: (value) => (reach === 0 ? 0 : Math.min(1, Math.abs(value) / reach)),
	};
}

/** How many buckets a column holds, when every column holds as many; nothing when they differ. */
export function evenSize(merge: Merge): number | undefined {
	const sizes = new Set(merge.slots.map((slot) => slot.to - slot.from));
	const [size] = sizes;
	return sizes.size === 1 ? size : undefined;
}
