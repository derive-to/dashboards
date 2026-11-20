import type { ResultColumn } from "@derive-to/dashboards-core";
import { digitsFor, fine, holds, percentDigits, tickDigits } from "./digits";
import { plainOf, plainText } from "./renderers/exact";

// The one place the kit writes a number. Every figure a tile shows (a table cell, a headline, a
// heatmap cell, a tooltip, live text, a reader table, an axis tick) is written here, by one
// rounding rule (`digits.ts`) and one sign rule (`signed`), so no two parts of a dashboard can
// write the same value two ways. `test/digits.laws.test.tsx` holds every path to both rules.

/** The minus sign every number is written with: the true one, as wide as a plus, not a hyphen. */
export const MINUS = "−";

/** A number as Intl takes it: a float, or decimal text that Intl formats exactly (ES2023 NumberFormat v3). */
export type Writable = number | `${number}`;

/** Number formats by locale and style: making one costs fifty times a format, and a table or a chart would make one for every cell. */
const FORMATS = new Map<string, Intl.NumberFormat>();

/** The number format for a locale and a style, made once. */
function numberFormat(locale: string | undefined, style: Intl.NumberFormatOptions) {
	const key = `${locale ?? ""}|${JSON.stringify(style)}`;
	const made =
		FORMATS.get(key) ?? new Intl.NumberFormat(locale, { signDisplay: "negative", ...style });
	FORMATS.set(key, made);
	return made;
}

/** The parts of a number that are its sign, wherever the locale writes it and with the marks around it. */
const SIGNS = new Set(["minusSign", "exponentMinusSign"]);

/**
 * A number in a locale and style, with the sign rule: a negative is written with a true minus,
 * in the place and with the marks the locale writes its own sign. Only a negative pays for
 * reading the parts.
 */
export function writeNumber(
	locale: string | undefined,
	style: Intl.NumberFormatOptions,
	value: Writable,
): string {
	const format = numberFormat(locale, style);
	const written = format.format(value);
	if (!written.includes("-")) return written;
	// Intl types `formatToParts` as taking a number or bigint; it reads decimal text as `format` does.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	const parts = format.formatToParts(value as number);
	return parts.map((p) => (SIGNS.has(p.type) ? p.value.replace("-", MINUS) : p.value)).join("");
}

export function currencyOf(unit: string | undefined): string | undefined {
	return unit !== undefined && /^[A-Z]{3}$/u.test(unit) ? unit : undefined;
}

/**
 * The places a number with a fraction is written to: two, or its currency's own where that
 * has more, as a dinar has three. A thousandth of a dinar is not rounded away as a cent's part.
 */
export const placesOf = (currency: string | undefined, locale?: string) =>
	currency === undefined
		? 2
		: Math.max(
				2,
				numberFormat(locale, { style: "currency", currency }).resolvedOptions()
					.maximumFractionDigits ?? 2,
			);

/** What a number's column says of how it is written. */
export type NumberShape = Partial<Pick<ResultColumn, "format" | "unit" | "signed" | "fraction">>;

const moneyOf = (currency: string | undefined) =>
	currency === undefined ? {} : { style: "currency" as const, currency };

/** A number by its column's format: a percent, a duration, money or a plain number. */
export function numberText(
	cell: number | { v: string },
	column: NumberShape | undefined,
	locale?: string,
): string {
	if (column?.format === "percent")
		return percentText(cell, column.signed === true, column.fraction === true, locale);
	if (column?.format === "duration")
		return durationText(typeof cell === "number" ? cell : Number(cell.v), locale);
	const currency = currencyOf(column?.unit);
	if (typeof cell !== "number") return exactText(cell.v, currency, locale);
	const digits = digitsFor(cell, placesOf(currency, locale));
	return writeNumber(locale, { ...digits, ...moneyOf(currency) }, cell);
}

/**
 * A value in percent points (42.5) as a percent (42.5%), or a fraction (0.425) as one. Exact
 * digits move two places as text, so Intl formats them without a float; a float is written out
 * in full and shifted as text too, so the smallest is not lost in a division.
 */
function percentText(
	cell: number | { v: string },
	signed: boolean,
	fraction: boolean,
	locale?: string,
): string {
	const style = {
		style: "percent" as const,
		...percentDigits(weigh(cell), fraction ? 1 : 100),
		signDisplay: signed ? ("exceptZero" as const) : ("negative" as const),
	};
	const digits = typeof cell === "number" ? floatText(cell) : (plainText(cell.v) ?? cell.v);
	return writeNumber(locale, style, shifted(digits, fraction));
}

/** Decimal text as Intl's percent takes it: a fraction as it is, points two places down. */
const shifted = (digits: string, fraction: boolean) =>
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- decimal text, with an exponent Intl reads
	`${digits}${fraction ? "" : "E-2"}` as `${number}`;

/**
 * A cell's value as a float, for choosing its digits only. An exact text too small for a
 * float, yet not zero, weighs as the smallest float there is, so it is never taken for zero;
 * the digits written are still the text's own.
 */
function weigh(cell: number | { v: string }): number {
	if (typeof cell === "number") return cell;
	const value = Number(cell.v);
	const digits = cell.v.split(/e/iu)[0] ?? "";
	return value === 0 && /[1-9]/u.test(digits) ? Number.MIN_VALUE : value;
}

/** A float as text Intl reads: its plain decimal digits, or what it is called when it is not a finite number. */
const floatText = (value: number) => (Number.isFinite(value) ? plainOf(value) : String(value));

const DURATION_UNITS = [
	["day", 86_400],
	["hour", 3600],
	["minute", 60],
	["second", 1],
] as const;

/** Seconds in the largest unit that keeps the value at one or more: 90 is "1.5 min". A tick keeps three figures (75 is "1.25 min"). */
function durationText(seconds: number, locale?: string, tick = false): string {
	const size = Math.abs(seconds);
	const [unit, per] = DURATION_UNITS.find(([, n]) => size >= n) ?? ["second", 1];
	const digits = tick ? tickDigits(seconds / per, 1) : digitsFor(seconds / per, 1);
	const style = { style: "unit" as const, unit, unitDisplay: "short" as const, ...digits };
	return writeNumber(locale, style, seconds / per);
}

/** Decimal text in the viewer's locale, exactly: Intl formats the digits, never a float. */
function exactText(text: string, currency: string | undefined, locale?: string): string {
	const cents = text.split(".")[1] ?? "";
	// Whole amounts read without ".00" (1,168,000); anything with cents keeps its currency's places.
	const most = placesOf(currency, locale);
	const places = /^0*$/u.test(cents)
		? 0
		: currency === undefined
			? Math.min(cents.length, most)
			: most;
	// The float only chooses how many digits are kept; the digits written are the text's own.
	const size = Math.abs(weigh({ v: text }));
	const fraction =
		size === 0 || holds(size, places)
			? { minimumFractionDigits: places, maximumFractionDigits: places }
			: fine(size);
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- decimal text, which Intl formats exactly
	const written = writeNumber(locale, { ...fraction, ...moneyOf(currency) }, text as `${number}`);
	// An amount past what Intl holds is written as infinite: its own digits are the truth.
	return written.includes("∞") ? text : written;
}

/**
 * A short axis label: 12K, $1.25M, 0.025. A tick is written in three figures, which hold
 * every round step an axis takes, so no two ticks read alike and none reads off its line.
 */
export function tickText(value: number, column: NumberShape | undefined, locale?: string): string {
	if (column?.format === "percent") {
		const fraction = column.fraction === true;
		const style = { style: "percent" as const, ...tickDigits(value, fraction ? 1 : 100) };
		return writeNumber(locale, style, shifted(floatText(value), fraction));
	}
	if (column?.format === "duration") return durationText(value, locale, true);
	const currency = currencyOf(column?.unit);
	return writeNumber(locale, { ...tickDigits(value, 1), ...moneyOf(currency) }, value);
}
