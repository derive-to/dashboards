import { isMark, type ResultCell, type ResultColumn } from "@derive-to/dashboards-core";
import { plotValue } from "../format";
import { exactDigits } from "./exact";

// What a bar or a shade in a table's cell is measured against, and which rows and columns take
// one. A bar says how a value stands beside the others of its column, so it is measured against
// the column's largest; the total is the sum of them and takes none.

/** Whether a row folds dimensions: a total, or the rest as Other. */
export const isSummary = (cells: readonly ResultCell[]) => cells.some((cell) => isMark(cell));

/** Whether a row is a total: the sum of the rows above it, and not one of them. */
export const isTotal = (cells: readonly ResultCell[]) =>
	cells.some((cell) => isMark(cell) && cell.mark === "all");

/** The whole a percent is a part of: 100 in percent points, 1 as a fraction. */
const wholeOf = (column: ResultColumn) => (column.fraction === true ? 1 : 100);

/** A cell's size as a float: nothing for a cell with no number, infinite for an exact amount past what a float holds. */
const sizeOf = (cell: ResultCell) => {
	const digits = exactDigits(cell);
	return Math.abs(digits === undefined ? (numberOf(cell) ?? 0) : Number(digits));
};

/** A cell's number, when it has one: a cell that is not a number has none, as an empty cell has none. */
const numberOf = (cell: ResultCell) => {
	const value = plotValue(cell);
	return value === null || Number.isNaN(value) ? null : value;
};

/**
 * The size a column's values are measured against: the largest size among the rows that are
 * not a total. A percent no row takes past the whole is measured against the whole, so a rate
 * reads as how far it is to all of it, and two tables of rates compare. Past the whole (a
 * change of 200%), a percent is measured as any other value is. Infinite when a value is past
 * what a float holds: such a column is not measured (`measurable`).
 */
export function scaleOf(
	rows: readonly (readonly ResultCell[])[],
	at: number,
	column: ResultColumn,
): number {
	const sizes = rows.filter((cells) => !isTotal(cells)).map((cells) => sizeOf(cells[at] ?? null));
	const largest = sizes.reduce((most, size) => Math.max(most, size), 0);
	const whole = wholeOf(column);
	return column.format === "percent" && largest <= whole ? whole : largest;
}

/** Whether a column can be measured for bars: a float holds its largest size. */
export const measurable = (scale: number) => Number.isFinite(scale);

/**
 * How far along its column's scale a value reaches, from 0 to 1: nothing for a cell with no
 * value, or a column with nothing to measure against.
 */
export function reachOf(cell: ResultCell, scale: number): number {
	const value = numberOf(cell);
	if (value === null || !(scale > 0) || !measurable(scale)) return 0;
	return Math.min(1, Math.abs(value) / scale);
}

/** The least and the most of a column's values among the rows that are not a total; none when it has no value. */
export function rangeOf(
	rows: readonly (readonly ResultCell[])[],
	at: number,
): { least: number; most: number } | undefined {
	const values = rows
		.filter((cells) => !isTotal(cells))
		.flatMap((cells) => numberOf(cells[at] ?? null) ?? []);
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
	const value = numberOf(cell);
	if (value === null || range === undefined) return undefined;
	const at = (span: number, from: number) => (span > 0 ? Math.min(1, Math.max(0, from / span)) : 1);
	const span = range.most - range.least;
	if (Number.isFinite(span)) return at(span, value - range.least);
	// Two finite ends too far apart to subtract (-1e308 and 1e308) are weighed by halves.
	return at(range.most / 2 - range.least / 2, value / 2 - range.least / 2);
}
