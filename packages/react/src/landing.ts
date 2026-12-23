import {
	edgeMoved,
	type KindSize,
	type LayoutItem,
	placedBeside,
	placeItem,
	type Tab,
} from "@derive-to/dashboards-core";
import type { Drag } from "./arrange-steps";

// Where a dragged tile would land, besides the cell of the grid under it: at the side of another
// tile, which shares its row; over a tab, which takes it; or, resized by an edge another tile
// stands at, taking its columns from that one.

type Point = { clientX: number; clientY: number };
type Least = (widget: string) => KindSize;

/** A place a drag has found: the tile's, the whole tab's where others change with it, or a tab. */
export type Landing = {
	item: LayoutItem;
	layout?: LayoutItem[] | undefined;
	tab?: string | undefined;
};

/** The tiles as they are drawn when a drag begins: they move while it lasts, and this does not. */
export type Boxes = readonly { widget: string; box: DOMRect }[];

export const boxesIn = (grid: HTMLElement | null, dragged: string): Boxes =>
	[...(grid?.querySelectorAll<HTMLElement>(".dd-cell[data-widget]") ?? [])].flatMap((cell) => {
		const widget = cell.dataset["widget"] ?? "";
		return widget === dragged ? [] : [{ widget, box: cell.getBoundingClientRect() }];
	});

/** How near a tile's side the pointer must be to land beside it. */
const NEAR = 32;

/**
 * The tile the pointer is at the side of: near its left or right edge, and in the middle half of
 * its height. Nearer its top the pointer means its place, for the grip is at a tile's top left.
 */
function sideAt(boxes: Boxes, at: Point): { target: string; side: "left" | "right" } | undefined {
	for (const { widget, box } of boxes) {
		const quarter = box.height / 4;
		if (at.clientY < box.top + quarter || at.clientY > box.bottom - quarter) continue;
		const near = Math.min(NEAR, box.width / 4);
		const [start, end] = [at.clientX - box.left, box.right - at.clientX];
		if (start >= 0 && start < near) return { target: widget, side: "left" };
		if (end >= 0 && end < near) return { target: widget, side: "right" };
	}
	return undefined;
}

/** The tab, other than the one shown, whose name the pointer is on. */
function tabAt(at: Point, current: string): string | undefined {
	for (const tab of document.querySelectorAll<HTMLElement>('.dd-tabs [role="tab"]')) {
		const { left, right, top, bottom } = tab.getBoundingClientRect();
		const over =
			at.clientX >= left && at.clientX < right && at.clientY >= top && at.clientY < bottom;
		if (over && tab.dataset["tab"] !== current) return tab.dataset["tab"];
	}
	return undefined;
}

/** Where a drag lands: `item` is the cell of the grid it is over. */
export function landingOf(
	drag: Pick<Drag, "mode" | "boxes">,
	tab: Tab,
	at: { item: LayoutItem; pointer: Point; least: Least },
): Landing {
	const { item, pointer, least } = at;
	if (drag.mode === "resize") return { item, layout: edgeMoved(tab.layout, item, least) };
	const over = tabAt(pointer, tab.id);
	if (over !== undefined) return { item, tab: over };
	const side = sideAt(drag.boxes, pointer);
	return side === undefined
		? { item }
		: { item, layout: placedBeside(tab.layout, item, side, least) };
}

/** The tab's layout with a tile landed: as the server will have it. */
export const landed = (tab: Tab, { item, layout }: Landing): readonly LayoutItem[] =>
	layout ?? placeItem(tab.layout, item);
