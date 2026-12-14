import { plainDecimal, plainDecimalText } from "../exact/text";
import type { ResultColumn } from "../result/types";
import { digitsFor, fine, holds, percentDigits, tickDigits } from "./digits";
import { currencyOf, type Formats, MINUS, moneyOf, writeStyled } from "./write";

// A number by what its column says of it: a percent, a duration, money or a plain number, in
// full or as an axis tick. The digits are `digits.ts`'s, the sign `write.ts`'s.

/**
 * What a number's column says of how it is written. A duration's `unit` is what its values
 * count (seconds when left out, `microsecond` for an `elapsed`); `beside` is a value it is
 * written next to, counted alike: a duration is then written in that value's unit, so a change
 * reads "+0.8 days" beside "4.8 days", never "+19.2 hr", and an axis's ticks read in the one
 * unit it steps in.
 */
export type NumberShape = Partial<
	Pick<ResultColumn, "format" | "unit" | "signed" | "fraction" | "places" | "durationUnit">
> & {
	beside?: number;
};

/** The places a person asked for, as Intl takes them: kept though the value comes to a whole one. */
const asked = (places: number): Intl.NumberFormatOptions => ({
	minimumFractionDigits: places,
	maximumFractionDigits: places,
});

/** The most places a person can ask for, and Intl writes. */
const PLACES_MOST = 6;

/** Places a person asked for, as a whole count Intl takes: 0 to 6. */
const placesOf = (places: number): number =>
	Number.isFinite(places) ? Math.min(PLACES_MOST, Math.max(0, Math.round(places))) : 0;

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

/** What a value that is no finite number is written as, on every path: the text of no value. */
const NO_NUMBER = "–";

/** A value's plain decimal digits; undefined for NaN, an infinity, or text that is no number. */
const digitsOf = (value: NumberValue): string | undefined =>
	typeof value === "number" ? plainDecimal(value) : plainDecimalText(value.v);

/**
 * The sign a column's numbers are written with. A change (`signed`) says which way it went,
 * so a rise has its plus (+2.32, +$340.03) and nothing has neither; anything else has a sign
 * only when it is below nothing.
 */
export const signOf = (shape: NumberShape): Intl.NumberFormatOptions => ({
	signDisplay: shape.signed === true ? "exceptZero" : "negative",
});

/** Decimal text as Intl's percent takes it: a fraction as it is, points two places down. */
const shifted = (digits: string, fraction: boolean): `${number}` =>
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- decimal text, with an exponent Intl reads
	`${digits}${fraction ? "" : "E-2"}` as `${number}`;

/**
 * A value in percent points (42.5) as a percent (42.5%), or a fraction (0.425) as one. Exact
 * digits move two places as text, so Intl formats them without a float; a float is written out
 * in full and shifted as text too, so the smallest is not lost in a division.
 */
function percentText(
	formats: Formats,
	cell: NumberValue,
	digits: string,
	shape: NumberShape,
): string {
	const fraction = shape.fraction === true;
	const points = Math.abs(weigh(cell)) * (fraction ? 100 : 1);
	const style: Intl.NumberFormatOptions = {
		style: "percent",
		...(shape.places === undefined
			? { ...percentDigits(weigh(cell), fraction ? 1 : 100), ...signOf(shape) }
			: placed(points, shape.places, shape, tinyPercent(cell, shape.places, fraction))),
	};
	return writeStyled(formats, style, shifted(digits, fraction));
}

/** The units a duration is written in, largest first, each in seconds. */
const DURATION_UNITS = [
	["day", 86_400],
	["hour", 3600],
	["minute", 60],
	["second", 1],
] as const;

/** How many of what a duration's values count make a second: one, or a million microseconds. */
const perSecond = (unit: string | undefined) => (unit === "microsecond" ? 1e6 : 1);

/**
 * The sizes of the units a duration is written in (a day, an hour, a minute, a second), largest
 * first, counted as its values are; none for a value that is no duration. An axis steps in
 * whole numbers of one of them.
 */
export function durationUnits(shape: NumberShape): readonly number[] | undefined {
	if (shape.format !== "duration") return undefined;
	const per = perSecond(shape.unit);
	return DURATION_UNITS.map(([, seconds]) => seconds * per);
}

/**
 * A duration as it is read, in its two largest units joined as the locale joins them: 471
 * seconds is "7m 51s", 5,700 is "1h 35m", a whole minute "1m". To the nearest second, then cut
 * to its two largest units, as a clock reads: 1 day 13 hours 40 minutes is "1d 13h", never "1d
 * 14h", and 59.6 seconds is "1m". Under a second it keeps two figures in the same style ("0.4s"),
 * so one column never mixes "0.4 sec" with "1s".
 */
function partsText(formats: Formats, seconds: number): string {
	const size = Math.abs(seconds);
	const part = (n: number, name: string) =>
		writeStyled(
			formats,
			{ style: "unit", unit: name, unitDisplay: "narrow", maximumFractionDigits: 0 },
			n,
		);
	if (size > 0 && size < 0.5) {
		const tiny = writeStyled(
			formats,
			{ style: "unit", unit: "second", unitDisplay: "narrow", maximumSignificantDigits: 2 },
			size,
		);
		return seconds < 0 ? `${MINUS}${tiny}` : tiny;
	}
	// To the nearest second, which can carry up (59.6 seconds is a minute); the units under the
	// second one are cut, not rounded.
	const whole = Math.round(size);
	const at = largestUnit(whole);
	const [unit, length] = DURATION_UNITS[at] ?? ["second", 1];
	const next = DURATION_UNITS[at + 1];
	const count = Math.floor(whole / length);
	const left = next === undefined ? 0 : Math.floor((whole - count * length) / next[1]);
	const rest = next?.[0] ?? unit;
	const text =
		left === 0 ? part(count, unit) : formats.units([part(count, unit), part(left, rest)]);
	return seconds < 0 ? `${MINUS}${text}` : text;
}

/** The place in DURATION_UNITS of the largest unit a size holds once: seconds under a second. */
const largestUnit = (size: number) => {
	const at = DURATION_UNITS.findIndex(([, n]) => size >= n);
	return at === -1 ? DURATION_UNITS.length - 1 : at;
};

/**
 * A duration in the largest unit that keeps it, or the value it is written beside, at one or
 * more: 90 seconds is "1.5 min". A tick keeps three figures (75 seconds is "1.25 min"). A
 * change has its sign (`signOf`). A value with no unit picked, no places asked and no sign is
 * written in its two largest units instead (`partsText`), as a time is read.
 */
function durationText(
	formats: Formats,
	value: number,
	at: { shape: NumberShape; tick: boolean },
): string {
	const seconds = value / perSecond(at.shape.unit);
	const parts = readsPlain(at) ? partsText(formats, seconds) : undefined;
	if (parts !== undefined) return parts;
	const size = Math.abs((at.shape.beside ?? value) / perSecond(at.shape.unit));
	// The unit a person picked, whatever the size, for a value; an axis keeps the unit it steps in.
	const picked = at.tick
		? undefined
		: DURATION_UNITS.find(([name]) => name === at.shape.durationUnit);
	const [unit, length] = picked ?? DURATION_UNITS.find(([, n]) => size >= n) ?? ["second", 1];
	const count = seconds / length;
	const digits = durationDigits(count, at);
	// The digits' own sign (a slight change keeps its direction) has the last word.
	const style = { style: "unit" as const, unit, unitDisplay: "short" as const };
	return writeStyled(formats, { ...style, ...signOf(at.shape), ...digits }, count);
}

/** A value with no unit picked, no places asked, no sign and nothing it is written beside. */
const readsPlain = (at: { shape: NumberShape; tick: boolean }) =>
	!at.tick &&
	at.shape.durationUnit === undefined &&
	at.shape.places === undefined &&
	at.shape.signed !== true &&
	at.shape.beside === undefined;

/** A duration's digits: the places a person asked for in full, else a tick's or a value's own. */
function durationDigits(count: number, at: { shape: NumberShape; tick: boolean }) {
	if (!at.tick && at.shape.places !== undefined)
		return placed(Math.abs(count), at.shape.places, at.shape);
	return at.tick ? tickDigits(count, 1, false) : digitsFor(count, 1);
}

/**
 * The digits of a number written to the places a person asked for, with the writer's own two
 * rules kept: a change too small for them still says which way it went ("−0.0"), and a number
 * that is not zero never reads as zero (0.4 at no places reads "0.4", not "0").
 */
function placed(
	size: number,
	places: number,
	shape: NumberShape,
	/** Whether it rounds to zero at its places though it is not zero, where a float cannot tell. */
	tiny?: boolean,
): Intl.NumberFormatOptions {
	const at = placesOf(places);
	if (slight(size, at, shape)) return slightDigits(at);
	if (tiny ?? (size !== 0 && size < 0.5 * 10 ** -at)) return { ...fine(size), ...signOf(shape) };
	return { ...asked(at), ...signOf(shape) };
}

/**
 * Whether a number is a change too small for its places: not nothing, yet less than they hold.
 */
const slight = (size: number, places: number, shape: NumberShape) =>
	shape.signed === true && size !== 0 && !holds(size, places);

/**
 * A change too small for its column's places, written as those places hold it: nothing, with
 * the way it went ("−0.00", "+$0.00"). Any other number that small is written by its first
 * figures, so nothing that is not zero reads as zero. A change is read down its column,
 * against the changes beside it: among +0.47, +0.40 and −0.55, one of −0.0036 written by its
 * first figures is the longest number there, and reads as the largest. What it says is that
 * the value barely moved, and which way; its sign keeps it from reading as no change at all.
 */
const slightDigits = (places: number): Intl.NumberFormatOptions => ({
	minimumFractionDigits: places,
	maximumFractionDigits: places,
	// The places are what is said: an amount's are kept though it comes to a whole one.
	trailingZeroDisplay: "auto",
	signDisplay: "always",
});

/**
 * Digits too many for Intl to write, as they are, with the sign any number has: a true minus
 * below nothing, and a plus on a change that rose (`signOf`'s rule, kept where Intl cannot apply
 * it).
 */
function ownDigits(text: string, shape: NumberShape): string {
	if (text.startsWith("-")) return `${MINUS}${text.slice(1)}`;
	return shape.signed === true && /[1-9]/u.test(text) ? `+${text}` : text;
}

/** Decimal text in the reader's locale, exactly: Intl formats the digits, never a float. */
/**
 * Whether decimal text is not zero yet under half of its last place, so it rounds to zero there:
 * read in decimal, as a float would round 0.4999999999999999999 up to 0.5.
 */
function underHalf(text: string, places: number): boolean | undefined {
	const plain = plainDecimalText(text);
	if (plain === undefined) return undefined;
	const [whole = "", part = ""] = plain.replace(/^-/u, "").split(".");
	if (/[1-9]/u.test(whole) || !/[1-9]/u.test(part)) return false;
	const half = `${"0".repeat(places)}5`;
	const width = Math.max(part.length, half.length);
	return part.padEnd(width, "0") < half.padEnd(width, "0");
}

/** `underHalf` for a percent: an exact fraction of one holds two more places than it shows. */
const tinyPercent = (cell: NumberValue, places: number, fraction: boolean) =>
	typeof cell === "number" ? undefined : underHalf(cell.v, placesOf(places) + (fraction ? 2 : 0));

function exactPlaces(text: string, places: number, shape: NumberShape) {
	if (places > PLACES_MOST && places <= 38 && Number.isInteger(places))
		return { maximumFractionDigits: places, ...signOf(shape) };
	return placed(Math.abs(weigh({ v: text })), places, shape, underHalf(text, placesOf(places)));
}

function exactText(text: string, formats: Formats, shape: NumberShape): string {
	const currency = currencyOf(shape.unit);
	if (shape.places !== undefined) {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- decimal text, which Intl formats exactly
		const exact = text as `${number}`;
		const style = { ...exactPlaces(text, shape.places, shape), ...moneyOf(currency) };
		const written = writeStyled(formats, style, exact);
		// An amount past what Intl holds is written as infinite: its own digits are the truth.
		return written.includes("∞") ? ownDigits(text, shape) : written;
	}
	const cents = text.split(".")[1] ?? "";
	// Whole amounts read without ".00" (1,168,000); anything with cents keeps its currency's places.
	const most = formats.places(currency);
	// A plain number keeps only the places it needs: 277.50 reads 277.5 beside 157 and 103.
	const places = /^0*$/u.test(cents)
		? 0
		: currency === undefined
			? Math.min(cents.replace(/0+$/u, "").length, most)
			: most;
	// The float only chooses how many digits are kept; the digits written are the text's own.
	const size = Math.abs(weigh({ v: text }));
	const fraction =
		size === 0 || holds(size, places)
			? { minimumFractionDigits: places, maximumFractionDigits: places }
			: fine(size);
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- decimal text, which Intl formats exactly
	const digits = text as `${number}`;
	const style = slight(size, most, shape)
		? { ...moneyOf(currency), ...slightDigits(most) }
		: { ...fraction, ...moneyOf(currency), ...signOf(shape) };
	const written = writeStyled(formats, style, digits);
	// An amount past what Intl holds is written as infinite: its own digits are the truth.
	return written.includes("∞") ? ownDigits(text, shape) : written;
}

/** A number in full, by its column's shape: a float to its places while they hold it, else its first figures. */
export function textOf(value: NumberValue, shape: NumberShape, formats: Formats): string {
	const plain = digitsOf(value);
	if (plain === undefined) return NO_NUMBER;
	if (shape.format === "percent") return percentText(formats, value, plain, shape);
	const count = typeof value === "number" ? value : Number(value.v);
	if (shape.format === "duration") return durationText(formats, count, { shape, tick: false });
	if (typeof value !== "number") return exactText(value.v, formats, shape);
	const currency = currencyOf(shape.unit);
	if (shape.places !== undefined)
		return writeStyled(
			formats,
			{ ...placed(Math.abs(value), shape.places, shape), ...moneyOf(currency) },
			value,
		);
	const places = formats.places(currency);
	if (slight(Math.abs(value), places, shape))
		return writeStyled(formats, { ...moneyOf(currency), ...slightDigits(places) }, value);
	const digits = digitsFor(value, places);
	return writeStyled(formats, { ...digits, ...moneyOf(currency), ...signOf(shape) }, value);
}

/** A value of a percent or a plain or money tick, short: three figures, compact. */
export function tickOf(value: number, shape: NumberShape, formats: Formats): string {
	const plain = plainDecimal(value);
	if (plain === undefined) return NO_NUMBER;
	// A tick of a change says which way it is from nothing, as the change itself does.
	const sign = signOf(shape);
	if (shape.format === "percent") {
		const fraction = shape.fraction === true;
		const style = { style: "percent" as const, ...tickDigits(value, fraction ? 1 : 100, false) };
		return writeStyled(formats, { ...style, ...sign }, shifted(plain, fraction));
	}
	if (shape.format === "duration") return durationText(formats, value, { shape, tick: true });
	const currency = currencyOf(shape.unit);
	const digits = tickDigits(value, 1, currency !== undefined);
	return writeStyled(formats, { ...digits, ...moneyOf(currency), ...sign }, value);
}
