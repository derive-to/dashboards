import { ChartInputError } from "./input-error";
import { otherLast } from "./rows";
import type { Series, TimeTable, Value } from "./types";

// A number that is not finite (a division by zero upstream, a failed parse) is not a value a
// chart can draw. Every kind reads its data through here, so such a number is treated as
// missing: its place is left empty, and it never reaches a scale or a path.

/** The value when it can be drawn, else none. */
export function drawable(value: unknown): Value {
	if (value === null || value === undefined) return null;
	if (typeof value !== "number")
		throw new ChartInputError(
			"value",
			"Expected a number or null. Convert database strings before drawing.",
		);
	return Number.isFinite(value) ? value : null;
}

/** A series can omit trailing values. An extra value cannot be placed on the time axis. */
function cleanSeries(series: Series, index: number, buckets: number): Series {
	const { previous, ...rest } = series;
	for (const field of ["values", "previous"] as const) {
		const length = series[field]?.length ?? 0;
		if (length > buckets)
			throw new ChartInputError(
				`series[${String(index)}].${field}`,
				`Series "${series.key}" has ${String(length)} values for ${String(buckets)} time buckets.`,
			);
	}
	return {
		...rest,
		values: series.values.map((value) => drawable(value)),
		...(previous === undefined ? {} : { previous: previous.map((value) => drawable(value)) }),
	};
}

/** Each bucket must cover a finite interval and follow the previous one. Calendar gaps are valid. */
export function cleanTable(table: TimeTable): TimeTable {
	let end = -Infinity;
	for (const [i, bucket] of table.x.buckets.entries()) {
		if (
			!Number.isFinite(bucket.from) ||
			!Number.isFinite(bucket.to) ||
			bucket.from < end ||
			bucket.to <= bucket.from
		)
			throw new ChartInputError(
				`x.buckets[${String(i)}]`,
				"Expected a non-overlapping time interval in chronological order.",
			);
		end = bucket.to;
	}
	return {
		x: table.x,
		series: table.series.map((s, index) => cleanSeries(s, index, table.x.buckets.length)),
	};
}

/**
 * A range a host asks for, its lower end first whichever way round it was given, when both its
 * ends are finite; none otherwise, as for any number that is not finite. Every kind that takes
 * a range (a grid's shading, a histogram's highlight) reads it here.
 */
export function finiteRange(
	range: readonly [number, number] | undefined,
): readonly [number, number] | undefined {
	if (range?.every((end) => Number.isFinite(end)) !== true) return undefined;
	return range[0] <= range[1] ? range : [range[1], range[0]];
}

/**
 * A table cleaned for a chart of one panel per series: Other, the rest of the whole, is put
 * last wherever a host gave it, as every chart draws it last.
 */
export function panelTable(table: TimeTable): TimeTable {
	const cleaned = cleanTable(table);
	return { ...cleaned, series: otherLast(cleaned.series) };
}
