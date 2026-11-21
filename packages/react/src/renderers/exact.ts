import {
	decimalPlaces,
	formatExact,
	parseExact,
	type ResultCell,
} from "@derive-to/dashboards-core";

// Which cells keep every digit, and how two of them compare and differ without a float between
// them. An amount past 2^53 that moved by one moved by one, and sorts one place from its
// neighbour. How exact values are read and written is core's (`exact/text.ts`, which brings no
// decimal library): this only lines two of them up at one scale.

/** Whether a text is a plain decimal, the one form core reads (no exponent, no bare point). */
const isDecimal = (text: string) => parseExact(text, decimalPlaces(text)) !== undefined;

/**
 * A cell's exact digits ("12.50"), when it has them: exact cells written as plain decimals, and
 * whole numbers a float holds exactly; undefined for any other float, whose digits are not exact.
 */
export const exactDigits = (cell: ResultCell | undefined): string | undefined => {
	if (typeof cell === "number") return Number.isSafeInteger(cell) ? String(cell) : undefined;
	if (cell !== null && typeof cell === "object" && "v" in cell && typeof cell.v === "string")
		return isDecimal(cell.v) ? cell.v : undefined;
	return undefined;
};

/** a − b of two plain decimals in minor units at the longer scale of the two, by core. */
function minus(a: string, b: string) {
	const scale = Math.max(decimalPlaces(a), decimalPlaces(b));
	const units = (text: string) => parseExact(text, scale) ?? 0n;
	return { d: units(a) - units(b), scale };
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
