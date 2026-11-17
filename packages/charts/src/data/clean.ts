import type { Series, TimeTable, Value } from "./types";

// A number that is not finite (a division by zero upstream, a failed parse) is not a value a
// chart can draw. Every kind reads its data through here, so such a number is treated as
// missing: its place is left empty, and it never reaches a scale or a path.

/** The value when it can be drawn, else none. */
export const drawable = (value: Value | undefined): Value =>
	value === null || value === undefined || !Number.isFinite(value) ? null : value;

/** A series with every value that cannot be drawn taken as missing. */
export function cleanSeries(series: Series): Series {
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
