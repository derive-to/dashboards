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

/** Where a tooltip is pinned: a point, and for a ranked bar the row it must not cover. */
export type Anchor = { x: number; y: number; row?: { top: number; bottom: number } };

/**
 * Where a stop's tooltip is anchored. A ranked bar's tooltip hangs under its row, at the bar's
 * end, so the bar and its value stay in sight; any other beside the stop, level with its dots.
 */
export function anchorOf(hover: Hover, stop: HoverStop): Anchor {
	const xs = stop.items.map((item) => item.x);
	const ys = stop.items.map((item) => item.y);
	const y = ys.length === 0 ? stop.y : (Math.min(...ys) + Math.max(...ys)) / 2;
	if (hover.snap !== "y" || stop.band === undefined) return { x: stop.x, y };
	const { band } = stop;
	const x = xs.length === 0 ? stop.x : Math.max(...xs);
	return { x, y, row: { top: band.y, bottom: band.y + band.height } };
}

/** The room between a stop and its tooltip, in pixels. */
const GAP = 12;
/** The room between a row and the tooltip under or over it. */
const UNDER = 4;

type Extent = { width: number; height: number };

/** A number kept between two ends; the low end wins when they cross. */
const within = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high));

/** Beside the anchor: to its right, or to its left when it would cross the right edge. */
function beside(anchor: Anchor, tip: Extent, box: Extent) {
	const right = anchor.x + GAP;
	const left = right + tip.width > box.width ? anchor.x - GAP - tip.width : right;
	return { left, top: anchor.y - tip.height / 2 };
}

/** Under the row, or over it when there is no room under; its right end at the anchor. */
function off(row: NonNullable<Anchor["row"]>, anchor: Anchor, tip: Extent, box: Extent) {
	const under = row.bottom + UNDER;
	const top = under + tip.height > box.height ? row.top - UNDER - tip.height : under;
	return { left: anchor.x - tip.width + GAP, top };
}

/** The tooltip's top-left corner, beside its stop or off its row, never outside the chart's box. */
export function tipPlace(anchor: Anchor, tip: Extent, box: Extent): { left: number; top: number } {
	const wanted =
		anchor.row === undefined ? beside(anchor, tip, box) : off(anchor.row, anchor, tip, box);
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
