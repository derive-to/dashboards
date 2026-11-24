import { decimalPlaces, formatExact, parseExact } from "@derive-to/dashboards-core";
import type { Measure } from "./types";

// A value given as decimal text keeps its digits from the read to the words: a chart draws the
// number, and writes the digits. A sum of such values is added exactly, digit for digit, so a
// total says what its parts say; a sum with any part that has no digits is a number, written
// as its measure writes one.

/** The exact sum of some values' digits; none when any has none, or there are none. */
export function digitsSum(list: readonly (string | undefined)[]): string | undefined {
	const digits = list.filter((one) => one !== undefined);
	if (digits.length === 0 || digits.length < list.length) return undefined;
	// Not a spread: a long list would not fit on the stack.
	const scale = digits.reduce((most, one) => Math.max(most, decimalPlaces(one)), 0);
	const units = digits.flatMap((one) => parseExact(one, scale) ?? []);
	if (units.length < digits.length) return undefined;
	const sum = units.reduce((all, one) => all + one, 0n);
	return formatExact(sum, scale);
}

/** A value as written: with every digit when it has them and its measure writes them, else as its measure writes the number. */
export const exactText = (
	value: number,
	digits: string | undefined,
	measure: Pick<Measure, "text" | "exact">,
): string => (digits === undefined ? undefined : measure.exact?.(digits)) ?? measure.text(value);
