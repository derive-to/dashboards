import { isMark, type ResultCell, type ResultColumn, roleOf } from "@derive-to/dashboards-core";
import { plotValue } from "../format";

// What a bar or a shade in a table's cell is measured against, and which rows and columns take
// one. A bar says how a value stands beside the others of its column, so it is measured against
// the column's largest; the total is the sum of them and takes none.

/** Whether a column holds values: a measure or a calc. */
export const isValue = (column: ResultColumn) =>
	roleOf(column) === "measure" || roleOf(column) === "calc";

/** Whether a row folds dimensions: a total, or the rest as Other. */
export const isSummary = (cells: readonly ResultCell[]) => cells.some((cell) => isMark(cell));

/** Whether a row is a total: the sum of the rows above it, and not one of them. */
export const isTotal = (cells: readonly ResultCell[]) =>
	cells.some((cell) => isMark(cell) && cell.mark === "all");

/** The whole a percent is a part of: 100 in percent points, 1 as a fraction. */
const wholeOf = (column: ResultColumn) => (column.fraction === true ? 1 : 100);

/**
 * The size a column's values are measured against: the largest size among the rows that are
 * not a total. A percent no row takes past the whole is measured against the whole, so a rate
 * reads as how far it is to all of it, and two tables of rates compare.
 */
export function scaleOf(
	rows: readonly (readonly ResultCell[])[],
	at: number,
	column: ResultColumn,
): number {
	const sizes = rows
		.filter((cells) => !isTotal(cells))
		.map((cells) => Math.abs(plotValue(cells[at] ?? null) ?? 0));
	const largest = sizes.reduce((most, size) => Math.max(most, size), 0);
	const whole = wholeOf(column);
	return column.format === "percent" && largest <= whole ? whole : largest;
}

/**
 * How far along its column's scale a value reaches, from 0 to 1: nothing for a cell with no
 * value, or a column with nothing to measure against.
 */
export function reachOf(cell: ResultCell, scale: number): number {
	const value = plotValue(cell);
	if (value === null || !(scale > 0)) return 0;
	return Math.min(1, Math.abs(value) / scale);
}

/** The least and the most of a column's values among the rows that are not a total; none when it has no value. */
export function rangeOf(
	rows: readonly (readonly ResultCell[])[],
	at: number,
): { least: number; most: number } | undefined {
	const values = rows
		.filter((cells) => !isTotal(cells))
		.flatMap((cells) => plotValue(cells[at] ?? null) ?? []);
	const [first] = values;
	if (first === undefined) return undefined;
	return values.reduce(
		(range, value) => ({ least: Math.min(range.least, value), most: Math.max(range.most, value) }),
		{ least: first, most: first },
	);
}

/**
 * How deep a cell is shaded, from 0 to 1: where its value stands between its column's least
 * and most, so the differences inside a column show whatever its size. A column of one value
 * is shaded in full. Nothing for a cell with no value.
 */
export function depthOf(
	cell: ResultCell,
	range: { least: number; most: number } | undefined,
): number | undefined {
	const value = plotValue(cell);
	if (value === null || range === undefined) return undefined;
	const span = range.most - range.least;
	return span > 0 ? Math.min(1, Math.max(0, (value - range.least) / span)) : 1;
}
