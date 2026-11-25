import { pathRound } from "../scene/markup";
import type { Box, HoverStop, Scene, SceneNode } from "../scene/types";
import { INK, MARK, MUTED, SURFACE } from "../theme";
import { dot, dotReach, ringAround } from "./dot";

// What lights when a pointer finds a stop. A mark of area of its own (a cell, a segment, a node's
// bar, a ribbon) is ringed, as a dot is: a ring of ink at its edge with the surface beside it,
// so one of the two stands at least 4:1 from whatever fill or surface it lies on, in either
// theme, and the lit mark is told from its unlit self at a glance. A row's band (a bar's, a
// column's) is a soft box over the row, its name and value with it. Else a hairline down the
// stop's plot and a mark on each value: a ringed dot where the value has none of its own (a
// point along a line), and a ring round the dot it is drawn as (a scatter's dot), so what is lit
// is never the same picture as what was there. These are scene nodes like any other, so every
// renderer lights a stop the same way and none types its own.

/** How strong the soft box and the hairline are, and the radius of the dot on a value along a line. */
const BAND = 0.06;
const GUIDE = 0.6;
const DOT = 4;
/** The surface left between a dot's own ring and the ring that lights it. */
const HALO = 2;
/** How wide the ring of ink that lights a mark of area is, and the surface beside it. */
const RING = 2;

/** The hairline down a stop's plot: for stops along x, and for a stop that names its own plot. */
function guide(scene: Pick<Scene, "plot" | "hover">, stop: HoverStop): SceneNode[] {
	if (scene.hover?.snap !== "x" && stop.plot === undefined) return [];
	const plot = stop.plot ?? scene.plot;
	// Half a pixel off the whole puts a one-pixel rule on one row of pixels, crisp.
	const x = Math.round(stop.x) + 0.5;
	return [
		{
			kind: "line",
			part: "guide",
			x1: x,
			x2: x,
			y1: plot.y,
			y2: plot.y + plot.height,
			stroke: MUTED,
			opacity: GUIDE,
		},
	];
}

/** A stop's items, one for each place: several values of one mark (a dot's x, y and size) light it once. */
const placesOf = (stop: HoverStop) =>
	stop.items.filter(
		(item, i) => stop.items.findIndex((one) => one.x === item.x && one.y === item.y) === i,
	);

/** An outline as a closed path through its points. */
const outlinePath = (outline: readonly (readonly [number, number])[]) =>
	`${outline.map(([x, y], i) => `${i === 0 ? "M" : "L"}${pathRound(x)},${pathRound(y)}`).join("")}Z`;

/** A box drawn in from its edge by some pixels, never below nothing. */
const inset = (box: Box, by: number): Box => ({
	x: box.x + by,
	y: box.y + by,
	width: Math.max(0, box.width - 2 * by),
	height: Math.max(0, box.height - 2 * by),
});

/** A ring of one paint `RING` wide, its middle `at` pixels inside a box's edge (outside it, below zero). */
const ringIn = (box: Box, at: { paint: string; by: number }): SceneNode => ({
	kind: "rect",
	part: "guide",
	...inset(box, at.by),
	radius: Math.max(0, MARK.round - at.by),
	fill: "none",
	stroke: at.paint,
	strokeWidth: RING,
});

/** The least a mark is across, for a ring inside it: both rings each side, and its own fill between. */
const RINGED_IN = 6 * RING;

/**
 * The ring that lights a box of a mark: ink along the inside of its edge, then the surface inside
 * that, each `RING` wide, within the mark, so it never runs onto a neighbour. A mark too thin to
 * hold both and still show its own fill (a node's bar, a sliver of a segment) is ringed in ink
 * just outside its edge instead, on the gap of the surface that parts it from its neighbours.
 */
function markRing(mark: Box): SceneNode[] {
	if (Math.min(mark.width, mark.height) < RINGED_IN)
		return [ringIn(mark, { paint: INK, by: -RING / 2 })];
	return [
		ringIn(mark, { paint: INK, by: RING / 2 }),
		ringIn(mark, { paint: SURFACE, by: (3 * RING) / 2 }),
	];
}

/** The ring that lights an outline (a ribbon): ink along it, on a ring of the surface twice as wide each side. */
const outlineRing = (outline: readonly (readonly [number, number])[]): SceneNode[] =>
	[
		{ paint: SURFACE, width: 3 * RING },
		{ paint: INK, width: RING },
	].map(({ paint, width }) => ({
		kind: "path" as const,
		part: "guide" as const,
		d: outlinePath(outline),
		stroke: paint,
		strokeWidth: width,
	}));

/** The marks to draw over a picture while one of its stops is lit. */
export function litNodes(scene: Pick<Scene, "plot" | "hover">, stop: HoverStop): SceneNode[] {
	if (stop.mark !== undefined) return markRing(stop.mark);
	if (stop.outline !== undefined) return outlineRing(stop.outline);
	if (stop.band !== undefined)
		return [stop.band, ...(stop.boxes ?? [])].map((box) => ({
			kind: "rect" as const,
			part: "guide" as const,
			...box,
			radius: MARK.round,
			fill: INK,
			opacity: BAND,
		}));
	return [
		...guide(scene, stop),
		...placesOf(stop).flatMap((item) => {
			const at = { x: item.x, y: item.y, color: item.color };
			// A value drawn as a dot of its own is ringed whole, a bubble too, and drawn again over
			// the ring at full strength; a value along a line gets the dot it does not have.
			return item.r === undefined
				? [dot({ ...at, r: DOT, part: "dot", key: item.key })]
				: [
						dot({
							...at,
							r: ringAround(dotReach(item.r) + HALO + MARK.hollow / 2),
							hollow: true,
							part: "guide",
						}),
						dot({ ...at, r: item.r, part: "dot", key: item.key }),
					];
		}),
	];
}

/** How far the marks not held fade back toward the surface: a value on them still reads. */
const VEIL = 0.4;

/** The stretch two stretches share, or nothing where they do not meet. */
function shared(a: { from: number; to: number }, b: { from: number; to: number }) {
	const from = Math.max(a.from, b.from);
	const to = Math.min(a.to, b.to);
	return to > from ? { from, to } : undefined;
}

/**
 * What a picture wears while one of its stops is held (the value a caller is showing what is
 * behind): the marks of every other stop fade back toward the surface, so the held one is the
 * one at full strength. It is the stop's plot with the stop's band left clear, as one shape, so
 * no seam shows; the names and ticks outside the plot keep their strength, and stay readable.
 * Rows lie across the plot and a row's value may stand past the plot's edge (the longest
 * bar's does), so over rows it reaches as far as their bands do. A stop with no band of its
 * own (a point along a line) fades nothing: its mark is lit instead.
 */
export function heldNodes(scene: Pick<Scene, "plot">, stop: HoverStop): SceneNode[] {
	const { band } = stop;
	if (band === undefined) return [];
	const plot = stop.plot ?? scene.plot;
	const bandEnd = band.x + band.width;
	const rows = band.x <= plot.x && bandEnd >= plot.x + plot.width;
	const right = rows ? bandEnd : plot.x + plot.width;
	const bottom = plot.y + plot.height;
	const across = shared({ from: plot.x, to: right }, { from: band.x, to: bandEnd });
	const down = shared({ from: plot.y, to: bottom }, { from: band.y, to: band.y + band.height });
	// The plot clockwise, then the band the other way round, which leaves it out of the fill.
	const all = `M${String(plot.x)} ${String(plot.y)}H${String(right)}V${String(bottom)}H${String(plot.x)}Z`;
	const clear =
		across === undefined || down === undefined
			? ""
			: `M${String(across.from)} ${String(down.from)}V${String(down.to)}H${String(across.to)}V${String(down.from)}Z`;
	return [{ kind: "path", part: "guide", d: all + clear, fill: SURFACE, opacity: VEIL }];
}
