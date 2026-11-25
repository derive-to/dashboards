import type { ResultCell, ResultColumn } from "@derive-to/dashboards-core";

// A series' place in the palette follows the series, never its position in a chart. Position
// repaints every survivor when a filter removes one series, and gives one value two colours on
// two tiles. A slot is a whole number from 0: a renderer reads its colour (and a line its dash)
// from it, round its palette.

/** A series that is one value of the fields a chart splits by. */
export type SplitSeries = {
	/** The columns the chart splits by, after its x axis. */
	by: readonly ResultColumn[];
	/** The series' key: its raw values, as `toSeries` keys them. */
	key: string;
	/** Its raw cells, one per column of `by`. */
	cells: readonly ResultCell[];
};

/** A book of palette places: the same value of the same field, the same place, every time it is asked. */
export type SeriesSlots = { of: (series: SplitSeries) => number };

/** The place the model gives a value: its index among the values its field declares, in the model's order. */
function declaredSlot(series: SplitSeries): number | undefined {
	const [column, ...more] = series.by;
	const [cell] = series.cells;
	if (column?.values === undefined || more.length > 0 || typeof cell !== "string") return undefined;
	const index = column.values.indexOf(cell);
	return index === -1 ? undefined : index;
}

/**
 * The places of one field's values: each value's place, how many values hold each place, and,
 * for each place a search starts from, a place at or after it below which every place is held.
 */
type Field = {
	taken: Map<string, number>;
	holders: Map<number, number>;
	searched: Map<number, number>;
};

const fieldOf = (): Field => ({ taken: new Map(), holders: new Map(), searched: new Map() });

/**
 * The lowest place no value of the field has, at or after `from` (the places its declared
 * values hold). Each search goes on from where the last one from `from` stopped, so asking for
 * a place is not a walk over every place given before it.
 */
function freeSlot(field: Field, from: number): number {
	let slot = field.searched.get(from) ?? from;
	while (field.holders.has(slot)) slot += 1;
	field.searched.set(from, slot);
	return slot;
}

/**
 * Gives a value a place. A place its value moved from (to the model's place) that no value holds
 * now is free again: each search that went past it starts from it next time.
 */
function place(field: Field, key: string, slot: number): void {
	const was = field.taken.get(key);
	if (was === slot) return;
	field.taken.set(key, slot);
	field.holders.set(slot, (field.holders.get(slot) ?? 0) + 1);
	if (was === undefined) return;
	const left = (field.holders.get(was) ?? 1) - 1;
	if (left > 0) {
		field.holders.set(was, left);
		return;
	}
	field.holders.delete(was);
	for (const [from, reached] of field.searched)
		if (from <= was && was < reached) field.searched.set(from, was);
}

/**
 * A new book. A value whose field declares its values in the model takes its place among them,
 * so its colour is the same on every dashboard and every load. Any other value takes the next
 * free place of its field the first time it is drawn, and keeps it while the book lives: a
 * dashboard keeps one book, so a filter never repaints a series and every tile agrees.
 *
 * Known gap: a field that declares no values has no place that outlives the page, so after a
 * reload its values are placed again in the order they are first drawn. Declare the field's
 * `values` in the model, or a widget's `display.colors`, to fix a colour for good. A chart
 * split by two fields places each pair of values, and series that are measures go by position.
 */
export function seriesSlots(): SeriesSlots {
	const fields = new Map<string, Field>();
	return {
		of(series) {
			const name = series.by.map((c) => c.member ?? c.id).join("|");
			const field = fields.get(name) ?? fieldOf();
			fields.set(name, field);
			// The model's place first: a value placed before its field declared it moves to it.
			const declared = declaredSlot(series);
			const had = declared ?? field.taken.get(series.key);
			const after = series.by.length === 1 ? (series.by[0]?.values?.length ?? 0) : 0;
			const slot = had ?? freeSlot(field, after);
			place(field, series.key, slot);
			return slot;
		},
	};
}

/**
 * The palette colour of each series of one chart, as an index into a palette of `size`
 * colours; none for a series with no slot (Other). A series takes its slot's colour. Two slots
 * a palette apart would take the same one, so when the chart has a colour to spare the series
 * with the higher slot takes the first colour no series of the chart has: within one chart
 * colours stay apart for as long as the palette allows, as they did when colour went by
 * position. Only past the palette's size do two series share a colour.
 */
export function chartColors(
	series: readonly { slot?: number }[],
	size: number,
): (number | undefined)[] {
	// The lowest slots keep their own colour: a declared value before one placed later.
	const bySlot = series
		.flatMap((s, at) => (s.slot === undefined ? [] : [{ at, slot: s.slot }]))
		.toSorted((a, b) => a.slot - b.slot);
	const colors = new Map<number, number>();
	const used = new Set<number>();
	const take = (at: number, color: number) => {
		colors.set(at, color);
		used.add(color);
	};
	const waiting = bySlot.filter(({ at, slot }) => {
		if (used.has(slot % size)) return true;
		take(at, slot % size);
		return false;
	});
	for (const { at, slot } of waiting) {
		const free = Array.from({ length: size }, (_v, i) => i).find((i) => !used.has(i));
		take(at, free ?? slot % size);
	}
	return series.map((_s, at) => colors.get(at));
}
