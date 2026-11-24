import type { Box, Hover, HoverItem, HoverStop } from "./types";

// What a pointer finds: which stop, and which of that stop's values. A stop whose band (or one of
// its boxes) holds the pointer is found first, then one whose outline (a ribbon) or dot (a
// swarm's) does, then the nearest by its centre (along x, along y, or in both, as the scene says its stops lie); among
// several that hold the pointer, the nearest of them. So a pointer inside a large cell finds
// that cell, not a small neighbour whose centre is nearer. Where bands are a stop's own slice of
// the plot, centred on it and none wider than the room between two centres (columns, rows,
// bins, a heat grid's cells), the band that holds a pointer is the nearest stop's anyway. Every
// renderer asks these, so a pointer lands the same way everywhere. `nearestStop` and what it
// calls are written with nothing but plain statements, so a page with no bundler can carry
// their source.

/** The item with a painted column or segment under the pointer. */
export function itemCovering(
	items: readonly HoverItem[],
	x: number,
	y: number,
): HoverItem | undefined {
	return items.find(
		({ bounds }) =>
			bounds !== undefined &&
			x >= bounds.x &&
			x <= bounds.x + bounds.width &&
			y >= bounds.y &&
			y <= bounds.y + bounds.height,
	);
}

/** A merged bar can have gaps. Pick the period closest to the pointer where its own series has a reading. */
export function coveredReading(
	stops: readonly HoverStop[],
	best: HoverStop | undefined,
	x: number,
	y: number,
): HoverStop | undefined {
	if (best?.span === undefined) return best;
	// Inside a merged mark, find its nearest real reading. Keyboard stops still include every gap.
	const [from, to] = best.span;
	let hit: HoverStop | undefined;
	let distance = Number.POSITIVE_INFINITY;
	for (let i = from; i < to; i++) {
		const stop = stops[i];
		if (stop === undefined || itemCovering(stop.items, x, y) === undefined) continue;
		const across = Math.abs(stop.x - x);
		if (across < distance) {
			distance = across;
			hit = stop;
		}
	}
	return hit ?? best;
}

/**
 * Whether a box holds a point, its edges included to a millionth of a pixel: two bands that meet
 * both hold a pointer on their edge, however their sums rounded, and the nearer of the two (or
 * the first, of two as near) is found.
 */
export function boxHolds(box: Box, x: number, y: number): boolean {
	const edge = 1e-6;
	return (
		x >= box.x - edge &&
		x <= box.x + box.width + edge &&
		y >= box.y - edge &&
		y <= box.y + box.height + edge
	);
}

/** Whether an outline holds a point: a ray from the point crosses its edges an odd number of times. */
export function outlineHolds(
	outline: readonly (readonly [number, number])[],
	x: number,
	y: number,
) {
	let inside = false;
	let last = outline.at(-1);
	for (const point of outline) {
		if (last !== undefined) {
			const [x0, y0] = last;
			const [x1, y1] = point;
			if (y0 > y !== y1 > y && x < x0 + ((y - y0) * (x1 - x0)) / (y1 - y0)) inside = !inside;
		}
		last = point;
	}
	return inside;
}

/**
 * The stops a point is inside: those whose band or one of whose boxes holds it, else those whose outline or whose dot
 * (its radius round its place) does, else every stop.
 */
export function stopsHolding(stops: readonly HoverStop[], x: number, y: number) {
	const banded = stops.filter(
		(stop) =>
			(stop.band !== undefined && boxHolds(stop.band, x, y)) ||
			(stop.boxes ?? []).some((box) => boxHolds(box, x, y)),
	);
	if (banded.length > 0) return banded;
	const shaped = stops.filter(
		(stop) =>
			(stop.outline !== undefined && outlineHolds(stop.outline, x, y)) ||
			(stop.r !== undefined && Math.hypot(stop.x - x, stop.y - y) <= stop.r),
	);
	return shaped.length > 0 ? shaped : stops;
}

/**
 * The stop a point finds: of the stops it is inside (a band first, then an outline or a dot),
 * or of all when it is inside none, the nearest by the scene's snap; nothing for a scene with
 * no stops.
 */
export function nearestStop(hover: Hover, x: number, y: number): HoverStop | undefined {
	let best: HoverStop | undefined;
	let least = Number.POSITIVE_INFINITY;
	for (const stop of stopsHolding(hover.stops, x, y)) {
		const across = Math.abs(stop.x - x);
		const down = Math.abs(stop.y - y);
		const far = hover.snap === "x" ? across : hover.snap === "y" ? down : Math.hypot(across, down);
		if (far < least) {
			least = far;
			best = stop;
		}
	}
	return coveredReading(hover.stops, best, x, y);
}

/**
 * Of a stop's items, the one nearest a point: the value a click there means. Nothing when the
 * stop has none (a gap). Of two items equally near, the first.
 */
export function nearestItem(
	items: readonly HoverItem[],
	at: { x: number; y: number },
): HoverItem | undefined {
	const hit = itemCovering(items, at.x, at.y);
	if (hit !== undefined) return hit;
	const far = (item: HoverItem) => Math.hypot(item.x - at.x, item.y - at.y);
	const [first, ...rest] = items;
	return first === undefined
		? first
		: rest.reduce((best, item) => (far(item) < far(best) ? item : best), first);
}
