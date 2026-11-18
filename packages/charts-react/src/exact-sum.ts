import { formatExact, parseExact, type ResultCell, sumLinear } from "@derive-to/dashboards-core";

// A summed split's bar is written as the exact sum of its parts' cells, so an amount too long
// for a float keeps every digit, as each cell does. How exact values are read and written is
// core's (`exact/`), the adding included (`sumLinear`); which cells have exact digits is the
// number tile's rule; this only lines the parts up at one scale.

const PLAIN_DECIMAL = /^-?\d+(\.\d+)?$/u;

/**
 * A cell's exact digits ("12.50"), when it has them: exact cells written as plain decimals, and
 * whole numbers a float holds exactly; undefined for any other float, whose digits are not
 * exact. The rule is the number tile's (`digitsOf` in `packages/react/src/renderers/index.tsx`),
 * copied here until that package exports it.
 */
function digitsOf(cell: ResultCell | undefined): string | undefined {
	if (typeof cell === "number") return Number.isSafeInteger(cell) ? String(cell) : undefined;
	if (cell !== null && typeof cell === "object" && "v" in cell && typeof cell.v === "string")
		return PLAIN_DECIMAL.test(cell.v) ? cell.v : undefined;
	return undefined;
}

/** How many places after the point a decimal text has. */
const placesOf = (text: string) => text.split(".")[1]?.length ?? 0;

/**
 * The exact sum of some cells, as a decimal cell; undefined when there are none, or one has no
 * exact digits (a float that is not whole).
 */
export function exactSum(cells: readonly ResultCell[]): ResultCell | undefined {
	const texts = cells.map((cell) => digitsOf(cell));
	const scale = Math.max(0, ...texts.map((text) => (text === undefined ? 0 : placesOf(text))));
	const parts = texts.flatMap((text) => {
		const part = text === undefined ? undefined : parseExact(text, scale);
		return part === undefined ? [] : [[part]];
	});
	if (parts.length !== cells.length) return undefined;
	const { sum } = sumLinear([1n], parts);
	return sum === null ? undefined : { t: "decimal", v: formatExact(sum, scale) };
}
