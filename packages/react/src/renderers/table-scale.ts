import { cellDigits, isMark, type ResultCell, type ResultColumn } from "@derive-to/dashboards-core";
import { plotValue } from "../format";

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
	const digits = cellDigits(cell);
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
 * change of 200%), a percent is measured as any other value is, and so is one in a column on
 * both sides of zero (`centred`): a change of -8% is no part of a whole. Infinite when a value is
 * past what a float holds: such a column is not measured (`measurable`).
 */
export function scaleOf(
	rows: readonly (readonly ResultCell[])[],
	at: number,
	column: ResultColumn,
	centred = false,
): number {
	const sizes = rows.filter((cells) => !isTotal(cells)).map((cells) => sizeOf(cells[at] ?? null));
	const largest = sizes.reduce((most, size) => Math.max(most, size), 0);
	const whole = wholeOf(column);
	return !centred && column.format === "percent" && largest <= whole ? whole : largest;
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

/**
 * Whether a column's values fall on both sides of zero, among the rows that are neither a total
 * nor Other: its bars then run either way from a centre line, and its shade is two hues. Read
 * from the values, not the column's `signed`: a difference from an average crosses zero too.
 */
export function crossesZero(rows: readonly (readonly ResultCell[])[], at: number): boolean {
	const values = rows
		.filter((cells) => !isSummary(cells))
		.flatMap((cells) => numberOf(cells[at] ?? null) ?? []);
	return values.some((value) => value < 0) && values.some((value) => value > 0);
}

/**
 * How deep a cell of a column on both sides of zero is shaded, from 0 to 1, and on which side:
 * its size beside the largest size on either side, as the heatmap tile shades a range that
 * crosses zero, so each hue is paler toward zero. Nothing for a cell with no value.
 */
export function sideDepthOf(
	cell: ResultCell,
	range: { least: number; most: number } | undefined,
): { depth: number; below: boolean } | undefined {
	const value = numberOf(cell);
	if (value === null || range === undefined) return undefined;
	const largest = Math.max(Math.abs(range.least), Math.abs(range.most));
	return { depth: shareOfLargest(Math.abs(value), largest), below: value < 0 };
}

/** A size beside the largest, from 0 to 1. Beside an infinite largest, only an infinite size is all of it. */
function shareOfLargest(size: number, largest: number) {
	if (!(largest > 0)) return 1;
	if (!Number.isFinite(largest)) return Number.isFinite(size) ? 0 : 1;
	return Math.min(1, size / largest);
}

/** The round numbers a scale may end on, as multiples of a power of ten. */
const ROUND = [1, 2, 2.5, 5, 10];

/** The least round number (1, 2, 2.5 or 5 times a power of ten) a size is not past. */
function roundUp(size: number): number {
	if (!(size > 0) || !Number.isFinite(size)) return size;
	const unit = 10 ** Math.floor(Math.log10(size));
	if (unit === 0) return size;
	return (ROUND.find((step) => step * unit >= size) ?? 10) * unit;
}

/**
 * The end of the scale a column's dots stand on: the least round number no value of the column
 * is past, the total's among them, since the total stands on the scale too. A rate of 41% at
 * most is read on a scale to 50%, where a scale to the whole would crowd every dot to one end.
 */
export function dotScale(rows: readonly (readonly ResultCell[])[], at: number) {
	let least = 0;
	let most = 0;
	for (const row of rows) {
		const value = numberOf(row[at] ?? null) ?? 0;
		least = Math.min(least, value);
		most = Math.max(most, value);
	}
	return { least: -roundUp(-least), most: roundUp(most) };
}

/** A dot and a benchmark use the same signed coordinate on the track. */
export function dotReach(cell: ResultCell, bounds: ReturnType<typeof dotScale>) {
	if (bounds.least === bounds.most) return numberOf(cell) === null ? undefined : 0;
	return depthOf(cell, bounds);
}

/**
 * Of two columns, which is the whole and which a part of it: the part is the one no row has
 * more of than of the other, and never less than nothing. None when neither is, on some row: two
 * values that are not a whole and its part are not drawn as one bar.
 */
export function wholeAndPart(
	rows: readonly (readonly ResultCell[])[],
	a: number,
	b: number,
): { whole: number; part: number } | undefined {
	const pairs = rows.flatMap((cells): [number, number][] => {
		const [one, other] = [numberOf(cells[a] ?? null), numberOf(cells[b] ?? null)];
		return one === null || other === null ? [] : [[one, other]];
	});
	if (pairs.length === 0 || pairs.some(([one, other]) => one < 0 || other < 0)) return undefined;
	if (pairs.every(([one, other]) => other <= one)) return { whole: a, part: b };
	return pairs.every(([one, other]) => one <= other) ? { whole: b, part: a } : undefined;
}

/** How much of a row's whole its part is, from 0 to 1; none for a row with no whole or no part. */
export function shareOf(whole: ResultCell, part: ResultCell): number | undefined {
	const [all, some] = [numberOf(whole), numberOf(part)];
	if (all === null || some === null || !(all > 0)) return undefined;
	return Math.min(1, Math.max(0, some / all));
}
