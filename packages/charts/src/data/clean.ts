import { otherLast } from "./rows";
import type { Series, TimeTable, Value } from "./types";

// A number that is not finite (a division by zero upstream, a failed parse) is not a value a
// chart can draw. Every kind reads its data through here, so such a number is treated as
// missing: its place is left empty, and it never reaches a scale or a path.

/** The value when it can be drawn, else none. */
export const drawable = (value: Value | undefined): Value =>
	value === null || value === undefined || !Number.isFinite(value) ? null : value;

/** A series with every value that cannot be drawn taken as missing. */
function cleanSeries(series: Series): Series {
	const { previous, ...rest } = series;
	return {
		...rest,
		values: series.values.map((v) => drawable(v)),
		...(previous === undefined ? {} : { previous: previous.map((v) => drawable(v)) }),
	};
}

/** A table over time with every series cleaned. */
export const cleanTable = (table: TimeTable): TimeTable => ({
	x: table.x,
	series: table.series.map((s) => cleanSeries(s)),
});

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
