import type { Hover, HoverItem, HoverStop, UnseenRow } from "./types";

// What a pointer finds is written only when something reads it. A chart over time of 50 series
// and 10,000 buckets has half a million values at its stops, and a picture needs none of them
// to be drawn: a tooltip reads one stop, a table one page. So a stop's items (and the stops of
// a chart with one per point of every panel, and the rows of the table for what has no mark)
// are made the first time they are read, once, and kept. Each is still plain data: an own, enumerable property, so JSON, a deep comparison and
// a spread all read it as any other.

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

/**
 * A row of the reader's table for a thing a chart drew no mark for, its values made the first
 * time they are read: a chart of thousands too small to draw writes the few a screen reader's
 * page shows, not every one of them to build its picture.
 */
export function lazyRow(row: Omit<UnseenRow, "items">, items: () => UnseenRow["items"]): UnseenRow {
	let made: UnseenRow["items"] | undefined;
	return {
		...row,
		get items() {
			made ??= items();
			return made;
		},
	};
}

/** What a pointer finds, its stops made the first time they are read. */
export function lazyHover(hover: Omit<Hover, "stops">, stops: () => readonly HoverStop[]): Hover {
	let made: readonly HoverStop[] | undefined;
	return {
		...hover,
		get stops() {
			made ??= stops();
			return made;
		},
	};
}
