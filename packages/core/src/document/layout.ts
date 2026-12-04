import type { CommandBody, Doc, LayoutItem, Tab } from "./types";

/** The grid is 12 columns wide; rows are as many as the widgets need. */
export const GRID_COLUMNS = 12;

/**
 * The most characters a title holds: a dashboard's, a widget's, a tab's. Every command that
 * sets a title refuses a longer one, and a field a title is typed in takes no more. A document
 * read from storage or made in code is not held to it: what was once kept is not refused.
 */
export const TITLE_MOST = 500;

/** The longest description a widget holds: a line or two under its title. */
export const DESCRIPTION_MOST = 280;
const MAX_HEIGHT = 48;
/** A widget on no tab is placed at a size by its kind: a number is small, anything else half the width. */
const ORPHAN = { w: 6, h: 4 };
const NUMBER_TILE = { w: 3, h: 2 };

const clamp = (n: number, low: number, high: number) =>
	Math.min(Math.max(Math.trunc(n), low), high);

export function overlaps(a: LayoutItem, b: LayoutItem): boolean {
	return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** An item inside the grid: whole units, at least one wide and tall, never past the right edge. */
function fitted(item: LayoutItem): LayoutItem {
	const w = clamp(item.w, 1, GRID_COLUMNS);
	return {
		...item,
		w,
		h: clamp(item.h, 1, MAX_HEIGHT),
		x: clamp(item.x, 0, GRID_COLUMNS - w),
		y: clamp(item.y, 0, Number.MAX_SAFE_INTEGER),
	};
}

/** Places items top to bottom, left to right; one that overlaps a placed item moves down past it. */
function packed(items: readonly LayoutItem[]): LayoutItem[] {
	return packInto([], items);
}

/**
 * Places `items` around `fixed` ones, which keep their places: each item, top to bottom, is
 * fitted inside the grid and moves down past anything it would overlap. A moved widget keeps
 * the place it was dropped on and the rest make room; an added one goes below what is there.
 */
export function packInto(fixed: readonly LayoutItem[], items: readonly LayoutItem[]): LayoutItem[] {
	const placed: LayoutItem[] = fixed.map((item) => fitted(item));
	for (const item of items.toSorted((a, b) => a.y - b.y || a.x - b.x)) {
		const at = fitted(item);
		let hit = placed.find((p) => overlaps(p, at));
		while (hit !== undefined) {
			at.y = hit.y + hit.h;
			hit = placed.find((p) => overlaps(p, at));
		}
		placed.push(at);
	}
	return placed;
}

/**
 * The layout with its empty rows taken out: every item moves up by the number of rows above it
 * that no item covers, so a layout has no empty rows between widgets. Items never move into a
 * row another item shares, so each tile stays on its row beside the ones it was beside, and a
 * space a removal left in the middle of a row stays a gap. The order of the list is kept.
 */
export function compact(layout: readonly LayoutItem[]): LayoutItem[] {
	const covered = new Set(
		layout.flatMap((item) => Array.from({ length: item.h }, (_, i) => item.y + i)),
	);
	const emptyAbove = (y: number) => {
		let n = 0;
		for (let row = 0; row < y; row += 1) if (!covered.has(row)) n += 1;
		return n;
	};
	return layout.map((item) => ({ ...item, y: item.y - emptyAbove(item.y) }));
}

const shared = (a: LayoutItem, b: LayoutItem) =>
	Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
	Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * A move (same size) dropped onto other items, as a swap: it takes the place of the item it
 * covers most, and that item takes the place it came from. None when it is not a move, covers
 * nothing, or the two would not both fit without touching anything else.
 */
function swapped(layout: readonly LayoutItem[], at: LayoutItem): LayoutItem[] | undefined {
	const from = layout.find((i) => i.widget === at.widget);
	if (from === undefined || from.w !== at.w || from.h !== at.h) return undefined;
	const others = layout.filter((i) => i.widget !== at.widget);
	const target = others
		.filter((i) => overlaps(i, at))
		.toSorted((a, b) => shared(b, at) - shared(a, at))[0];
	if (target === undefined) return undefined;
	const mine = fitted({ ...at, x: target.x, y: target.y });
	const theirs = fitted({ ...target, x: from.x, y: from.y });
	const rest = others.filter((i) => i.widget !== target.widget);
	if (overlaps(mine, theirs) || rest.some((i) => overlaps(i, mine) || overlaps(i, theirs)))
		return undefined;
	return layout.map((i) =>
		i.widget === at.widget ? mine : i.widget === target.widget ? theirs : i,
	);
}

/**
 * A tab's layout with one item put at a place and size, the way a grid editor drags: it is
 * fitted inside the grid. A move dropped onto other tiles swaps places with the one it covers
 * most, when both fit, and nothing else moves. Otherwise it takes the place it was dropped on:
 * an item it lands on that starts above it moves up to sit just above it, and anything else it
 * lands on moves down. Then the rows left empty close up. Nothing it does not land on moves
 * sideways or changes rows with its neighbours.
 * The reducer's `widget.move` and an editor's live preview of a drag both use it, so they agree.
 */
export function placeItem(layout: readonly LayoutItem[], item: LayoutItem): LayoutItem[] {
	const at = fitted(item);
	const swap = swapped(layout, at);
	if (swap !== undefined) return compact(swap);
	const rest = layout
		.filter((i) => i.widget !== item.widget)
		.map((i) => (overlaps(i, at) && i.y < at.y ? { ...i, y: Math.max(0, at.y - i.h) } : i));
	return compact(packInto([at], rest));
}

/** How far left an item slides on its rows without passing over another item. */
function slideLeft(layout: readonly LayoutItem[], item: LayoutItem): number {
	const others = layout.filter((i) => i.widget !== item.widget);
	let x = item.x;
	while (x > 0 && !others.some((o) => overlaps(o, { ...item, x: x - 1 }))) x -= 1;
	return x;
}

/** Empty space to the left of an item that it could slide into: where a widget was removed from the middle of a row. */
export type Gap = { x: number; y: number; w: number; h: number; widget: string };

/** The side gaps in a layout, each beside the item that would slide into it. */
export function layoutGaps(layout: readonly LayoutItem[]): Gap[] {
	return layout.flatMap((item) => {
		const x = slideLeft(layout, item);
		return x < item.x ? [{ x, y: item.y, w: item.x - x, h: item.h, widget: item.widget }] : [];
	});
}

/**
 * The moves that close a layout's side gaps: in reading order, each item slides left as far as
 * it goes without passing another, by the same `placeItem` rule `widget.move` applies, so
 * these moves replayed by the reducer give exactly `layout` after them. Sizes never change.
 */
export function closeGaps(layout: readonly LayoutItem[]): {
	layout: LayoutItem[];
	moves: LayoutItem[];
} {
	const order = layout.toSorted((a, b) => a.y - b.y || a.x - b.x).map((i) => i.widget);
	let current = [...layout];
	const moves: LayoutItem[] = [];
	for (const widget of order) {
		const item = current.find((i) => i.widget === widget);
		const x = item === undefined ? undefined : slideLeft(current, item);
		if (item === undefined || x === undefined || x === item.x) continue;
		const moved = { ...item, x };
		current = placeItem(current, moved);
		moves.push(moved);
	}
	return { layout: current, moves };
}

/** The `widget.move` commands that close a tab's side gaps, as one edit; none when it has none. */
export function closeGapsCommands(tab: Tab): Extract<CommandBody, { type: "widget.move" }>[] {
	return closeGaps(tab.layout).moves.map(({ widget: id, ...at }) => ({
		type: "widget.move",
		id,
		tab: tab.id,
		at,
	}));
}

/**
 * Where a new item of a size goes: the first free spot it fits, from the top of the tab, left
 * to right, so a narrow tile fills the empty end of an early row before starting a new one.
 */
export function freeSpot(
	layout: readonly LayoutItem[],
	size: { w: number; h: number },
): Omit<LayoutItem, "widget"> {
	const w = clamp(size.w, 1, GRID_COLUMNS);
	for (let y = 0; ; y += 1)
		for (let x = 0; x + w <= GRID_COLUMNS; x += 1) {
			const at = { widget: "", x, y, w, h: size.h };
			if (!layout.some((item) => overlaps(item, at))) return { x, y, w, h: size.h };
		}
}

/**
 * A saved layout as it can be drawn. Each widget appears once: an item for a missing widget,
 * or a second item for one already placed, is dropped. Sizes are whole grid units inside the
 * grid. Overlapping items move down. A widget on no tab is added under the last tab's widgets,
 * so a repair never hides one. Nothing else changes, and a valid layout is returned as it was.
 */
export function repairLayout(doc: Doc): Doc {
	const seen = new Set<string>();
	const tabs = doc.tabs.map((tab): Tab => {
		const kept = tab.layout.filter((item) => {
			if (doc.widgets[item.widget] === undefined || seen.has(item.widget)) return false;
			seen.add(item.widget);
			return true;
		});
		return { ...tab, layout: packed(kept.map((item) => fitted(item))) };
	});
	const orphans = Object.keys(doc.widgets).filter((id) => !seen.has(id));
	const last = tabs.at(-1);
	if (orphans.length === 0 || last === undefined) return { ...doc, tabs };
	const bottom = Math.max(0, ...last.layout.map((i) => i.y + i.h));
	const placed: LayoutItem[] = [];
	for (const widget of orphans) {
		const size = doc.widgets[widget]?.kind === "number" ? NUMBER_TILE : ORPHAN;
		placed.push({ widget, ...freeSpot(placed, size) });
	}
	const added = placed.map((item) => ({ ...item, y: bottom + item.y }));
	return { ...doc, tabs: [...tabs.slice(0, -1), { ...last, layout: [...last.layout, ...added] }] };
}
