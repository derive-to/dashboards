import {
	cellDigits,
	currencyOf,
	displayOf,
	type NumberWriter,
	type ResultCell,
	signOf,
} from "@derive-to/dashboards-core";
import { formatCell, numberSent, placedColumn, type Shape, writerIn } from "./format";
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

/** A number's digits when it is of the size written whole: a thousand or more, either side of nothing. */
export function wholeDigits(
	cell: ResultCell,
	column: Partial<Shape> | undefined,
): string | undefined {
	const digits = digitsOf(cell, column);
	// Compared as decimal text, so an amount a float would round across the line stays on its side.
	return digits !== undefined && compareExact(digits.replace("-", ""), WHOLE_FROM) >= 0
		? digits
		: undefined;
}

/** A cell's digits as decimal text, a number a driver sent as text among them; none for what is no number. */
export const digitsOf = (cell: ResultCell, column: Partial<Shape> | undefined) =>
	typeof cell === "string" ? numberSent(cell, column)?.v : cellDigits(cell);

/**
 * The percents whose headline keeps a tenth of a point: from ten to under a thousand. Below
 * ten every percent is written to a tenth, or to its first figures, already, and so is one
 * that rounds up to ten (9.96 is "10.0%" in a cell, which a headline must not say less than);
 * from a thousand a tenth of a point is noise, as cents are from a thousand dollars.
 */
const TENTHS = { from: 10, under: 999.95 };

/** Whether a percent's headline keeps a tenth of a point (`TENTHS`), by its digits. */
function keepsTenth(digits: string, fraction: boolean): boolean {
	const points = Math.abs(Number(digits)) * (fraction ? 100 : 1);
	return points >= TENTHS.from && points < TENTHS.under;
}

/** The style of a rate's headline: at most a tenth of a point, a whole rate whole, signed as its column says (core's `signOf`). */
const rateStyle = (column: Partial<Shape>): Intl.NumberFormatOptions => ({
	style: "percent",
	minimumFractionDigits: 0,
	maximumFractionDigits: 1,
	...signOf(column),
});

/**
 * A rate as a headline, from ten percent to under a thousand: to a tenth of a point (25.2%),
 * where a cell keeps whole percents. A tile's rate is read against what it was, and half a
 * point is a change to see in both; a whole rate is written whole (25%). Null for a smaller
 * or a larger rate, written as everywhere, or for what is no number.
 */
function rateText(cell: ResultCell, column: Partial<Shape>, writer: NumberWriter) {
	const digits = digitsOf(cell, column);
	const fraction = column.fraction === true;
	if (digits === undefined || !keepsTenth(digits, fraction)) return null;
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- decimal text, with an exponent Intl reads
	const shifted = `${digits}${fraction ? "" : "E-2"}` as `${number}`;
	const written = writer.styled(rateStyle(column), shifted);
	// A rate past what Intl holds is written as infinite: its own digits are the truth.
	return written.includes("∞") ? null : written;
}

/**
 * Whether a column's numbers can be written in whole units at all: not a percent or a duration,
 * nor a currency of three places, nor one a person set the places of (those places are kept).
 */
export const takesWhole = (column: Partial<Shape> | undefined, locale: string | undefined) =>
	column?.places === undefined &&
	column?.format !== "percent" &&
	column?.format !== "duration" &&
	// A currency written to three places keeps them: a thousandth of it is not a cent's part.
	writerIn(locale).places(currencyOf(column?.unit)) <= 2;

/**
 * A cell in whole units, rounded, when it is an amount or a plain number of a thousand or
 * more: $1,487,340 for 1487340.03. Null for anything else, and for an amount past what Intl
 * holds, whose own digits are the truth.
 */
export function wholeText(
	cell: ResultCell,
	column: Partial<Shape> | undefined,
	format: CellFormat,
	headline: ResultCell = cell,
): string | null {
	// Whole units are the headline's to say: a figure beside it is written in its places.
	const large = takesWhole(column, format.locale) && wholeDigits(headline, column) !== undefined;
	const digits = large ? digitsOf(cell, column) : undefined;
	if (digits === undefined) return null;
	const currency = currencyOf(column?.unit);
	const style = currency === undefined ? {} : { style: "currency" as const, currency };
	// In whole units a change still says which way it went: a rise keeps its plus (core's `signOf`).
	const whole = { minimumFractionDigits: 0, maximumFractionDigits: 0, ...signOf(column ?? {}) };
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- decimal text, which Intl rounds exactly
	const written = writerIn(format.locale).styled({ ...whole, ...style }, digits as `${number}`);
	return written.includes("∞") ? null : written;
}

/**
 * A cell as a tile's headline, the one number it is read by. An amount or a plain number of a
 * thousand or more is written in whole units, rounded: $1,487,340 for 1487340.03. A rate of
 * ten percent or more keeps a tenth of a point: 25.2%. Anything else is written as
 * `formatCell` writes it, which is also how a headline is written in full.
 * A figure that stands beside the headline (its change, the period before) passes the
 * headline as `headline` and is written in its places: "1,981" then "+249 from 1,732".
 */
export function formatHeadline(
	cell: ResultCell,
	column?: Partial<Shape>,
	format: CellFormat = {},
	headline: ResultCell = cell,
): string {
	// The places a person asked for are what is written: no headline rule rounds them away.
	if (placedColumn(column, format)?.places !== undefined) return formatCell(cell, column, format);
	const rate =
		column?.format === "percent" ? rateText(cell, column, writerIn(format.locale)) : null;
	return wholeText(cell, column, format, headline) ?? rate ?? formatCell(cell, column, format);
}

/**
 * A headline's value in full, a pointer away from it: as a cell writes it (an amount with its
 * cents), except a rate, whose headline says more than a cell does (25.2% for 25%) and is its
 * own value in full.
 */
export function formatFull(
	cell: ResultCell,
	column?: Partial<Shape>,
	format: CellFormat = {},
): string {
	if (placedColumn(column, format)?.places !== undefined) return formatCell(cell, column, format);
	const rate =
		column?.format === "percent" ? rateText(cell, column, writerIn(format.locale)) : null;
	return rate ?? formatCell(cell, column, format);
}

/**
 * A writer of a headline, or of a figure beside one (its change, the period before), which
 * passes the headline so it is written in its places.
 */
export type HeadlineWriter = (
	cell: ResultCell,
	column?: Partial<Shape>,
	format?: CellFormat,
	headline?: ResultCell,
) => string;

/**
 * How a number tile writes its large value, and what that value is read against (the period
 * before): in full where its widget asks (`display.full`), else as a headline. In full is
 * `formatFull`: an amount with its cents, and a rate with the tenth its headline has, never the
 * whole percent of a cell, which says less than the headline does.
 */
export const headlineWriterOf = (widget: { display?: unknown }): HeadlineWriter =>
	displayOf("number", widget.display).full === true ? formatFull : formatHeadline;
