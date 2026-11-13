import { GRID_COLUMNS, type LayoutItem, placeItem, type Tab } from "@derive-dashboards/core";
import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import type { DraftEditor } from "./draft";

type Mode = "move" | "resize";
type Drag = {
	mode: Mode;
	x0: number;
	y0: number;
	start: LayoutItem;
	step: { x: number; y: number };
};

const KEYS: Record<string, { dx: number; dy: number }> = {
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
function stepOf(grid: HTMLElement | null): { x: number; y: number } {
	if (grid === null) return { x: 1, y: 1 };
	const style = getComputedStyle(grid);
	const columnGap = pixels(style.columnGap, 0);
	const rowGap = pixels(style.rowGap, 0);
	const column = (grid.clientWidth - columnGap * 11) / 12;
	const row = pixels(style.gridAutoRows, 72);
	return { x: column + columnGap, y: row + rowGap };
}

/** The item moved or resized by whole cells: a move keeps the size; a resize keeps the top left and stops at the grid's edge. */
function shifted(item: LayoutItem, mode: Mode, dx: number, dy: number): LayoutItem {
	return mode === "move"
		? { ...item, x: Math.max(0, item.x + dx), y: Math.max(0, item.y + dy) }
		: {
				...item,
				w: Math.min(Math.max(1, item.w + dx), GRID_COLUMNS - item.x),
				h: Math.max(1, item.h + dy),
			};
}

const same = (a: LayoutItem | undefined, b: LayoutItem) =>
	a !== undefined && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/**
 * Sends a tile's new place as one `widget.move`, fitted the way the server will fit it, and
 * holds the preview there until the draft has it. A place that did not change sends nothing.
 */
function committer(edit: DraftEditor, tab: Tab, setPreview: (item?: LayoutItem) => void) {
	return async (wanted: LayoutItem) => {
		const placed = placeItem(tab.layout, wanted).find((i) => i.widget === wanted.widget) ?? wanted;
		const before = tab.layout.find((i) => i.widget === wanted.widget);
		if (same(before, placed)) {
			setPreview(undefined);
			return;
		}
		setPreview(placed);
		const { widget: id, ...at } = placed;
		await edit.apply([{ type: "widget.move", id, tab: tab.id, at }]);
		setPreview(undefined);
	};
}

/**
 * Moving and resizing tiles on one tab of a draft. A drag shows where the tile will land as it
 * goes, with the same rule the server applies (`placeItem`), and sends one `widget.move` when
 * it is let go; the arrow keys on a tile's handle move it a cell at a time, and with Shift
 * resize it. The preview holds until the draft has the move, so nothing jumps back.
 */
export function useArrange(edit: DraftEditor, tab: Tab) {
	const gridRef = useRef<HTMLDivElement>(null);
	const drag = useRef<Drag>(undefined);
	const [preview, setPreview] = useState<LayoutItem>();
	const layout = preview === undefined ? tab.layout : placeItem(tab.layout, preview);

	const commit = committer(edit, tab, setPreview);

	const handle = (item: LayoutItem, mode: Mode) => ({
		onPointerDown: (event: PointerEvent<HTMLElement>) => {
			if (edit.busy || event.button !== 0) return;
			event.currentTarget.setPointerCapture(event.pointerId);
			const step = stepOf(gridRef.current);
			drag.current = { mode, x0: event.clientX, y0: event.clientY, start: item, step };
			setPreview(item);
		},
		onPointerMove: (event: PointerEvent<HTMLElement>) => {
			const d = drag.current;
			if (d === undefined) return;
			const dx = Math.round((event.clientX - d.x0) / d.step.x);
			const dy = Math.round((event.clientY - d.y0) / d.step.y);
			setPreview(shifted(d.start, d.mode, dx, dy));
		},
		onPointerUp: () => {
			const d = drag.current;
			drag.current = undefined;
			if (d !== undefined && preview !== undefined) void commit(preview);
		},
		onPointerCancel: () => {
			drag.current = undefined;
			setPreview(undefined);
		},
		onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
			const key = KEYS[event.key];
			if (key === undefined || edit.busy) return;
			event.preventDefault();
			void commit(shifted(item, event.shiftKey ? "resize" : mode, key.dx, key.dy));
		},
	});

	return { gridRef, layout, moving: preview?.widget, handle };
}

export type Arranger = ReturnType<typeof useArrange>;
