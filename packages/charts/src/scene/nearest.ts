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
//
// One chart differs: where marks cross and the chart says so (`Hover.isolate`), of several
// outlines or dots that hold the pointer the one drawn last is found, not the nearest: it lies
// on top, and a ribbon's middle says little of where the ribbon runs (`heldStop`).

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

/** Whether a stop's band, or one of its boxes, holds a point. */
export function bandHolds(stop: HoverStop, x: number, y: number): boolean {
	const { band, boxes } = stop;
	if (band !== undefined && boxHolds(band, x, y)) return true;
	if (boxes === undefined) return false;
	for (const box of boxes) if (boxHolds(box, x, y)) return true;
	return false;
}

/** Whether a stop's outline (a ribbon), or its dot (its radius round its place), holds a point. */
export function shapeHolds(stop: HoverStop, x: number, y: number): boolean {
	if (stop.outline !== undefined && outlineHolds(stop.outline, x, y)) return true;
	return stop.r !== undefined && Math.hypot(stop.x - x, stop.y - y) <= stop.r;
}

/** How far a stop is from a point, by the scene's snap: across, down, or both. */
export function farOf(snap: Hover["snap"], stop: HoverStop, x: number, y: number): number {
	const across = Math.abs(stop.x - x);
	const down = Math.abs(stop.y - y);
	return snap === "x" ? across : snap === "y" ? down : Math.hypot(across, down);
}

/**
 * How a hover's stops are searched: by nearness alone, where no stop has a band, a box, an
 * outline or a dot's radius to hold a pointer (a line's, a scatter's); nearest first, where stops
 * have only bands and boxes (bars, columns, a heat grid's cells), which all lie `within` one box;
 * or in full, where a stop has an outline or a dot (a flow's ribbons, a swarm's dots).
 */
type Search = { by: "near" } | { by: "full" } | { by: "banded"; within: Box };

/** Each hover a pointer has asked of, by how its stops are searched (`searchOf`). */
const SEARCHES = new WeakMap<Hover, Search>();

/** The smallest box that holds two. */
export function boxAround(a: Box, b: Box): Box {
	const x = Math.min(a.x, b.x);
	const y = Math.min(a.y, b.y);
	const right = Math.max(a.x + a.width, b.x + b.width);
	const bottom = Math.max(a.y + a.height, b.y + b.height);
	return { x, y, width: right - x, height: bottom - y };
}

/** The smallest box that holds a box (none at first) and a stop's band and boxes. */
export function boxesAround(box: Box | undefined, stop: HoverStop): Box | undefined {
	let around = box;
	for (const one of [stop.band, ...(stop.boxes ?? [])])
		if (one !== undefined) around = around === undefined ? one : boxAround(around, one);
	return around;
}

/** How a hover's stops are searched, worked out once a hover: a pointer's every move asks it. */
export function searchOf(hover: Hover): Search {
	const known = SEARCHES.get(hover);
	if (known !== undefined) return known;
	let full = false;
	let within: Box | undefined;
	for (const stop of hover.stops) {
		if (stop.outline !== undefined || stop.r !== undefined) full = true;
		within = boxesAround(within, stop);
	}
	const search: Search = full
		? { by: "full" }
		: within === undefined
			? { by: "near" }
			: { by: "banded", within };
	SEARCHES.set(hover, search);
	return search;
}

/** The stop nearest a point by the scene's snap, the first of two as near; nothing for no stops. */
export function nearestBy(hover: Hover, x: number, y: number): HoverStop | undefined {
	let best: HoverStop | undefined;
	let least = Number.POSITIVE_INFINITY;
	for (const stop of hover.stops) {
		const across = Math.abs(stop.x - x);
		const down = Math.abs(stop.y - y);
		const far = hover.snap === "x" ? across : hover.snap === "y" ? down : Math.hypot(across, down);
		if (far < least) {
			least = far;
			best = stop;
		}
	}
	return best;
}

/**
 * The stop a point is inside (a band or a box first, then an outline or a dot), the nearest of
 * several by the scene's snap, the first of two as near; else the nearest of all. One pass keeps
 * the nearest of each, asking whether a stop holds the point only when it is nearer than the
 * nearest that does, and asking of outlines and dots only while no band holds it.
 *
 * In a chart that isolates (`Hover.isolate`) marks cross, and the one drawn last lies on top:
 * of the outlines and dots that hold the point, the last in the order of stops is found, however
 * far its centre. Bands and boxes are found first there too, and the nearest of them.
 */
export function heldStop(hover: Hover, x: number, y: number): HoverStop | undefined {
	const last = hover.isolate === true;
	// The stop that holds the point: by its shape until a band holds it, by a band from then on.
	let holder: HoverStop | undefined;
	let nearest: HoverStop | undefined;
	let inBand = Number.POSITIVE_INFINITY;
	let inShape = Number.POSITIVE_INFINITY;
	let least = Number.POSITIVE_INFINITY;
	for (const stop of hover.stops) {
		const far = farOf(hover.snap, stop, x, y);
		if (far < least) {
			least = far;
			nearest = stop;
		}
		const banded = inBand < Number.POSITIVE_INFINITY;
		if (far < inBand && bandHolds(stop, x, y)) {
			inBand = far;
			holder = stop;
		} else if (!banded && (last || far < inShape) && shapeHolds(stop, x, y)) {
			inShape = far;
			holder = stop;
		}
	}
	return holder ?? nearest;
}

/**
 * The stop a point finds: of the stops it is inside, or of all when it is inside none, the
 * nearest (`heldStop`); nothing for a scene with no stops. Where no stop has anything to hold a
 * point, or stops have only bands and boxes and none can hold it (it is outside them all) or the
 * nearest stop's own band does, that nearest stop is the one found, with no other stop asked
 * whether it holds the point: no stop is nearer, and of two as near it is the first.
 */
export function nearestStop(hover: Hover, x: number, y: number): HoverStop | undefined {
	const search = searchOf(hover);
	if (search.by === "full") return coveredReading(hover.stops, heldStop(hover, x, y), x, y);
	const near = nearestBy(hover, x, y);
	const alone =
		search.by === "near" ||
		near === undefined ||
		!boxHolds(search.within, x, y) ||
		bandHolds(near, x, y);
	return coveredReading(hover.stops, alone ? near : heldStop(hover, x, y), x, y);
}

/**
 * Of a stop's items, the one nearest a point: the value a click there means, never an item that
 * only says what the stop is (`describes`) while the stop has a value. Nothing when the stop has
 * none (a gap). Of two items equally near, the first.
 */
export function nearestItem(
	all: readonly HoverItem[],
	at: { x: number; y: number },
): HoverItem | undefined {
	const values = all.filter((item) => item.describes !== true);
	const items = values.length > 0 ? values : all;
	const hit = itemCovering(items, at.x, at.y);
	if (hit !== undefined) return hit;
	const far = (item: HoverItem) => Math.hypot(item.x - at.x, item.y - at.y);
	const [first, ...rest] = items;
	return first === undefined
		? first
		: rest.reduce((best, item) => (far(item) < far(best) ? item : best), first);
}
