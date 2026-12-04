import { closeGaps, compact, GRID_COLUMNS, layoutGaps, overlaps, packInto } from "./layout";
import type { LayoutItem } from "./types";

/** The smallest each kind of tile reads at: a chart needs room for its axes, a table for rows. */
const SMALLEST: Readonly<Record<string, { w: number; h: number }>> = {
	number: { w: 2, h: 2 },
	line: { w: 4, h: 3 },
	bar: { w: 4, h: 3 },
	area: { w: 4, h: 3 },
	multiples: { w: 4, h: 3 },
	heatmap: { w: 4, h: 3 },
	funnel: { w: 4, h: 3 },
	// A ring fits a quarter of the board, as a host's donut card does.
	parts: { w: 3, h: 2 },
	density: { w: 4, h: 3 },
	scatter: { w: 4, h: 3 },
	slope: { w: 4, h: 3 },
	interval: { w: 4, h: 3 },
	calendar: { w: 4, h: 3 },
	chord: { w: 4, h: 3 },
	loom: { w: 4, h: 3 },
	table: { w: 3, h: 3 },
	list: { w: 3, h: 3 },
};

/**
 * The smallest a tile of this kind can be. A kind the kit does not know is the host's own (it
 * draws itself, at the size the host gave it), so it is held to no least size of the kit's.
 */
export const smallestFor = (kind: string | undefined): { w: number; h: number } =>
	(kind === undefined ? undefined : SMALLEST[kind]) ?? { w: 1, h: 1 };

/**
 * The tiles of one row band: items that start on the same row, are the same height and nothing
 * else shares their rows. Their free columns at the right are shared out between them.
 */
function rowBands(layout: readonly LayoutItem[]): LayoutItem[][] {
	const byRow = new Map<string, LayoutItem[]>();
	for (const item of layout) {
		const key = `${String(item.y)}:${String(item.h)}`;
		byRow.set(key, [...(byRow.get(key) ?? []), item]);
	}
	return [...byRow.values()]
		.map((band) => band.toSorted((a, b) => a.x - b.x))
		.filter((band) => {
			const [first] = band;
			if (first === undefined) return false;
			const ids = new Set(band.map((i) => i.widget));
			const rows = { ...first, x: 0, w: GRID_COLUMNS };
			return !layout.some((other) => !ids.has(other.widget) && overlaps(other, rows));
		});
}

/** A band's free columns at the right, shared out between its tiles, the leftmost first. */
function widened(band: readonly LayoutItem[]): LayoutItem[] {
	const used = band.reduce((sum, item) => sum + item.w, 0);
	const spare = GRID_COLUMNS - used;
	if (spare <= 0) return [...band];
	const each = Math.floor(spare / band.length);
	const extra = spare % band.length;
	let x = 0;
	return band.map((item, i) => {
		const w = item.w + each + (i < extra ? 1 : 0);
		const at = { ...item, x, w };
		x += w;
		return at;
	});
}

/** A tile with free columns at its right that nothing else uses grows into them. */
function grownRight(layout: readonly LayoutItem[]): LayoutItem[] {
	let current = [...layout];
	for (const item of layout.toSorted((a, b) => a.y - b.y || b.x - a.x)) {
		const at = current.find((i) => i.widget === item.widget);
		if (at === undefined) continue;
		const others = current.filter((i) => i.widget !== item.widget);
		let w = at.w;
		while (at.x + w < GRID_COLUMNS && !others.some((o) => overlaps(o, { ...at, w: w + 1 }))) w += 1;
		if (w !== at.w) current = current.map((i) => (i.widget === at.widget ? { ...at, w } : i));
	}
	return current;
}

/** A tile beside a taller one that starts on its row grows down to match it, into free space. */
function grownDown(layout: readonly LayoutItem[]): LayoutItem[] {
	let current = [...layout];
	for (const item of layout) {
		const at = current.find((i) => i.widget === item.widget);
		if (at === undefined) continue;
		const bottom = Math.max(...current.filter((i) => i.y === at.y).map((i) => i.y + i.h));
		const others = current.filter((i) => i.widget !== item.widget);
		let h = at.h;
		while (at.y + h < bottom && !others.some((o) => overlaps(o, { ...at, h: h + 1 }))) h += 1;
		if (h !== at.h) current = current.map((i) => (i.widget === at.widget ? { ...at, h } : i));
	}
	return current;
}

/** Each tile, top to bottom, rises into free space above it, so no hole sits over a tile. */
function risen(layout: readonly LayoutItem[]): LayoutItem[] {
	let current = [...layout];
	for (const item of layout.toSorted((a, b) => a.y - b.y || a.x - b.x)) {
		const at = current.find((i) => i.widget === item.widget);
		if (at === undefined) continue;
		const others = current.filter((i) => i.widget !== item.widget);
		let y = at.y;
		while (y > 0 && !others.some((o) => overlaps(o, { ...at, y: y - 1 }))) y -= 1;
		if (y !== at.y) current = current.map((i) => (i.widget === at.widget ? { ...at, y } : i));
	}
	return current;
}

/** Holes closed until none is left: closing one can open room beside a tile it passed. */
function gapless(layout: readonly LayoutItem[]): LayoutItem[] {
	let current = risen(layout);
	for (let n = 0; n < GRID_COLUMNS * 4 && layoutGaps(current).length > 0; n += 1)
		current = risen(closeGaps(current).layout);
	return compact(current);
}

/**
 * The layout as a viewer sees it, whatever was saved: every tile at least the size its kind
 * reads at, nothing overlapping, no empty rows, no gap in the middle of a row, each row using
 * the grid's whole width (its spare columns shared between its tiles), and a tile beside a
 * taller one as tall as it. The saved layout is never changed; an editor draws it as saved.
 * The order of tiles is kept.
 */
export function viewLayout(
	layout: readonly LayoutItem[],
	kindOf: (widget: string) => string | undefined,
): LayoutItem[] {
	const sized = layout.map((item) => {
		const least = smallestFor(kindOf(item.widget));
		return { ...item, w: Math.max(item.w, least.w), h: Math.max(item.h, least.h) };
	});
	const closed = gapless(packInto([], sized));
	const bands = new Map(
		rowBands(closed).flatMap((band) => widened(band).map((item) => [item.widget, item] as const)),
	);
	const filled = gapless(
		grownDown(grownRight(closed.map((item) => bands.get(item.widget) ?? item))),
	);
	const order = new Map(layout.map((item, i) => [item.widget, i]));
	return filled.toSorted((a, b) => (order.get(a.widget) ?? 0) - (order.get(b.widget) ?? 0));
}
