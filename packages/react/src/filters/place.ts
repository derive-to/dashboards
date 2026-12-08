// Where a filter's panel goes on the screen, worked out from boxes alone.

/** The room between a panel and its anchor, and the least between a panel and the viewport's edge. */
const GAP = 6;
const MARGIN = 8;

type Size = { width: number; height: number };
export type Place = { top: number; left: number; up: boolean };

/**
 * Across: from the anchor's left edge (or its right, with `align` "end"); from its right edge
 * when that would leave the viewport, so the panel stays joined to what opened it; inside the
 * viewport either way.
 */
function leftOf(anchor: DOMRect, width: number, viewport: Size, align: Align): number {
	const most = viewport.width - width - MARGIN;
	const fromEnd = anchor.right - width;
	const left = align === "end" || anchor.left > most ? fromEnd : anchor.left;
	return Math.max(MARGIN, Math.min(left, most));
}

/** Which edge of its anchor a panel lines up with: its left (the default), or its right. */
export type Align = "start" | "end";

/**
 * Down: under the anchor, above it when there is no room below and more above; and inside the
 * viewport either way, so a panel that fits neither under nor over its anchor is still all in
 * sight. One taller than the viewport starts at its top, where its head is.
 */
function topOf(anchor: DOMRect, height: number, viewport: Size): { top: number; up: boolean } {
	const below = viewport.height - anchor.bottom - GAP;
	const up = below < height + MARGIN && anchor.top > below;
	const top = up ? anchor.top - GAP - height : anchor.bottom + GAP;
	const most = viewport.height - height - MARGIN;
	return { top: Math.max(MARGIN, Math.min(top, most)), up };
}

/**
 * Where the panel goes: by its anchor where it fits, inside the viewport always. `panel` is the
 * size it is laid out at, not the box it is drawn in: a panel that scales in is drawn smaller
 * for its first frames, and placed by that it ends past the viewport's edge.
 */
export function placeOf(
	anchor: DOMRect,
	panel: Size,
	viewport: Size,
	align: Align = "start",
): Place {
	return {
		...topOf(anchor, panel.height, viewport),
		left: leftOf(anchor, panel.width, viewport, align),
	};
}
