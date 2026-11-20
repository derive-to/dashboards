import type { Hover, HoverStop } from "@derive-to/dashboards-charts";

// Where a lit stop's tooltip goes: its anchor on the scene, and its corner inside the chart's
// box. Plain functions over the scene's data and the tooltip's measured size, used only by the
// overlay that draws the tooltip.

/** A row of ranked bars: its band, and how far right its marks and words reach. */
type Reach = { top: number; bottom: number; end: number };

/**
 * Where a tooltip is pinned: a point, and for a ranked bar the row it belongs to and every
 * row's reach, which it must not cover.
 */
export type Anchor = {
	x: number;
	y: number;
	row?: { top: number; bottom: number };
	rows?: readonly Reach[];
};

/** Each row's band and reach, as the scene's stops carry them. */
const rowReaches = (hover: Hover): Reach[] =>
	hover.stops.flatMap(({ band, end }) =>
		band === undefined || end === undefined
			? []
			: [{ top: band.y, bottom: band.y + band.height, end }],
	);

/**
 * Where a stop's tooltip is anchored. A ranked bar's is at the pointer on its row (past the
 * row's reach for the keyboard), placed clear of every row's reach; any other beside the stop,
 * level with its dots.
 */
export function anchorOf(hover: Hover, stop: HoverStop, pointer?: { x: number }): Anchor {
	const ys = stop.items.map((item) => item.y);
	const y = ys.length === 0 ? stop.y : (Math.min(...ys) + Math.max(...ys)) / 2;
	if (hover.snap !== "y" || stop.band === undefined) return { x: stop.x, y };
	const { band } = stop;
	return {
		x: pointer?.x ?? stop.end ?? stop.x,
		y,
		row: { top: band.y, bottom: band.y + band.height },
		rows: rowReaches(hover),
	};
}

/** The room between a stop and its tooltip, in pixels. */
const GAP = 20;
/** The room between a row and the tooltip over or under it. */
const UNDER = 10;

type Extent = { width: number; height: number };
type Row = NonNullable<Anchor["row"]>;

/** A number kept between two ends; the low end wins when they cross. */
const within = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high));

/** Beside the anchor: to its right, or to its left when it would cross the right edge. */
function beside(anchor: Anchor, tip: Extent, box: Extent) {
	const top = anchor.y - tip.height / 2;
	const right = anchor.x + GAP;
	if (right + tip.width <= box.width) return { left: right, top };
	const left = anchor.x - tip.width - GAP;
	if (left >= 0) return { left, top };
	const above = anchor.y - tip.height - UNDER;
	return {
		left: anchor.x - tip.width / 2,
		top: above >= 0 ? above : anchor.y + UNDER,
	};
}

/** The tops a tooltip on a row's line may take: centred on it, hanging from it, standing on it. */
const linesOf = (anchor: Anchor, row: Row, tip: Extent) => [
	anchor.y - tip.height / 2,
	row.top,
	row.bottom - tip.height,
];

/**
 * On the row's own line, clear of the pointer and the reach of every row it lies over;
 * null when the box has no room there. Centred on the row first; else hanging down from
 * it or standing up on it, whichever passes the shorter bars beside it.
 */
function onLine(anchor: Anchor, row: Row, tip: Extent, box: Extent) {
	const rows = anchor.rows ?? [{ ...row, end: anchor.x }];
	const high = box.width - tip.width;
	for (const wanted of linesOf(anchor, row, tip)) {
		const top = within(wanted, 0, box.height - tip.height);
		const over = rows.filter((r) => r.bottom > top && r.top < top + tip.height);
		const low = Math.max(0, ...over.map((r) => r.end)) + GAP;
		const right = Math.max(low, anchor.x + GAP);
		if (right <= high) return { left: right, top };
		const left = Math.min(high, anchor.x - GAP - tip.width);
		if (left >= low) return { left, top };
	}
	return null;
}

/** Over the row, or under it when there is no room over it; centred on the anchor. */
function offRow(row: Row, anchor: Anchor, tip: Extent) {
	const over = row.top - UNDER - tip.height;
	return { left: anchor.x - tip.width / 2, top: over >= 0 ? over : row.bottom + UNDER };
}

/** The tooltip's top-left corner, beside its stop or off its row, never outside the chart's box. */
export function tipPlace(anchor: Anchor, tip: Extent, box: Extent): { left: number; top: number } {
	const { row } = anchor;
	const wanted =
		row === undefined
			? beside(anchor, tip, box)
			: (onLine(anchor, row, tip, box) ?? offRow(row, anchor, tip));
	return {
		left: within(wanted.left, 0, box.width - tip.width),
		top: within(wanted.top, 0, box.height - tip.height),
	};
}
