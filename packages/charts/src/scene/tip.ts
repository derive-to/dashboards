import { litReach } from "../marks/lit";
import type { Box, Hover, HoverStop } from "./types";

// Where a lit stop's tooltip goes. A tooltip is about what its stop lights (a bar, a cell, a dot,
// a ribbon), so it is placed beside that, a margin clear of it, on whichever side the chart's box
// has room and is nearest: to its right or left, over it or under it; where none of the four is
// clear, the nearest clear place anywhere in the box, else the place that covers least of it (a
// cell that is most of the box). A ranked bar's tooltip follows the pointer along its row, past
// the reach of every row it lies over, else over or under its row. Plain functions over the
// scene's data and the tooltip's measured size: the overlay that draws a tooltip places it by
// them, and the gallery page carries `tipPlace` and what it calls as source, every one a
// function declaration that names no import.

/** A shape a tooltip keeps clear of: the points round its edge, in order. */
export type Ink = readonly (readonly [number, number])[];

/** A row of ranked bars: its band, and how far right its marks and words reach. */
type Reach = { top: number; bottom: number; end: number };

/**
 * Where a tooltip is pinned: a point, what the stop lights, which the tooltip keeps clear of, and
 * for a ranked bar the row it belongs to and every row's reach, which it must not cover.
 */
export type Anchor = {
	x: number;
	y: number;
	ink?: readonly Ink[];
	row?: { top: number; bottom: number };
	rows?: readonly Reach[];
};

type Extent = { width: number; height: number };
type Place = { left: number; top: number };
type Edges = { left: number; right: number; top: number; bottom: number };

/** The room left between a tooltip and the ink it is about, in pixels. */
export const CLEAR = 12;
/** The room between a ranked bar's pointer, or its row's reach, and the tooltip beside it. */
export const GAP = 20;
/** The room between a row and the tooltip over or under it. */
export const UNDER = 10;
/** The least a tooltip that stands outside its box keeps from the edge of the window. */
export const EDGE = 8;

/** A box as the shape of its four corners. */
const cornersOf = (box: Box): Ink => [
	[box.x, box.y],
	[box.x + box.width, box.y],
	[box.x + box.width, box.y + box.height],
	[box.x, box.y + box.height],
];

/** The square round a place that a lit dot of a reach fills. */
const squareOf = (x: number, y: number, reach: number): Ink =>
	cornersOf({ x: x - reach, y: y - reach, width: 2 * reach, height: 2 * reach });

/**
 * What a stop lights, as shapes: its mark, else its outline, else its band, each with the boxes
 * that are its own (a node's label); else a dot on each value. A value's own bar (a column, a part
 * of a stack, a cell) is ink too, lit or not, and stands for its band when every value has one.
 */
export function inkOf(stop: HoverStop): Ink[] {
	const bars = stop.items.flatMap((item) =>
		item.bounds === undefined ? [] : [cornersOf(item.bounds)],
	);
	const boxes = (stop.boxes ?? []).map((box) => cornersOf(box));
	// A band whose every value has a bar of its own (a column, a bin) is lit, faint, round room
	// those bars leave free: the bars are the ink.
	const barred = bars.length > 0 && bars.length === stop.items.length;
	const lit = stop.mark ?? (barred ? undefined : stop.band);
	if (stop.outline !== undefined && stop.mark === undefined)
		return [stop.outline, ...boxes, ...bars];
	if (lit !== undefined) return [cornersOf(lit), ...boxes, ...bars];
	if (barred) return [...bars, ...boxes];
	const dots = stop.items.map((item) => squareOf(item.x, item.y, litReach(item.r)));
	const own = stop.r === undefined ? [] : [squareOf(stop.x, stop.y, stop.r)];
	return [...dots, ...own, ...bars];
}

/** Each row's band and reach, as the scene's stops carry them. */
const rowReaches = (hover: Hover): Reach[] =>
	hover.stops.flatMap(({ band, end }) =>
		band === undefined || end === undefined
			? []
			: [{ top: band.y, bottom: band.y + band.height, end }],
	);

/**
 * Where a stop's tooltip is anchored. A ranked bar's is at the pointer on its row (past the
 * row's reach for the keyboard), placed clear of every row's reach; any other's is level with
 * its values, beside what the stop lights.
 */
export function anchorOf(hover: Hover, stop: HoverStop, pointer?: { x: number }): Anchor {
	const ys = stop.items.map((item) => item.y);
	const y = ys.length === 0 ? stop.y : (Math.min(...ys) + Math.max(...ys)) / 2;
	if (hover.snap !== "y" || stop.band === undefined) return { x: stop.x, y, ink: inkOf(stop) };
	const { band } = stop;
	const row = { top: band.y, bottom: band.y + band.height };
	return pointed({ x: stop.end ?? stop.x, y, row, rows: rowReaches(hover) }, pointer);
}

/** A ranked bar's anchor moved along its row to the pointer, when there is one; any other's as it is. */
function pointed(anchor: Anchor, pointer: { x: number } | undefined): Anchor {
	return anchor.row === undefined || pointer === undefined ? anchor : { ...anchor, x: pointer.x };
}

/** A number kept between two ends; the low end wins when they cross. */
function within(value: number, low: number, high: number) {
	return Math.max(low, Math.min(value, high));
}

/**
 * The part of a shape on one side of a line across an axis, as its points: those on the side
 * kept, and a point where the shape's edge crosses the line.
 */
function clipOnce(points: Ink, axis: 0 | 1, bound: number, side: number) {
	const other = axis === 0 ? 1 : 0;
	const kept: (readonly [number, number])[] = [];
	let last = points.at(-1);
	for (const point of points) {
		const inside = (point[axis] - bound) * side >= 0;
		if (last !== undefined && inside !== (last[axis] - bound) * side >= 0) {
			const t = (bound - last[axis]) / (point[axis] - last[axis]);
			const across = last[other] + t * (point[other] - last[other]);
			kept.push(axis === 0 ? [bound, across] : [across, bound]);
		}
		if (inside) kept.push(point);
		last = point;
	}
	return kept;
}

/** The part of a shape inside some edges, as its points round them: one edge at a time. */
function clipTo(shape: Ink, edges: Edges) {
	const left = clipOnce(shape, 0, edges.left, 1);
	const right = clipOnce(left, 0, edges.right, -1);
	return clipOnce(clipOnce(right, 1, edges.top, 1), 1, edges.bottom, -1);
}

/** How much area some points round a shape enclose. */
function areaOf(points: Ink) {
	let twice = 0;
	let last = points.at(-1);
	for (const point of points) {
		if (last !== undefined) twice += last[0] * point[1] - point[0] * last[1];
		last = point;
	}
	return Math.abs(twice) / 2;
}

/** How much of the ink a box covers. */
function coverOf(ink: readonly Ink[], box: Edges) {
	let area = 0;
	for (const shape of ink) area += areaOf(clipTo(shape, box));
	return area;
}

/** How far the ink inside some edges reaches along an axis, low and high; none when none is. */
function reachOf(ink: readonly Ink[], axis: 0 | 1, edges: Edges) {
	let low = Number.POSITIVE_INFINITY;
	let high = Number.NEGATIVE_INFINITY;
	for (const shape of ink)
		for (const point of clipTo(shape, edges)) {
			low = Math.min(low, point[axis]);
			high = Math.max(high, point[axis]);
		}
	return low > high ? undefined : { low, high };
}

/**
 * A tooltip's place on one side of the anchor's ink, `CLEAR` past how far the ink reaches in the
 * strip the tooltip takes: to the right or left level with the anchor, over or under it centred
 * on it.
 */
function sideOf(side: number, anchor: Anchor, tip: Extent, box: Extent) {
	const ink = anchor.ink ?? [];
	const far = 1e9;
	if (side < 2) {
		const top = within(anchor.y - tip.height / 2, 0, box.height - tip.height);
		const strip = { left: -far, right: far, top: top - CLEAR, bottom: top + tip.height + CLEAR };
		const reach = reachOf(ink, 0, strip) ?? { low: anchor.x, high: anchor.x };
		return { left: side === 0 ? reach.high + CLEAR : reach.low - CLEAR - tip.width, top };
	}
	const left = within(anchor.x - tip.width / 2, 0, box.width - tip.width);
	const strip = { left: left - CLEAR, right: left + tip.width + CLEAR, top: -far, bottom: far };
	const reach = reachOf(ink, 1, strip) ?? { low: anchor.y, high: anchor.y };
	return { left, top: side === 2 ? reach.low - CLEAR - tip.height : reach.high + CLEAR };
}

/** How far a tooltip's box is from a point: nothing when the box holds it. */
function farFrom(place: Place, tip: Extent, x: number, y: number) {
	const across = Math.max(0, place.left - x, x - place.left - tip.width);
	const down = Math.max(0, place.top - y, y - place.top - tip.height);
	return Math.hypot(across, down);
}

/**
 * A tooltip at a place: how much of the anchor's ink it covers with `CLEAR` round it (none for
 * a sliver of no width, a shape's edge met exactly, which rounding leaves), and how far it is
 * from the anchor.
 */
function judged(place: Place, anchor: Anchor, tip: Extent) {
	const { left, top } = place;
	const edges = {
		left: left - CLEAR,
		right: left + tip.width + CLEAR,
		top: top - CLEAR,
		bottom: top + tip.height + CLEAR,
	};
	const covered = coverOf(anchor.ink ?? [], edges);
	return {
		left,
		top,
		cover: covered < 1e-6 ? 0 : covered,
		far: farFrom(place, tip, anchor.x, anchor.y),
	};
}

/** Of two judged places, the one covering less of the ink, else the nearer; the first on a tie. */
function better<T extends { cover: number; far: number }>(one: T, other: T): T {
	return other.cover < one.cover || (other.cover === one.cover && other.far < one.far)
		? other
		: one;
}

/** A tooltip on one side of the anchor's ink (`sideOf`), kept inside the box, judged. */
function tryOf(side: number, anchor: Anchor, tip: Extent, box: Extent) {
	const wanted = sideOf(side, anchor, tip, box);
	const left = within(wanted.left, 0, box.width - tip.width);
	const top = within(wanted.top, 0, box.height - tip.height);
	return judged({ left, top }, anchor, tip);
}

/** The places along one way of the box a tooltip may start at: every 8 pixels, and its far end. */
function stepsTo(end: number) {
	const steps: number[] = [];
	for (let at = 0; at < end; at += 8) steps.push(at);
	steps.push(Math.max(0, end));
	return steps;
}

/**
 * The better of a place found and another: a place no nearer than a clear one found is not
 * judged at all, so a search that has found a clear place near the anchor stays cheap.
 */
function tryAt(found: ReturnType<typeof judged>, place: Place, anchor: Anchor, tip: Extent) {
	if (found.cover === 0 && farFrom(place, tip, anchor.x, anchor.y) >= found.far) return found;
	return better(found, judged(place, anchor, tip));
}

/**
 * Every place in the box, 8 pixels apart: the nearest the anchor that is clear of its ink, else
 * the one that covers least of it. Searched only when no side of the ink is clear (a node with
 * its name beside it, low in a short chart), so a clear place off the four sides is found.
 */
function searched(anchor: Anchor, tip: Extent, box: Extent, best: ReturnType<typeof judged>) {
	let found = best;
	for (const left of stepsTo(box.width - tip.width))
		for (const top of stepsTo(box.height - tip.height))
			found = tryAt(found, { left, top }, anchor, tip);
	return found;
}

/**
 * What a tooltip keeps clear of: what its stop lights, and the anchor itself, a pixel across,
 * which a stop that lights nothing of its own, or a mark of no height (a column of zero), has
 * all the same.
 */
function inkedOf(anchor: Anchor): Anchor {
	const { x, y } = anchor;
	const dot: Ink = [
		[x - 0.5, y - 0.5],
		[x + 0.5, y - 0.5],
		[x + 0.5, y + 0.5],
		[x - 0.5, y + 0.5],
	];
	return { ...anchor, ink: [...(anchor.ink ?? []), dot] };
}

/**
 * Beside what the stop lights, inside the box: of the places right of it, left of it, over it
 * and under it, the nearest the anchor that leaves `CLEAR` round the ink (a column's to its side,
 * a wide cell's over it, a ribbon's over or under it where it is), ties in that order. Where
 * none does, the nearest place anywhere in the box that does, else the one that covers least.
 */
function besideInk(anchor: Anchor, tip: Extent, box: Extent) {
	const inked = inkedOf(anchor);
	let best = tryOf(0, inked, tip, box);
	for (let side = 1; side < 4; side += 1) best = better(best, tryOf(side, inked, tip, box));
	const found = best.cover === 0 ? best : searched(inked, tip, box, best);
	return { left: found.left, top: found.top };
}

/** The tops a tooltip on a row's line may take: centred on it, hanging from it, standing on it. */
function linesOf(anchor: Anchor, row: { top: number; bottom: number }, tip: Extent) {
	return [anchor.y - tip.height / 2, row.top, row.bottom - tip.height];
}

/**
 * On the row's own line, clear of the pointer and the reach of every row it lies over;
 * null when the box has no room there. Centred on the row first; else hanging down from
 * it or standing up on it, whichever passes the shorter bars beside it.
 */
function onLine(anchor: Anchor, row: { top: number; bottom: number }, tip: Extent, box: Extent) {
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

/**
 * Over the row, or under it when there is no room over it; centred on the anchor. A tooltip
 * with room for neither, kept inside the box, covers less of its row from the side it is nearer.
 */
function offRow(row: { top: number; bottom: number }, anchor: Anchor, tip: Extent, box: Extent) {
	const left = anchor.x - tip.width / 2;
	const over = row.top - UNDER - tip.height;
	const under = row.bottom + UNDER;
	if (over >= 0) return { left, top: over };
	if (under + tip.height <= box.height) return { left, top: under };
	// Each side's tooltip, pushed back inside the box, and how far it lies over the row.
	const overlap = (top: number) =>
		Math.max(0, Math.min(row.bottom, top + tip.height) - Math.max(row.top, top));
	const low = box.height - tip.height;
	return { left, top: overlap(0) <= overlap(low) ? 0 : low };
}

/**
 * The tooltip's top-left corner: beside what its stop lights, or for a ranked bar on or off its
 * row; never outside the chart's box.
 */
export function tipPlace(anchor: Anchor, tip: Extent, box: Extent): Place {
	const { row } = anchor;
	const wanted =
		row === undefined
			? besideInk(anchor, tip, box)
			: (onLine(anchor, row, tip, box) ?? offRow(row, anchor, tip, box));
	return {
		left: within(wanted.left, 0, box.width - tip.width),
		top: within(wanted.top, 0, box.height - tip.height),
	};
}

/**
 * Where a tooltip stands when its box is too short to hold it, as the small chart beside a
 * headline number is: outside the box, so it covers none of the picture. Over the box, or
 * under it when the window has no room over it and has room under; centred on its anchor, and
 * kept inside the window sideways. `room` is how far each edge of the box is from the same
 * edge of the window. The corner is said from the box's own, as `tipPlace` says it.
 */
export function tipOutside(anchor: Anchor, tip: Extent, box: Extent, room: Edges): Place {
	const over = -(tip.height + UNDER);
	const under = box.height + UNDER;
	const fitsOver = room.top + over >= EDGE;
	const fitsUnder = room.bottom - UNDER - tip.height >= EDGE;
	return {
		left: within(
			anchor.x - tip.width / 2,
			EDGE - room.left,
			box.width + room.right - EDGE - tip.width,
		),
		top: fitsOver || !fitsUnder ? over : under,
	};
}

/** What the gallery page carries of this file as source, in an order that defines each before use. */
export const TIP_SOURCE = [
	pointed,
	within,
	clipOnce,
	clipTo,
	areaOf,
	coverOf,
	reachOf,
	sideOf,
	farFrom,
	judged,
	better,
	tryOf,
	stepsTo,
	tryAt,
	searched,
	inkedOf,
	besideInk,
	linesOf,
	onLine,
	offRow,
	tipPlace,
];
