import { formatExact, parseExact, type ResultCell, sumLinear } from "@derive-to/dashboards-core";
import { exactDigits } from "@derive-to/dashboards-react";

// A summed split's bar is written as the exact sum of its parts' cells, so an amount too long
// for a float keeps every digit, as each cell does. How exact values are read and written is
// core's (`exact/`), the adding included (`sumLinear`), and none of it brings a decimal library
// to the page; which cells have exact digits is the number tile's rule (`exactDigits`); this
// only lines the parts up at one scale.

/** How many places after the point a decimal text has. */
const placesOf = (text: string) => text.split(".")[1]?.length ?? 0;

/**
 * The exact sum of some cells, as a decimal cell at the longest scale among them; undefined when
 * there are none, or one has no exact digits (a float that is not whole).
 */
export function exactSum(cells: readonly ResultCell[]): ResultCell | undefined {
	const texts = cells.map((cell) => exactDigits(cell));
	const scale = Math.max(0, ...texts.map((text) => (text === undefined ? 0 : placesOf(text))));
	const parts = texts.flatMap((text) => {
		const part = text === undefined ? undefined : parseExact(text, scale);
		return part === undefined ? [] : [[part]];
	});
	if (parts.length === 0 || parts.length !== cells.length) return undefined;
	const { sum } = sumLinear([1n], parts);
	return sum === null ? undefined : { t: "decimal", v: formatExact(sum, scale) };
}
