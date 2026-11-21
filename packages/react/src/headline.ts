import { cellDigits, currencyOf, type ResultCell } from "@derive-to/dashboards-core";
import { formatCell, numberSent, type Shape, writerIn } from "./format";
import type { CellFormat } from "./messages";
import { compareExact } from "./renderers/exact";

// How a tile's large number is written: the one number the tile is read by. It is written by
// core's one writer as every number is, with its sign and rounding rules; only its places differ.

/**
 * From this size a headline is written in whole units: $205.35 reads as an amount, the cents
 * of $1,487,340.03 as noise. It is the least amount two places write as a thousand, so no
 * headline reads "$1,000.00" beside one that reads "$1,000".
 */
const WHOLE_FROM = "999.995";

/** A cell's decimal digits: an exact or float value, or a number a driver sent as its text. */
const digitsOf = (cell: ResultCell, column: Partial<Shape> | undefined) =>
	typeof cell === "string" ? numberSent(cell, column)?.v : cellDigits(cell);

/**
 * Whether a headline of this value is written in whole units: a plain number or an amount of
 * that size, in a currency of two places or fewer, never a percent or a duration.
 */
function writtenWhole(
	headline: ResultCell,
	column: Partial<Shape> | undefined,
	places: number,
): boolean {
	if (column?.format === "percent" || column?.format === "duration" || places > 2) return false;
	const digits = digitsOf(headline, column);
	// Compared as decimal text, so an amount a float would round across the line stays on its side.
	return digits !== undefined && compareExact(digits.replace("-", ""), WHOLE_FROM) >= 0;
}

/**
 * A cell as a tile's headline, the one number it is read by. An amount or a plain number of a
 * thousand or more is written in whole units, rounded: $1,487,340 for 1487340.03. Anything
 * else is written as `formatCell` writes it, which is also how a headline is written in full.
 * A figure that stands beside the headline (its change, the period before) passes the
 * headline as `headline` and is written in its places: "1,981" then "+249 from 1,732".
 */
export function formatHeadline(
	cell: ResultCell,
	column?: Partial<Shape>,
	format: CellFormat = {},
	headline: ResultCell = cell,
): string {
	const currency = currencyOf(column?.unit);
	const writer = writerIn(format.locale);
	const digits = digitsOf(cell, column);
	if (digits === undefined || !writtenWhole(headline, column, writer.places(currency))) {
		return formatCell(cell, column, format);
	}
	const style = currency === undefined ? {} : { style: "currency" as const, currency };
	const whole = { minimumFractionDigits: 0, maximumFractionDigits: 0 };
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- decimal text, which Intl rounds exactly
	const written = writer.styled({ ...whole, ...style }, digits as `${number}`);
	// An amount past what Intl holds is written as infinite: its own digits are the truth.
	return written.includes("∞") ? formatCell(cell, column, format) : written;
}
