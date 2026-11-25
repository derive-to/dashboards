import { pairKey } from "../data/rows";
import type { Box, HoverItem, HoverStop, Scene, SceneNode } from "../scene/types";
import { INK, MARK, MUTED, SURFACE } from "../theme";
import { dot, dotReach } from "./dot";

// What lights when a pointer finds a stop: the band it names as a soft box, or a hairline down
// the stop's plot and a mark on each value: a ringed dot where the value has none of its own (a
// point along a line), and a ring round the dot it is drawn as (a scatter's dot), so what is lit
// is never the same picture as what was there. These are scene nodes like any other, so every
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

/** The marks to draw over a picture while one of its stops is lit. */
export function litNodes(scene: Pick<Scene, "plot" | "hover">, stop: HoverStop): SceneNode[] {
	if (stop.band !== undefined)
		return [
			{ kind: "rect", part: "guide", ...stop.band, radius: MARK.round, fill: INK, opacity: BAND },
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

/** How far the marks not held fade back toward the surface: a value on them still reads. */
const VEIL = 0.4;

type Stretch = { from: number; to: number };

/** The stretch two stretches share, or nothing where they do not meet. */
function shared(a: Stretch, b: Stretch): Stretch | undefined {
	const from = Math.max(a.from, b.from);
	const to = Math.min(a.to, b.to);
	return to > from ? { from, to } : undefined;
}

/** Every node of some nodes, a group's children in its place. */
const every = (nodes: readonly SceneNode[]): SceneNode[] =>
	nodes.flatMap((node) => (node.kind === "group" ? every(node.children) : [node]));

/** The bars drawn for some of a stop's values: a bar carries the key of its series and its stop. */
function barsOf(nodes: readonly SceneNode[], stop: HoverStop, items: readonly HoverItem[]): Box[] {
	const keys = new Set(items.map((item) => pairKey(item.key, stop.key)));
	return every(nodes).flatMap((node) =>
		node.kind === "rect" && node.part === "bar" && keys.has(node.key ?? "")
			? [{ x: node.x, y: node.y, width: node.width, height: node.height }]
			: [],
	);
}

/**
 * What stays clear while a stop is held: the stop's band; or, where only some of the stop's
 * values are held and each has a bar of its own (one part of a stack, one column of a group),
 * those bars alone, so the parts beside them fade back with the rest.
 */
function clearOf(
	scene: { nodes?: readonly SceneNode[] },
	stop: HoverStop,
	band: Box,
	held: readonly HoverItem[] | undefined,
): Box[] {
	if (held === undefined || held.length === 0 || held.length >= stop.items.length) return [band];
	const bars = barsOf(scene.nodes ?? [], stop, held);
	return bars.length === held.length ? bars : [band];
}

/** How thick the line round a held cell is: as strong as any mark a grid draws on a cell. */
const HELD = 2;

/**
 * A line round a box, inside its edge, its corners turned as a mark's are: what marks the one
 * cell of a grid that is held.
 */
function outline(box: Box): SceneNode {
	const inset = HELD / 2;
	const [left, top] = [box.x + inset, box.y + inset];
	const [right, bottom] = [box.x + box.width - inset, box.y + box.height - inset];
	const r = Math.max(0, Math.min(MARK.round, (right - left) / 2, (bottom - top) / 2));
	const turn = (x: number, y: number) =>
		`A${String(r)} ${String(r)} 0 0 1 ${String(x)} ${String(y)}`;
	const d = [
		`M${String(left + r)} ${String(top)}`,
		`H${String(right - r)}`,
		turn(right, top + r),
		`V${String(bottom - r)}`,
		turn(right - r, bottom),
		`H${String(left + r)}`,
		turn(left, bottom - r),
		`V${String(top + r)}`,
		turn(left + r, top),
		"Z",
	].join("");
	return { kind: "path", part: "guide", d, stroke: INK, strokeWidth: HELD };
}

/** A box left out of a fill drawn clockwise: its outline the other way round, kept inside the fill. */
function hole(box: Box, within: { across: Stretch; down: Stretch }): string {
	const across = shared(within.across, { from: box.x, to: box.x + box.width });
	const down = shared(within.down, { from: box.y, to: box.y + box.height });
	if (across === undefined || down === undefined) return "";
	return `M${String(across.from)} ${String(down.from)}V${String(down.to)}H${String(across.to)}V${String(down.from)}Z`;
}

/**
 * What a picture wears while one of its stops is held (the value a caller is showing what is
 * behind): the marks of every other stop fade back toward the surface, so the held one is the
 * one at full strength. It is the stop's plot with the stop's band left clear, as one shape, so
 * no seam shows; the names and ticks outside the plot keep their strength, and stay readable.
 * Rows lie across the plot and a row's value may stand past the plot's edge (the longest
 * bar's does), so over rows it reaches as far as their bands do. A stop with no band of its
 * own (a point along a line) fades nothing: its mark is lit instead.
 *
 * `held` names which of the stop's values are held, where a stop has several (a stack's parts,
 * a group's columns): given some of them, and a scene with its `nodes`, only their own bars are
 * left clear. Left out, or naming them all, the whole band is.
 *
 * A cell of a grid (a stop with its `cell`) is also drawn round: among a hundred cells that
 * differ by a shade, one a little stronger than its neighbours is not found.
 */
export function heldNodes(
	scene: Pick<Scene, "plot"> & { nodes?: readonly SceneNode[] },
	stop: HoverStop,
	held?: readonly HoverItem[],
): SceneNode[] {
	const { band } = stop;
	if (band === undefined) return [];
	const plot = stop.plot ?? scene.plot;
	const bandEnd = band.x + band.width;
	const rows = band.x <= plot.x && bandEnd >= plot.x + plot.width;
	const right = rows ? bandEnd : plot.x + plot.width;
	const bottom = plot.y + plot.height;
	const within = { across: { from: plot.x, to: right }, down: { from: plot.y, to: bottom } };
	// The plot clockwise, then what is held the other way round, which leaves it out of the fill.
	const all = `M${String(plot.x)} ${String(plot.y)}H${String(right)}V${String(bottom)}H${String(plot.x)}Z`;
	const clear = clearOf(scene, stop, band, held)
		.map((box) => hole(box, within))
		.join("");
	const veil: SceneNode = {
		kind: "path",
		part: "guide",
		d: all + clear,
		fill: SURFACE,
		opacity: VEIL,
	};
	return stop.cell === undefined ? [veil] : [veil, outline(band)];
}
