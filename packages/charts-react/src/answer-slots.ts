import { isMark, type ResultCell, type ResultColumn } from "@derive-to/dashboards-core";
import { type SeriesSlots, splitKey } from "@derive-to/dashboards-react";

// A value of a field wears one colour on every tile: its palette place is the dashboard's book's
// (`SeriesSlots`), asked as a split of that field is asked, so a category of a parts chart and
// the same value as a part of a stack, or a series of a built-in tile split by that field, take
// one place. Other has none: it is the grey.

/** A value's palette place in the book, by its field and its raw cell; none for Other. */
export function slotOf(
	slots: SeriesSlots,
	at: { column: ResultColumn; cell: ResultCell },
): { slot?: number } {
	if (isMark(at.cell)) return {};
	const cells = [at.cell];
	return { slot: slots.of({ by: [at.column], key: splitKey(cells), cells }) };
}
