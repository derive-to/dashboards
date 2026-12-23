import {
	arrangeCommands,
	type CommandBody,
	GRID_COLUMNS,
	type LayoutItem,
	placeItem,
	type Tab,
	toTabCommands,
} from "@derive-to/dashboards-core";
import type { DraftEditor } from "./draft";
import { type Boxes, type Landing, landed } from "./landing";

export type Mode = "move" | "resize";
/**
 * The grid as drawn when a drag starts: a column and its gap, where each row starts down from
 * the grid's top (one more than its rows, for where the next would start), a row's step past
 * the last one drawn, and the gap between two rows. Rows are as tall as their tiles, so no two
 * need be alike.
 */
export type Steps = { x: number; starts: readonly number[]; y: number; gap: number };

export type Drag = {
	mode: Mode;
	x0: number;
	y0: number;
	start: LayoutItem;
	step: Steps;
	/** The tile being dragged, which follows the pointer while the drop outline snaps. */
	cell: HTMLElement | null;
	/** Where the pointer last was, for a drop the browser ends without a pointer up. */
	last: { clientX: number; clientY: number };
	/** The smallest the tile's kind reads at, which a resize never goes under. */
	least: Size;
	/** Where the other tiles were drawn when it began. */
	boxes: Boxes;
};

type Size = { w: number; h: number };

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

/** A row's height where the page is not laid out, as a test's is not. */
const ROW = 72;

/** Where a row was seen to start, down from the grid's top. */
type Seen = { row: number; at: number };

/** The rows between two that were seen, spaced evenly: no tile starts or ends on them. */
function between(from: Seen, to: Seen): number[] {
	const rows = to.row - from.row;
	return Array.from({ length: rows }, (_, i) => from.at + ((to.at - from.at) * i) / rows);
}

/**
 * Where each row starts, from where tiles were seen to start and end: `[0]` alone when nothing
 * was seen below the top, as on a page that is not laid out.
 */
export function rowStarts(seen: readonly Seen[]): number[] {
	const known = new Map<number, number>([[0, 0]]);
	for (const { row, at } of seen) if (!known.has(row)) known.set(row, at);
	const sorted = [...known].map(([row, at]) => ({ row, at })).toSorted((a, b) => a.row - b.row);
	const last = sorted.at(-1);
	if (last === undefined || last.at <= 0) return [0];
	return [...sorted.slice(1).flatMap((to, i) => between(sorted[i] ?? to, to)), last.at];
}

/** Where every tile drawn starts and ends on the grid: its rows by its place, its edges as drawn. */
function seenIn(grid: HTMLElement, layout: readonly LayoutItem[], gap: number): Seen[] {
	const top = grid.getBoundingClientRect().top;
	const places = new Map(layout.map((item) => [item.widget, item]));
	return [...grid.querySelectorAll<HTMLElement>(".dd-cell[data-widget]")].flatMap((cell) => {
		const item = places.get(cell.dataset["widget"] ?? "");
		if (item === undefined) return [];
		const box = cell.getBoundingClientRect();
		return [
			{ row: item.y, at: box.top - top },
			{ row: item.y + item.h, at: box.bottom - top + gap },
		];
	});
}

/** A row of the dragged tile's own, with the gap after it: what one more row past the last is. */
function ownRow(cell: HTMLElement | null, rows: number, gap: number): number {
	const height = cell?.getBoundingClientRect().height ?? 0;
	return height > 0 ? (height + gap) / rows : ROW + gap;
}

/** The grid's steps as it is drawn, for a drag of `cell` that starts now. */
export function stepsOf(
	grid: HTMLElement | null,
	layout: readonly LayoutItem[],
	tile: { cell: HTMLElement | null; rows: number },
): Steps {
	if (grid === null) return { x: 1, starts: [0], y: 1, gap: 0 };
	const style = getComputedStyle(grid);
	const columnGap = pixels(style.columnGap, 0);
	const rowGap = pixels(style.rowGap, 0);
	const column = (grid.clientWidth - columnGap * (GRID_COLUMNS - 1)) / GRID_COLUMNS;
	return {
		x: column + columnGap,
		starts: rowStarts(seenIn(grid, layout, rowGap)),
		y: ownRow(tile.cell, tile.rows, rowGap),
		gap: rowGap,
	};
}

/** A length as a track is written, to a hundredth of a pixel. */
const track = (length: number) => `${String(Math.round(length * 100) / 100)}px`;

/**
 * The grid's rows as a drag holds them: each row drawn at the height it has, and any row past
 * the last a row of the dragged tile's own.
 */
export function heldRows(step: Steps): { rows: string; more: string } {
	const heights = step.starts.slice(1).map((start, i) => start - (step.starts[i] ?? 0) - step.gap);
	return { rows: heights.map((height) => track(height)).join(" "), more: track(step.y - step.gap) };
}

/**
 * Holds the grid's rows at the heights they are drawn at while a drag lasts, or lets them go
 * (`undefined`). Rows are as tall as their tiles, so tiles making room for the dragged one
 * would otherwise move every row under the pointer, and the place it lands with them.
 */
export function hold(grid: HTMLElement | null, step?: Steps) {
	if (grid === null) return;
	const held = step === undefined ? undefined : heldRows(step);
	grid.style.gridTemplateRows = held?.rows ?? "";
	grid.style.gridAutoRows = held?.more ?? "";
	grid.toggleAttribute("data-arranging", held !== undefined);
}

/** Where a row starts: as drawn, and past the last drawn by even steps. */
function startOf(step: Steps, row: number): number {
	const last = step.starts.length - 1;
	return row <= last ? (step.starts[row] ?? 0) : (step.starts[last] ?? 0) + (row - last) * step.y;
}

/** The row whose start is nearest a place down the grid. */
function rowAt(step: Steps, at: number): number {
	const last = step.starts.length - 1;
	const end = step.starts[last] ?? 0;
	if (at >= end) return last + Math.round((at - end) / step.y);
	let nearest = 0;
	for (const [row, start] of step.starts.entries())
		if (Math.abs(start - at) < Math.abs((step.starts[nearest] ?? 0) - at)) nearest = row;
	return nearest;
}

/**
 * The item moved or resized by whole cells: a move keeps the size; a resize keeps the top left,
 * stops at the grid's edge, and never makes a tile smaller than its kind reads at (core's
 * `smallestFor`; one already smaller stays as it is).
 */
function shifted(
	item: LayoutItem,
	how: { mode: Mode; least: Size },
	by: { dx: number; dy: number },
): LayoutItem {
	const { mode, least } = how;
	const { dx, dy } = by;
	return mode === "move"
		? { ...item, x: Math.max(0, item.x + dx), y: Math.max(0, item.y + dy) }
		: {
				...item,
				w: Math.min(Math.max(Math.min(least.w, item.w), item.w + dx), GRID_COLUMNS - item.x),
				h: Math.max(Math.min(least.h, item.h), item.h + dy),
			};
}

/**
 * Where a drag puts the item: whole columns from where the pointer went down, and the row whose
 * start the dragged edge is nearest (a move's top, a resize's bottom).
 */
export function dragged(d: Drag, event: { clientX: number; clientY: number }): LayoutItem {
	const dx = Math.round((event.clientX - d.x0) / d.step.x);
	const edge = d.mode === "move" ? d.start.y : d.start.y + d.start.h;
	const row = rowAt(d.step, startOf(d.step, edge) + event.clientY - d.y0);
	return shifted(d.start, d, { dx, dy: row - edge });
}

/**
 * One arrow key's move: the nearest place in that direction where the layout really changes,
 * so moving down past a tile takes one press, not as many as it is tall.
 */
export function nextStep(
	tab: Tab,
	item: LayoutItem,
	how: { mode: Mode; least: Size },
	key: { dx: number; dy: number },
) {
	const before = JSON.stringify(placeItem(tab.layout, item));
	for (let n = 1; n <= 48; n += 1) {
		const next = shifted(item, how, { dx: key.dx * n, dy: key.dy * n });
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
 * Sends where a tile landed as one edit, and holds the preview there until the draft has it: a
 * `widget.move` fitted the way the server will fit it, the whole tab where other tiles changed
 * size with it, or the tile taken to another tab. A place that did not change sends nothing.
 */
export async function commit(
	edit: DraftEditor,
	tab: Tab,
	wanted: Landing,
	show: (landing?: Landing) => void,
) {
	const commands = landingCommands(edit, tab, wanted);
	if (commands.length === 0) {
		show();
		return;
	}
	show(wanted.tab === undefined ? wanted : undefined);
	await edit.apply(commands);
	show();
}

function landingCommands(edit: DraftEditor, tab: Tab, wanted: Landing): CommandBody[] {
	const { widget } = wanted.item;
	if (wanted.tab !== undefined)
		return edit.draft === undefined
			? []
			: toTabCommands(edit.draft.doc, tab.id, [widget], wanted.tab);
	if (wanted.layout !== undefined) return arrangeCommands(tab, wanted.layout);
	const placed = landed(tab, wanted).find((i) => i.widget === widget) ?? wanted.item;
	const before = tab.layout.find((i) => i.widget === widget);
	if (same(before, placed)) return [];
	const { widget: id, ...at } = placed;
	return [{ type: "widget.move", id, tab: tab.id, at }];
}
