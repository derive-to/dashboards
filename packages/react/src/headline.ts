import type { ResultCell } from "@derive-to/dashboards-core";
import { currencyOf, formatCell, numberFormat, numberSent, type Shape } from "./format";
import type { CellFormat } from "./messages";
import { compareExact, digitsOf } from "./renderers/exact";

// How a tile's large number is written: the one number the tile is read by.

/**
 * From this size a headline is written in whole units: $205.35 reads as an amount, the cents
 * of $1,487,340.03 as noise. It is the least amount two places write as a thousand, so no
 * headline reads "$1,000.00" beside one that reads "$1,000".
 */
const WHOLE_FROM = "999.995";

/** A headline's digits when it is written whole: a plain number or an amount of that size, never a percent or a duration. */
function wholeDigits(cell: ResultCell, column: Partial<Shape> | undefined): string | undefined {
	if (column?.format === "percent" || column?.format === "duration") return undefined;
	const digits = typeof cell === "string" ? numberSent(cell, column)?.v : digitsOf(cell);
	// Compared as decimal text, so an amount a float would round across the line stays on its side.
	return digits !== undefined && compareExact(digits.replace("-", ""), WHOLE_FROM) >= 0
		? digits
		: undefined;
}

/**
 * Whether a unit's smallest part is a hundredth or it has none: a plain number, or a currency
 * of two places or fewer. A currency written to three places (a dinar's fils) keeps them.
 */
const centsOrNone = (currency: string | undefined, locale: string | undefined) =>
	currency === undefined ||
	(numberFormat(locale, { style: "currency", currency }).resolvedOptions().maximumFractionDigits ??
		2) <= 2;

/**
 * A cell as a tile's headline, the one number it is read by. An amount or a plain number of a
 * thousand or more is written in whole units, rounded: $1,487,340 for 1487340.03. Anything
 * else is written as `formatCell` writes it, which is also how a headline is written in full.
 */
export function formatHeadline(
	cell: ResultCell,
	column?: Partial<Shape>,
	format: CellFormat = {},
): string {
	const currency = currencyOf(column?.unit);
	const digits = centsOrNone(currency, format.locale) ? wholeDigits(cell, column) : undefined;
	if (digits === undefined) return formatFigure(cell, column, format);
	const style = currency === undefined ? {} : { style: "currency" as const, currency };
	const whole = { minimumFractionDigits: 0, maximumFractionDigits: 0 };
	// Intl rounds decimal text exactly (ES2023 NumberFormat v3); the type only lacks the brand.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	const written = numberFormat(format.locale, { ...whole, ...style }).format(digits as `${number}`);
	// An amount past what Intl holds is written as infinite: its own digits are the truth.
	const said = written.includes("∞") ? formatCell(cell, column, format) : written;
	return signed(said, cell, format.locale);
}

/**
 * A figure of a number tile as `formatCell` writes it, with a true minus: the headline written
 * in full, the change under it, the second figure. One tile writes one sign.
 */
export const formatFigure = (cell: ResultCell, column?: Partial<Shape>, format: CellFormat = {}) =>
	signed(formatCell(cell, column, format), cell, format.locale);

/**
 * A headline's sign as a true minus, as the change written under it has: at that size a hyphen
 * reads as a dash. The sign is the locale's own, wherever it writes it and with the marks it
 * writes around it, and only a number has one: a text that starts with a hyphen keeps it.
 */
function signed(written: string, cell: ResultCell, locale: string | undefined): string {
	if (typeof cell === "string" && digitsOf(cell) === undefined) return written;
	const sign = numberFormat(locale, {})
		.formatToParts(-1)
		.find((part) => part.type === "minusSign")?.value;
	return sign === undefined ? written : written.replace(sign, sign.replace("-", "−"));
}
