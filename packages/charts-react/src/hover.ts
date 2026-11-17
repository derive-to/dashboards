import type { Hover, HoverStop } from "@derive-to/dashboards-charts";

// What a pointer or a key finds on a scene's hover stops, and where the tooltip goes. Plain
// functions over the scene's data, so the component only keeps which stop is lit.

/** A colour as CSS: a token (`--dd-ink`) is read from the page's variables. */
export const paint = (color: string): string => (color.startsWith("--") ? `var(${color})` : color);

/** How far a point is from a stop, by the scene's snap: along x, along y, or in both. */
function distance(hover: Hover, stop: HoverStop, at: { x: number; y: number }): number {
	if (hover.snap === "x") return Math.abs(stop.x - at.x);
	if (hover.snap === "y") return Math.abs(stop.y - at.y);
	return Math.hypot(stop.x - at.x, stop.y - at.y);
}

/** The index of the stop nearest a point, or undefined when there is none. */
export function nearestStop(hover: Hover, at: { x: number; y: number }): number | undefined {
	let best: number | undefined;
	let least = Number.POSITIVE_INFINITY;
	for (const [i, stop] of hover.stops.entries()) {
		const d = distance(hover, stop, at);
		if (d < least) {
			least = d;
			best = i;
		}
	}
	return best;
}

/** The keys that step forward and back: across for stops along x, up and down for stops along y. */
const STEPS: Record<Hover["snap"], { back: string; on: string }> = {
	x: { back: "ArrowLeft", on: "ArrowRight" },
	nearest: { back: "ArrowLeft", on: "ArrowRight" },
	y: { back: "ArrowUp", on: "ArrowDown" },
};

/**
 * The stop a key moves to from `at` (none lit yet when undefined) among `count`; undefined for
 * a key that does not move. The first step forward lights the first stop, the first back the last.
 */
export function stepStop(
	key: string,
	snap: Hover["snap"],
	at: { index: number | undefined; count: number },
): number | undefined {
	const last = at.count - 1;
	if (at.count === 0) return undefined;
	if (key === "Home") return 0;
	if (key === "End") return last;
	if (key === STEPS[snap].on) return at.index === undefined ? 0 : Math.min(at.index + 1, last);
	if (key === STEPS[snap].back) return at.index === undefined ? last : Math.max(at.index - 1, 0);
	return undefined;
}

/** What a row of ranked bars has drawn: its band, and where its ink (bar, tick, value) ends. */
export type Ink = { top: number; bottom: number; end: number };

/**
 * Where a tooltip is pinned: a point, and for a ranked bar the row it belongs to and every
 * row's ink, which it must not cover.
 */
export type Anchor = {
	x: number;
	y: number;
	row?: { top: number; bottom: number };
	ink?: readonly Ink[];
};

/**
 * Where a stop's tooltip is anchored. A ranked bar's is at the pointer on its row (at the bar's
 * end for the keyboard), placed clear of the rows' ink; any other beside the stop, level with
 * its dots.
 */
export function anchorOf(
	hover: Hover,
	stop: HoverStop,
	at: { pointer?: { x: number } | undefined; ink?: readonly Ink[] | undefined } = {},
): Anchor {
	const xs = stop.items.map((item) => item.x);
	const ys = stop.items.map((item) => item.y);
	const y = ys.length === 0 ? stop.y : (Math.min(...ys) + Math.max(...ys)) / 2;
	if (hover.snap !== "y" || stop.band === undefined) return { x: stop.x, y };
	const { band } = stop;
	const end = xs.length === 0 ? stop.x : Math.max(...xs);
	return {
		x: at.pointer?.x ?? end,
		y,
		row: { top: band.y, bottom: band.y + band.height },
		...(at.ink === undefined ? {} : { ink: at.ink }),
	};
}

/** The room between a stop and its tooltip, in pixels. */
const GAP = 12;
/** The room between a row and the tooltip over or under it. */
const UNDER = 4;

type Extent = { width: number; height: number };
type Row = NonNullable<Anchor["row"]>;

/** A number kept between two ends; the low end wins when they cross. */
const within = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high));

/** Beside the anchor: to its right, or to its left when it would cross the right edge. */
function beside(anchor: Anchor, tip: Extent, box: Extent) {
	const right = anchor.x + GAP;
	const left = right + tip.width > box.width ? anchor.x - GAP - tip.width : right;
	return { left, top: anchor.y - tip.height / 2 };
}

/** The tops a tooltip on a row's line may take: centred on it, hanging from it, standing on it. */
const linesOf = (anchor: Anchor, row: Row, tip: Extent) => [
	anchor.y - tip.height / 2,
	row.top,
	row.bottom - tip.height,
];

/**
 * On the row's own line, right of the pointer and clear of the ink of every row it lies over;
 * undefined when the box has no room there. Centred on the row first; else hanging down from
 * it or standing up on it, whichever passes the shorter bars beside it.
 */
function onLine(anchor: Anchor, row: Row, tip: Extent, box: Extent) {
	const ink = anchor.ink ?? [{ ...row, end: anchor.x }];
	const high = box.width - tip.width;
	const places = linesOf(anchor, row, tip).map((wanted) => {
		const top = within(wanted, 0, box.height - tip.height);
		const over = ink.filter((r) => r.bottom > top && r.top < top + tip.height);
		return { top, low: Math.max(0, ...over.map((r) => r.end)) + GAP };
	});
	const found = places.find((place) => place.low <= high);
	return found === undefined
		? found
		: { left: within(anchor.x + GAP, found.low, high), top: found.top };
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

/** A stop as one sentence, for a screen reader as the keyboard moves. */
export const stopText = (stop: HoverStop): string =>
	[
		stop.note === undefined ? stop.title : `${stop.title}, ${stop.note}`,
		...stop.items.map((item) =>
			[`${item.label} ${item.value}`, item.aside].filter((part) => part !== undefined).join(", "),
		),
	].join(". ");
