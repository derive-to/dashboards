import { pathRound } from "../scene/markup";
import type { HoverStop, Scene, SceneNode } from "../scene/types";
import { INK, MARK, MUTED } from "../theme";
import { dot, dotReach } from "./dot";

// What lights when a pointer finds a stop: the band it names as a soft box, the outline it names
// (a ribbon) as a soft fill, or a hairline down the stop's plot and a mark on each value: a
// ringed dot where the value has none of its own (a point along a line), and a ring round the
// dot it is drawn as (a scatter's dot), so what is lit is never the same picture as what was
// there. These are scene nodes like any other, so every
// renderer lights a stop the same way and none types its own.

/** How strong the soft box and the hairline are, and the radius of the dot on a value along a line. */
const BAND = 0.06;
const GUIDE = 0.6;
const DOT = 4;
/** The surface left between a dot's own ring and the ring that lights it. */
const HALO = 2;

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

/** The marks to draw over a picture while one of its stops is lit. */
export function litNodes(scene: Pick<Scene, "plot" | "hover">, stop: HoverStop): SceneNode[] {
	if (stop.band !== undefined)
		return [stop.band, ...(stop.boxes ?? [])].map((box) => ({
			kind: "rect" as const,
			part: "guide" as const,
			...box,
			radius: MARK.round,
			fill: INK,
			opacity: BAND,
		}));
	if (stop.outline !== undefined)
		return [
			{ kind: "path", part: "guide", d: outlinePath(stop.outline), fill: INK, opacity: BAND },
		];
	return [
		...guide(scene, stop),
		...placesOf(stop).flatMap((item) => {
			const at = { x: item.x, y: item.y, color: item.color };
			// A value drawn as a dot of its own is ringed whole, a bubble too, and drawn again over
			// the ring at full strength; a value along a line gets the dot it does not have.
			return item.r === undefined
				? [dot({ ...at, r: DOT, part: "dot", key: item.key })]
				: [
						dot({ ...at, r: dotReach(item.r) + HALO, hollow: true, part: "guide" }),
						dot({ ...at, r: item.r, part: "dot", key: item.key }),
					];
		}),
	];
}
