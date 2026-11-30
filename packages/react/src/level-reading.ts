import type { ResultColumn } from "@derive-to/dashboards-core";

// How a value reads, and the reading a level takes. Two columns are read on one scale when they
// share a unit, whether they are a percent (and of which kind: in points, or a fraction of one)
// and whether they are a duration: as the dashboards put two values on one axis. A plain number
// and a currency say nothing a unit does not, so a money calc and a money measure read alike.
// A level a tile reads (a bar's or a line's level, a scatter's, an interval's line, a number's
// target) is a calc of the tile's own query, and core gives a calc of a literal no unit of its
// own: such a level takes the reading of the values it is a level of, so 40000 beside dollars
// is $40,000 and 0.5 beside a rate of fractions is 50%. A level that states a reading (a unit,
// a percent, a duration) is read only beside values read the same way.

/** What a column's values read as. */
type Reading = Pick<ResultColumn, "unit" | "format" | "fraction">;

/** A column's format as far as it says how its values read: a plain number and a currency say nothing a unit does not. */
const shownAs = (column: Reading) =>
	column.format === "number" || column.format === "currency" ? undefined : column.format;

/** Identity of one chart axis, including how a percent stores its values. */
export const readingKey = (c: Reading) => JSON.stringify([c.unit, shownAs(c), c.fraction === true]);

/** Whether two columns are read on one scale: one unit, one kind of percent or duration, or neither. */
export const sameReading = (a: Reading, b: Reading): boolean => readingKey(a) === readingKey(b);

/** Whether a column says how its values read: a unit, a percent or a duration. */
const states = (column: Reading) =>
	column.unit !== undefined || shownAs(column) !== undefined || column.fraction === true;

/**
 * The column a level is read and written by, beside the values it is a level of: its own where
 * it reads as they do, theirs where it says no reading of its own (a calc of a constant), and
 * none where it states another reading, for a level is a place on their scale.
 */
export function levelReading(level: ResultColumn, of: ResultColumn): ResultColumn | undefined {
	if (states(level)) return sameReading(level, of) ? level : undefined;
	const { unit: _unit, format: _format, fraction: _fraction, ...own } = level;
	return {
		...own,
		...(of.unit === undefined ? {} : { unit: of.unit }),
		...(of.format === undefined ? {} : { format: of.format }),
		...(of.fraction === undefined ? {} : { fraction: of.fraction }),
	};
}
