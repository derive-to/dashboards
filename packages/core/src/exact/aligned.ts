import type { Exact } from "./decimal";
import { decimalPlaces, formatExact, parseExact, plainDecimal } from "./text";

// Decimal texts lined up at one scale, to be added, compared or taken from each other, with
// whole numbers alone, so a browser that adds a few parts needs no decimal library. The one
// place decimal texts are lined up: the charts, the readers and the tables all come here.
// `test/exact-text.laws.test.ts` holds it to the decimal library's own adding.

/** Some exact values as minor units at one scale. */
export type Aligned = { units: Exact[]; scale: number };

export function decimalNumber(text: string): number | undefined {
	const value = Number(text);
	if (Number.isInteger(value) && !Number.isSafeInteger(value)) return undefined;
	const digits = plainDecimal(value);
	if (digits === undefined) return undefined;
	const pair = alignedUnits([text, digits]);
	return pair !== undefined && pair.units[0] === pair.units[1] ? value : undefined;
}

/**
 * Plain decimal texts as minor units at one scale, the finest among them: "1.5" and "2.25" are
 * 150 and 225 at scale 2. Undefined when one is not plain decimal text.
 */
export function alignedUnits(texts: readonly string[]): Aligned | undefined {
	// Not a spread: a long list would not fit on the stack.
	const scale = texts.reduce((most, one) => Math.max(most, decimalPlaces(one)), 0);
	const units = texts.map((one) => parseExact(one, scale));
	return units.every((one) => one !== undefined) ? { units, scale } : undefined;
}

/**
 * Plain decimal texts added exactly, written at the finest scale among them: "1.5" and "2.25"
 * are "3.75". Undefined for none, or when one is not plain decimal text.
 */
export function addDecimalTexts(texts: readonly string[]): string | undefined {
	const aligned = texts.length === 0 ? undefined : alignedUnits(texts);
	if (aligned === undefined) return undefined;
	const sum = aligned.units.reduce((all, one) => all + one, 0n);
	return formatExact(sum, aligned.scale);
}
