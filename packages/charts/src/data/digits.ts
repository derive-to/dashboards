import { cellDigits, decimalPlaces, formatExact, parseExact } from "@derive-to/dashboards-core";
import { addUp } from "./sum";
import type { Measure } from "./types";

// A value given as decimal text keeps its digits from the read to the words: a chart draws the
// number, and writes the digits. A sum with any value given so is added exactly, digit for
// digit, each value given as a number by the shortest digits that read back as it, so a total
// says what its parts say, a host's number beside a driver's text too; a sum of numbers alone is
// a number, written as its measure writes one. A share is worked out from the digits a reader
// reads (`Reading`): a host's decimal text, else the shortest digits that read back as the
// number, which is what a reader is shown; added and divided exactly, by core's exact decimals.

/** Decimal text added up exactly: whole units of its finest place, and how many places that is. */
type ExactSum = { units: bigint; scale: number };

/** Some decimal texts added up exactly; none when one is not a plain decimal. */
function exactSum(list: readonly string[]): ExactSum | undefined {
	// Not a spread: a long list would not fit on the stack.
	const scale = list.reduce((most, one) => Math.max(most, decimalPlaces(one)), 0);
	let units = 0n;
	for (const one of list) {
		const part = parseExact(one, scale);
		if (part === undefined) return undefined;
		units += part;
	}
	return { units, scale };
}

/** Some digits added up exactly; none when any is missing, or there are none. */
function digitsAdded(list: readonly (string | undefined)[]): string | undefined {
	const digits = list.filter((one) => one !== undefined);
	if (digits.length === 0 || digits.length < list.length) return undefined;
	const sum = exactSum(digits);
	return sum === undefined ? undefined : formatExact(sum.units, sum.scale);
}

/** A value as written: with every digit when it has them and its measure writes them, else as its measure writes the number. */
export const exactText = (
	value: number,
	digits: string | undefined,
	measure: Pick<Measure, "text" | "exact">,
): string => (digits === undefined ? undefined : measure.exact?.(digits)) ?? measure.text(value);

/**
 * A value as a reader reads it: its number, and its digits when the host gave it as decimal
 * text. A sum of values carries its digits added exactly too (`seen`), whether or not the host
 * gave each one's: a reader adds what they read.
 */
export type Reading = { value: number; digits?: string | undefined; seen?: string | undefined };

/**
 * The digits a reader reads a value by: a sum's, added exactly; else the host's decimal text;
 * else the shortest digits that read back as its number, as it is shown. None for a number that
 * is not finite.
 */
export const readDigits = (one: Reading): string | undefined =>
	one.seen ?? one.digits ?? cellDigits(one.value);

/**
 * Two values in order as a reader reads them, by their digits (`readDigits`) compared exactly:
 * what tells apart values a float cannot (12345678901234567.89 and .91 are one number). It
 * agrees with the numbers' order wherever they differ, as each number is its digits rounded. 0
 * when they read alike, or either is not a plain decimal.
 */
export function readOrder(a: Reading, b: Reading): number {
	// Two numbers given as numbers read as their own digits: their order is the numbers'.
	const given = (one: Reading) => one.seen ?? one.digits;
	if (given(a) === undefined && given(b) === undefined) return Math.sign(a.value - b.value);
	const [x, y] = [readDigits(a), readDigits(b)];
	if (x === undefined || y === undefined) return 0;
	const places = Math.max(decimalPlaces(x), decimalPlaces(y));
	const [p, q] = [parseExact(x, places), parseExact(y, places)];
	if (p === undefined || q === undefined) return 0;
	return p < q ? -1 : p > q ? 1 : 0;
}

/**
 * Whether a value is a count: a whole number a float holds exactly, read by its own digits. Counts
 * are added and divided as floats, which is exact for them, so their digits need no reading.
 */
export function isCount(one: Reading): boolean {
	if (!Number.isSafeInteger(one.value)) return false;
	const given = one.seen ?? one.digits;
	return given === undefined || given === String(one.value);
}

/**
 * The digits a total is written by, when any of its values came as decimal text: every value's
 * digits added exactly, a host's own, else the shortest that read back as its number (a number
 * beside a driver's text adds up as both are written). None when none came as text: a sum of
 * numbers is written as its measure writes one.
 */
export function digitsSum(list: readonly Reading[]): string | undefined {
	return list.some((one) => one.digits !== undefined)
		? digitsAdded(list.map((one) => readDigits(one)))
		: undefined;
}

/**
 * The value halfway between two, as a reader reads them (a median of an even count): their
 * digits added exactly and halved, when either came as decimal text. None when neither did, or
 * one is not a plain decimal: their number is then written as its measure writes one.
 */
export function halfwayDigits(a: Reading, b: Reading): string | undefined {
	if (a.digits === undefined && b.digits === undefined) return undefined;
	const both = [readDigits(a), readDigits(b)].filter((one) => one !== undefined);
	const sum = both.length === 2 ? exactSum(both) : undefined;
	if (sum === undefined) return undefined;
	// Half of a whole number of units: half as many when it is even, else five of the next place.
	return sum.units % 2n === 0n
		? formatExact(sum.units / 2n, sum.scale)
		: formatExact(sum.units * 5n, sum.scale + 1);
}

/**
 * Some values added up, as a reader adds them: their number; their digits added exactly when any
 * came as decimal text, to write it by (`digitsSum`); and the digits each is read by added
 * exactly, to work out its share by (none for counts whose sum a float holds, which their number
 * reads exactly). One value alone is itself.
 */
export function readingOf(list: readonly Reading[]): Reading {
	const [only] = list;
	if (list.length === 1 && only !== undefined) return only;
	const value = addUp(list, (one) => one.value);
	const digits = digitsSum(list);
	if (Number.isSafeInteger(value) && list.every((one) => isCount(one))) return { value, digits };
	return { value, digits, seen: digitsAdded(list.map((one) => readDigits(one))) };
}
