import { GRID_COLUMNS, type LayoutItem, placeItem, type Tab } from "@derive-to/dashboards-core";
import type { DraftEditor } from "./draft";

export type Mode = "move" | "resize";
export type Drag = {
	mode: Mode;
	x0: number;
	y0: number;
	start: LayoutItem;
	step: { x: number; y: number };
	/** The tile being dragged, which follows the pointer while the drop outline snaps. */
	cell: HTMLElement | null;
	/** Where the pointer last was, for a drop the browser ends without a pointer up. */
	last: { clientX: number; clientY: number };
};

export const KEYS: Record<string, { dx: number; dy: number }> = {
	ArrowLeft: { dx: -1, dy: 0 },
	ArrowRight: { dx: 1, dy: 0 },
	ArrowUp: { dx: 0, dy: -1 },
	ArrowDown: { dx: 0, dy: 1 },
};

/** A computed length such as "16px" as a number, or the fallback when it is not one. */
function pixels(length: string, fallback: number): number {
	const n = Number(length.replace(/px$/u, ""));
	return length !== "" && Number.isFinite(n) ? n : fallback;
}

/** One grid cell's size plus the gap after it, read from the grid as drawn. */
export function stepOf(grid: HTMLElement | null): { x: number; y: number } {
	if (grid === null) return { x: 1, y: 1 };
	const style = getComputedStyle(grid);
	const columnGap = pixels(style.columnGap, 0);
	const rowGap = pixels(style.rowGap, 0);
	const column = (grid.clientWidth - columnGap * 11) / 12;
	const row = pixels(style.gridAutoRows, 72);
	return { x: column + columnGap, y: row + rowGap };
}

/** The smallest a person can resize a tile to: room for its title, its buttons and a number. */
const SMALLEST = { w: 2, h: 2 };

/**
 * The item moved or resized by whole cells: a move keeps the size; a resize keeps the top left,
 * stops at the grid's edge, and never makes a tile smaller than it can be read (one already
 * smaller stays as it is).
 */
function shifted(item: LayoutItem, mode: Mode, dx: number, dy: number): LayoutItem {
	return mode === "move"
		? { ...item, x: Math.max(0, item.x + dx), y: Math.max(0, item.y + dy) }
		: {
				...item,
				w: Math.min(Math.max(Math.min(SMALLEST.w, item.w), item.w + dx), GRID_COLUMNS - item.x),
				h: Math.max(Math.min(SMALLEST.h, item.h), item.h + dy),
			};
}

/** Where a drag puts the item: whole cells from where the pointer went down. */
export function dragged(d: Drag, event: { clientX: number; clientY: number }): LayoutItem {
	const dx = Math.round((event.clientX - d.x0) / d.step.x);
	const dy = Math.round((event.clientY - d.y0) / d.step.y);
	return shifted(d.start, d.mode, dx, dy);
}

/**
 * One arrow key's move: the nearest place in that direction where the layout really changes,
 * so moving down past a tile takes one press, not as many as it is tall.
 */
export function nextStep(tab: Tab, item: LayoutItem, mode: Mode, key: { dx: number; dy: number }) {
	const before = JSON.stringify(placeItem(tab.layout, item));
	for (let n = 1; n <= 48; n += 1) {
		const next = shifted(item, mode, key.dx * n, key.dy * n);
		if (JSON.stringify(placeItem(tab.layout, next)) !== before) return next;
	}
	return item;
}

export const same = (a: LayoutItem | undefined, b: LayoutItem | undefined) =>
	a === b ||
	(a !== undefined &&
		b !== undefined &&
		a.widget === b.widget &&
		a.x === b.x &&
		a.y === b.y &&
		a.w === b.w &&
		a.h === b.h);

/** Lets the dragged tile follow the pointer, or puts it back. */
export function follow(d: Drag, event?: { clientX: number; clientY: number }) {
	if (d.cell === null || d.mode !== "move") return;
	d.cell.style.transform =
		event === undefined ? "" : `translate(${event.clientX - d.x0}px, ${event.clientY - d.y0}px)`;
}

/**
 * Sends a tile's new place as one `widget.move`, fitted the way the server will fit it, and
 * holds the preview there until the draft has it. A place that did not change sends nothing.
 */
export async function commit(
	edit: DraftEditor,
	tab: Tab,
	wanted: LayoutItem,
	show: (item?: LayoutItem) => void,
) {
	const placed = placeItem(tab.layout, wanted).find((i) => i.widget === wanted.widget) ?? wanted;
	const before = tab.layout.find((i) => i.widget === wanted.widget);
	if (same(before, placed)) {
		show();
		return;
	}
	show(placed);
	const { widget: id, ...at } = placed;
	await edit.apply([{ type: "widget.move", id, tab: tab.id, at }]);
	show();
}
