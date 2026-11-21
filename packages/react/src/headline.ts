import {
	cellDigits,
	currencyOf,
	displayOf,
	type NumberWriter,
	type ResultCell,
} from "@derive-to/dashboards-core";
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

/** A headline's digits when it is written whole: a plain number or an amount of that size, never a percent or a duration. */
function wholeDigits(cell: ResultCell, column: Partial<Shape> | undefined): string | undefined {
	if (column?.format === "percent" || column?.format === "duration") return undefined;
	const digits = digitsOf(cell, column);
	// Compared as decimal text, so an amount a float would round across the line stays on its side.
	return digits !== undefined && compareExact(digits.replace("-", ""), WHOLE_FROM) >= 0
		? digits
		: undefined;
}

/** A cell's digits as decimal text, a number a driver sent as text among them; none for what is no number. */
const digitsOf = (cell: ResultCell, column: Partial<Shape> | undefined) =>
	typeof cell === "string" ? numberSent(cell, column)?.v : cellDigits(cell);

/**
 * The percents whose headline keeps a tenth of a point: from the least a tenth writes as ten,
 * to under a thousand. Below ten every percent is written to a tenth, or to its first figures,
 * already; from a thousand a tenth of a point is noise, as cents are from a thousand dollars.
 */
const TENTHS = { from: 9.95, under: 999.95 };

/** Whether a percent's headline keeps a tenth of a point (`TENTHS`), by its digits. */
function keepsTenth(digits: string, fraction: boolean): boolean {
	const points = Math.abs(Number(digits)) * (fraction ? 100 : 1);
	return points >= TENTHS.from && points < TENTHS.under;
}

/** The style of a rate's headline: at most a tenth of a point, a whole rate whole, signed as its column says. */
const rateStyle = (signed: boolean): Intl.NumberFormatOptions => ({
	style: "percent",
	minimumFractionDigits: 0,
	maximumFractionDigits: 1,
	signDisplay: signed ? "exceptZero" : "negative",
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
	const written = writer.styled(rateStyle(column.signed === true), shifted);
	// A rate past what Intl holds is written as infinite: its own digits are the truth.
	return written.includes("∞") ? null : written;
}

/**
 * A cell as a tile's headline, the one number it is read by. An amount or a plain number of a
 * thousand or more is written in whole units, rounded: $1,487,340 for 1487340.03. A rate of
 * ten percent or more keeps a tenth of a point: 25.2%. Anything else is written as
 * `formatCell` writes it, which is also how a headline is written in full.
 */
export function formatHeadline(
	cell: ResultCell,
	column?: Partial<Shape>,
	format: CellFormat = {},
): string {
	const currency = currencyOf(column?.unit);
	const writer = writerIn(format.locale);
	// A currency written to three places keeps them: a thousandth of it is not a cent's part.
	const digits = writer.places(currency) <= 2 ? wholeDigits(cell, column) : undefined;
	const rate = column?.format === "percent" ? rateText(cell, column, writer) : null;
	if (digits === undefined) return rate ?? formatCell(cell, column, format);
	const style = currency === undefined ? {} : { style: "currency" as const, currency };
	const whole = { minimumFractionDigits: 0, maximumFractionDigits: 0 };
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- decimal text, which Intl rounds exactly
	const written = writer.styled({ ...whole, ...style }, digits as `${number}`);
	// An amount past what Intl holds is written as infinite: its own digits are the truth.
	return written.includes("∞") ? formatCell(cell, column, format) : written;
}

/**
 * How a number tile writes its large value, and what that value is read against (the period
 * before): in full where its widget asks (`display.full`), else as a headline.
 */
export const headlineWriterOf = (widget: { display?: unknown }) =>
	displayOf("number", widget.display).full === true ? formatCell : formatHeadline;
