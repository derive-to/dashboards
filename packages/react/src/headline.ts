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
 * A cell as a tile's headline, the one number it is read by. An amount or a plain number of a
 * thousand or more is written in whole units, rounded: $1,487,340 for 1487340.03. Anything
 * else is written as `formatCell` writes it, which is also how a headline is written in full.
 */
export function formatHeadline(
	cell: ResultCell,
	column?: Partial<Shape>,
	format: CellFormat = {},
): string {
	const digits = wholeDigits(cell, column);
	if (digits === undefined) return minus(formatCell(cell, column, format));
	const currency = currencyOf(column?.unit);
	const style = currency === undefined ? {} : { style: "currency" as const, currency };
	const whole = { minimumFractionDigits: 0, maximumFractionDigits: 0 };
	// Intl rounds decimal text exactly (ES2023 NumberFormat v3); the type only lacks the brand.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	const written = numberFormat(format.locale, { ...whole, ...style }).format(digits as `${number}`);
	// An amount past what Intl holds is written as infinite: its own digits are the truth.
	return minus(written.includes("∞") ? formatCell(cell, column, format) : written);
}

/** A headline's sign as a true minus, as the change written under it has: at that size a hyphen reads as a dash. */
const minus = (written: string) => written.replace(/^-/u, "−");
