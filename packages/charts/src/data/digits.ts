import { cellDigits, decimalPlaces, formatExact, parseExact } from "@derive-to/dashboards-core";
import { addUp } from "./sum";
import type { Measure } from "./types";

// A value given as decimal text keeps its digits from the read to the words: a chart draws the
// number, and writes the digits. A sum of such values is added exactly, digit for digit, so a
// total says what its parts say; a sum with any part that has no digits is a number, written
// as its measure writes one. A share is worked out from the digits a reader reads (`Reading`):
// a host's decimal text, else the shortest digits that read back as the number, which is what
// a reader is shown; added and divided exactly, by core's exact decimals.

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

/** The exact sum of some values' digits; none when any has none, or there are none. */
export function digitsSum(list: readonly (string | undefined)[]): string | undefined {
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
 * Whether a value is a count: a whole number a float holds exactly, read by its own digits. Counts
 * are added and divided as floats, which is exact for them, so their digits need no reading.
 */
export function isCount(one: Reading): boolean {
	if (!Number.isSafeInteger(one.value)) return false;
	const given = one.seen ?? one.digits;
	return given === undefined || given === String(one.value);
}

/**
 * Some values added up, as a reader adds them: their number; the host's digits added exactly
 * when it gave each one's, to write it by; and the digits each is read by added exactly, to work
 * out its share by (none for counts whose sum a float holds, which their number reads exactly).
 * One value alone is itself.
 */
export function readingOf(list: readonly Reading[]): Reading {
	const [only] = list;
	if (list.length === 1 && only !== undefined) return only;
	const value = addUp(list, (one) => one.value);
	const digits = digitsSum(list.map((one) => one.digits));
	if (Number.isSafeInteger(value) && list.every((one) => isCount(one))) return { value, digits };
	return { value, digits, seen: digitsSum(list.map((one) => readDigits(one))) };
}
