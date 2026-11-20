import { plainDecimal, plainDecimalText } from "../exact/text";
import type { ResultColumn } from "../result/types";
import { digitsFor, fine, holds, percentDigits, tickDigits } from "./digits";
import { currencyOf, type Formats, moneyOf, placesIn, writeStyled } from "./write";

// A number by what its column says of it: a percent, a duration, money or a plain number, in
// full or as an axis tick. The digits are `digits.ts`'s, the sign `write.ts`'s.

/** What a number's column says of how it is written. */
export type NumberShape = Partial<Pick<ResultColumn, "format" | "unit" | "signed" | "fraction">>;

/** A number to write: a float, or an exact amount's decimal text. */
export type NumberValue = number | { v: string };

/**
 * A cell's value as a float, for choosing its digits only. An exact text too small for a
 * float, yet not zero, weighs as the smallest float there is, so it is never taken for zero;
 * the digits written are still the text's own.
 */
function weigh(cell: NumberValue): number {
	if (typeof cell === "number") return cell;
	const value = Number(cell.v);
	const digits = cell.v.split(/e/iu)[0] ?? "";
	return value === 0 && /[1-9]/u.test(digits) ? Number.MIN_VALUE : value;
}

/** A float as text Intl reads: its plain decimal digits, or what it is called when it is not a finite number. */
const floatText = (value: number) => plainDecimal(value) ?? String(value);

/** Decimal text as Intl's percent takes it: a fraction as it is, points two places down. */
const shifted = (digits: string, fraction: boolean): `${number}` =>
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- decimal text, with an exponent Intl reads
	`${digits}${fraction ? "" : "E-2"}` as `${number}`;

/**
 * A value in percent points (42.5) as a percent (42.5%), or a fraction (0.425) as one. Exact
 * digits move two places as text, so Intl formats them without a float; a float is written out
 * in full and shifted as text too, so the smallest is not lost in a division.
 */
function percentText(formats: Formats, cell: NumberValue, shape: NumberShape): string {
	const fraction = shape.fraction === true;
	const style: Intl.NumberFormatOptions = {
		style: "percent",
		...percentDigits(weigh(cell), fraction ? 1 : 100),
		signDisplay: shape.signed === true ? "exceptZero" : "negative",
	};
	const digits = typeof cell === "number" ? floatText(cell) : (plainDecimalText(cell.v) ?? cell.v);
	return writeStyled(formats, style, shifted(digits, fraction));
}

const DURATION_UNITS = [
	["day", 86_400],
	["hour", 3600],
	["minute", 60],
	["second", 1],
] as const;

/** Seconds in the largest unit that keeps the value at one or more: 90 is "1.5 min". A tick keeps three figures (75 is "1.25 min"). */
function durationText(formats: Formats, seconds: number, tick: boolean): string {
	const size = Math.abs(seconds);
	const [unit, per] = DURATION_UNITS.find(([, n]) => size >= n) ?? ["second", 1];
	const digits = tick ? tickDigits(seconds / per, 1, false) : digitsFor(seconds / per, 1);
	const style = { style: "unit" as const, unit, unitDisplay: "short" as const, ...digits };
	return writeStyled(formats, style, seconds / per);
}

/** Decimal text in the reader's locale, exactly: Intl formats the digits, never a float. */
function exactText(text: string, formats: Formats, currency: string | undefined): string {
	const cents = text.split(".")[1] ?? "";
	// Whole amounts read without ".00" (1,168,000); anything with cents keeps its currency's places.
	const most = placesIn(formats, currency);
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
	const digits = text as `${number}`;
	const written = writeStyled(formats, { ...fraction, ...moneyOf(currency) }, digits);
	// An amount past what Intl holds is written as infinite: its own digits are the truth.
	return written.includes("∞") ? text : written;
}

/** A number in full, by its column's shape: a float to its places while they hold it, else its first figures. */
export function textOf(value: NumberValue, shape: NumberShape, formats: Formats): string {
	if (shape.format === "percent") return percentText(formats, value, shape);
	const seconds = typeof value === "number" ? value : Number(value.v);
	if (shape.format === "duration") return durationText(formats, seconds, false);
	const currency = currencyOf(shape.unit);
	if (typeof value !== "number") return exactText(value.v, formats, currency);
	const digits = digitsFor(value, placesIn(formats, currency));
	return writeStyled(formats, { ...digits, ...moneyOf(currency) }, value);
}

/** A value of a percent or a plain or money tick, short: three figures, compact. */
export function tickOf(value: number, shape: NumberShape, formats: Formats): string {
	if (shape.format === "percent") {
		const fraction = shape.fraction === true;
		const style = { style: "percent" as const, ...tickDigits(value, fraction ? 1 : 100, false) };
		return writeStyled(formats, style, shifted(floatText(value), fraction));
	}
	if (shape.format === "duration") return durationText(formats, value, true);
	const currency = currencyOf(shape.unit);
	const digits = tickDigits(value, 1, currency !== undefined);
	return writeStyled(formats, { ...digits, ...moneyOf(currency) }, value);
}
