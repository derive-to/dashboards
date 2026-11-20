import type { HoverItem, HoverStop } from "./types";

// What a pointer finds is written only when something reads it. A chart over time of 50 series
// and 10,000 buckets has half a million values at its stops, and a picture needs none of them
// to be drawn: a tooltip reads one stop, a table one page. So a stop's items are made the
// first time they are read, once, and kept. The stop is still plain data: `items` is an own,
// enumerable property, so JSON, a deep comparison and a spread all read it as any other.

/** A stop's fields other than its items. */
type Fields = Omit<HoverStop, "items">;

/**
 * A stop whose items are made the first time they are read. Every kind whose stops each write
 * values builds its stops through this, so building a scene costs nothing per value.
 */
export function lazyStop(stop: Fields, items: () => readonly HoverItem[]): HoverStop {
	let made: readonly HoverItem[] | undefined;
	return {
		...stop,
		get items() {
			made ??= items();
			return made;
		},
	};
}
