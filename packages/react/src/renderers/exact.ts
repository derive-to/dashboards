import {
	cellDigits,
	decimalPlaces,
	formatExact,
	parseExact,
	type ResultCell,
} from "@derive-to/dashboards-core";

// How two exact values compare and differ without a float between them. An amount past 2^53
// that moved by one moved by one, and sorts one place from its neighbour. Which cells have
// digits, and how exact values are read and written, is core's (`cellDigits`, `exact/text.ts`,
// which bring no decimal library): this only lines two of them up at one scale.

/**
 * A cell's digits when they are exact ("12.50"): an exact cell's, and a whole number a float
 * holds exactly. Undefined for any other float, whose digits are how it is written and not what
 * it is, and for text: a change between two such is a float's, written to the figures one keeps.
 */
export const exactDigits = (cell: ResultCell | undefined): string | undefined => {
	if (typeof cell === "number") return Number.isSafeInteger(cell) ? String(cell) : undefined;
	return typeof cell === "string" ? undefined : cellDigits(cell);
};

/** Plain decimal text as minor units at a scale it fits; anything else is a caller's fault, not zero. */
function unitsOf(text: string, scale: number): bigint {
	const units = parseExact(text, scale);
	if (units === undefined) throw new TypeError(`"${text}" is not plain decimal text (cellDigits).`);
	return units;
}

/** a − b of two plain decimals in minor units at the longer scale of the two, by core. */
function minus(a: string, b: string) {
	const scale = Math.max(decimalPlaces(a), decimalPlaces(b));
	return { d: unitsOf(a, scale) - unitsOf(b, scale), scale };
}

const signOf = (d: bigint) => (d === 0n ? 0 : d > 0n ? 1 : -1);

/** Which of two exact decimals is the larger: below zero when the first is smaller, zero when they are equal. */
export const compareExact = (a: string, b: string): number => signOf(minus(a, b).d);

/**
 * A change: which way it went, and its size as a cell to format. The size of two floats'
 * change is a float, with a float's noise in its last figures; `written` is then their change
 * by the digits each is written in, for writing it as it is.
 */
export type Difference = { sign: number; size: ResultCell; written?: ResultCell };

/** a − b of two plain decimals, exactly, as a cell of `type`. */
export function exactDifference(a: string, b: string, type: "int" | "decimal"): Difference {
	const { d, scale } = minus(a, b);
	return { sign: signOf(d), size: { t: type, v: formatExact(d < 0n ? -d : d, scale) } };
}
