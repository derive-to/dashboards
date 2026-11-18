import type { ResultCell } from "@derive-to/dashboards-core";

// Which cells keep every digit, and how two of them compare without a float between them. An
// amount past 2^53 that moved by one moved by one, and sorts one place from its neighbour.

const PLAIN_DECIMAL = /^-?\d+(\.\d+)?$/u;

/**
 * A cell's exact digits ("12.50"), when it has them: exact cells written as plain decimals, and
 * whole numbers a float holds exactly; undefined for any other float, whose digits are not exact.
 */
export const exactDigits = (cell: ResultCell | undefined): string | undefined => {
	if (typeof cell === "number") return Number.isSafeInteger(cell) ? String(cell) : undefined;
	if (cell !== null && typeof cell === "object" && "v" in cell && typeof cell.v === "string")
		return PLAIN_DECIMAL.test(cell.v) ? cell.v : undefined;
	return undefined;
};

/** A decimal as an integer of `scale` fraction digits: "12.5" at scale 2 is 1250n. */
export const unitsOf = (digits: string, scale: number) => {
	const negative = digits.startsWith("-");
	const [whole = "0", fraction = ""] = digits.replace("-", "").split(".");
	return BigInt(`${negative ? "-" : ""}${whole}${fraction.padEnd(scale, "0")}`);
};

/** How many places after the point a decimal text has. */
const placesOf = (digits: string) => digits.split(".")[1]?.length ?? 0;

/** Which of two exact decimals is the larger: below zero when the first is smaller, zero when they are equal. */
export function compareExact(a: string, b: string): number {
	const scale = Math.max(placesOf(a), placesOf(b));
	const d = unitsOf(a, scale) - unitsOf(b, scale);
	return d === 0n ? 0 : d > 0n ? 1 : -1;
}
