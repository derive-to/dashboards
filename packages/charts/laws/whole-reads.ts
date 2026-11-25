import { pairKey } from "../src/index";

// What the laws of the charts of a whole (a parts chart, a stack, a treemap) read alike: which
// thing given is Other, the key Other of the chart's own folding goes by, keys in a fixed order,
// and names as a summary lists them. Each is stated here, not imported, so a wrong rule in the
// code cannot move it.

/** Whether a thing is Other as a host says it, as the chart reads it: by its flag, else by its name. */
export const otherGiven = (thing: { label: string; other?: boolean }) =>
	thing.other ?? thing.label.trim().toLowerCase() === "other";

/** The key Other of the chart's own folding goes by: written in two parts, as no label reads. */
export const OTHER_KEY = pairKey("other", "");

/** Two keys in a fixed order that does not hang on the reader's locale. */
export const keyOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Names as a summary lists them: the first four, then how many more; parted by semicolons when
 * one holds a comma.
 */
export function firstFour(names: readonly string[]): string {
	const named = names.slice(0, 4);
	const more = names.length > 4 ? [`and ${String(names.length - 4)} more`] : [];
	return [...named, ...more].join(named.some((name) => name.includes(",")) ? "; " : ", ");
}
