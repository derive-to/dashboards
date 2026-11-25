import { addDecimalTexts, cellDigits, type ResultCell } from "@derive-to/dashboards-core";

// A summed split's bar is written as the exact sum of its parts' cells, so an amount too long
// for a float keeps every digit, as each cell does. How exact values are read, added and
// written is core's (`exact/`: `cellDigits`, `addDecimalTexts`), and none of it brings a
// decimal library to the page.

/**
 * The exact sum of some cells, as a decimal cell at the longest scale among them; undefined when
 * there are none, or one has no number (a mark, a text that is no number).
 */
export function exactSum(cells: readonly ResultCell[]): ResultCell | undefined {
	const texts = cells.map((cell) => cellDigits(cell)).filter((text) => text !== undefined);
	const sum = texts.length === cells.length ? addDecimalTexts(texts) : undefined;
	return sum === undefined ? undefined : { t: "decimal", v: sum };
}
