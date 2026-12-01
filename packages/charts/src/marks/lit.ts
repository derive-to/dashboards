import { pairKey } from "../data/rows";
import { pathRound } from "../scene/markup";
import type { Box, HoverItem, HoverStop, Scene, SceneNode, TextNode } from "../scene/types";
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
//
// A chart whose marks cross says so (`Hover.isolate`), and its stops are read one at a time:
// none of the above picks one ribbon out of twenty that cross it, so the rest fades back under a
// veil and the stop's own marks are drawn again over it (`aloneNodes`).

/** How strong the soft box and the hairline are, and the radius of the dot on a value along a line. */
const BAND = 0.06;
const GUIDE = 0.6;
const DOT = 4;
/** How far the marks not held, or not read alone, fade back toward the surface: a value on them still reads. */
const VEIL = 0.4;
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
const outlinePath = (points: readonly (readonly [number, number])[]) =>
	`${points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${pathRound(x)},${pathRound(y)}`).join("")}Z`;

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
const outlineRing = (points: readonly (readonly [number, number])[]): SceneNode[] =>
	[
		{ paint: SURFACE, width: 3 * RING },
		{ paint: INK, width: RING },
	].map(({ paint, width }) => ({
		kind: "path" as const,
		part: "guide" as const,
		d: outlinePath(points),
		stroke: paint,
		strokeWidth: width,
	}));

/**
 * How far round a value's place what lights it reaches: the dot drawn on a value along a line,
 * or the ring round a value drawn as a dot of its own (`r`).
 */
export const litReach = (r: number | undefined) =>
	r === undefined ? dotReach(DOT) : dotReach(r) + HALO + MARK.hollow / 2;

/**
 * A scene as what lights is worked out from: its plot, what a pointer finds, and its marks where
 * the caller has them. A chart that isolates draws its marks again, so it is handed over whole.
 */
type Lit = Pick<Scene, "plot" | "hover"> & { nodes?: readonly SceneNode[] };

/**
 * Of some nodes, those keyed by one of some keys, each whole. A group not so keyed is kept as
 * the ones of its own that are, so what it is cut to still cuts them and they are as strong.
 */
function keyed(nodes: readonly SceneNode[], keys: ReadonlySet<string>): SceneNode[] {
	return nodes.flatMap((node) => {
		if (node.key !== undefined && keys.has(node.key)) return [node];
		if (node.kind !== "group") return [];
		const children = keyed(node.children, keys);
		return children.length === 0 ? [] : [{ ...node, children }];
	});
}

/** Where a text's run starts and ends across, from its anchor, for the most it may run (`wide`). */
function acrossOf(text: TextNode, wide: number): Stretch {
	if (text.anchor === "end") return { from: text.x - wide, to: text.x };
	if (text.anchor === "middle") return { from: text.x - wide / 2, to: text.x + wide / 2 };
	return { from: text.x, to: text.x + wide };
}

/**
 * Where a text's letters may reach down, from its baseline: a hanging text's hang below it, a
 * middle one's stand half each side, and an alphabetic one's stand above it with their tails
 * below. Each is the most a letter of that size takes, never less.
 */
function downOf(text: TextNode): Stretch {
	if (text.baseline === "hanging") return { from: text.y, to: text.y + text.size };
	if (text.baseline === "middle")
		return { from: text.y - text.size / 2, to: text.y + text.size / 2 };
	return { from: text.y - text.size, to: text.y + text.size / 2 };
}

/**
 * Whether a text surely lies wholly outside a box. No letter is wider than its size, so a text
 * runs at most its size a letter; with no measure of it here, that most is what is taken.
 */
function whollyOutside(text: TextNode, box: Box): boolean {
	const across = acrossOf(text, text.text.length * text.size);
	const down = downOf(text);
	const beside = across.to <= box.x || across.from >= box.x + box.width;
	return beside || down.to <= box.y || down.from >= box.y + box.height;
}

/**
 * Some nodes without the texts that lie wholly outside a box, in groups too; a group left with
 * nothing is left out. A text drawn again where no veil lies under it is drawn twice at full
 * strength, and reads heavier than it is (a slope chart's names, beside its plot).
 */
function withinVeil(nodes: readonly SceneNode[], box: Box): SceneNode[] {
	return nodes.flatMap((node): SceneNode[] => {
		if (node.kind === "text") return whollyOutside(node, box) ? [] : [node];
		if (node.kind !== "group") return [node];
		const children = withinVeil(node.children, box);
		return children.length === 0 ? [] : [{ ...node, children }];
	});
}

/**
 * What a stop of a chart that isolates (`Hover.isolate`) draws, under a pointer and held alike:
 * a veil over its whole plot, and over the veil the scene's own marks keyed by the stop or by a
 * key it names (`HoverStop.alone`), drawn again as they are. Marks cross in such a chart (a
 * chord's ribbons, a slope chart's lines), so no box left clear holds one mark and not its
 * neighbours: the veil has no hole. It is the plot and no more, so the names and ticks outside
 * it keep their strength, and a text of the stop's that lies wholly outside it is not drawn
 * again (`withinVeil`). A stop no mark is keyed by, and a scene handed over without its marks,
 * get the veil alone.
 */
function aloneNodes(scene: Lit, stop: HoverStop): SceneNode[] {
	const plot = stop.plot ?? scene.plot;
	const veil: SceneNode = { kind: "rect", part: "guide", ...plot, fill: SURFACE, opacity: VEIL };
	const own = keyed(scene.nodes ?? [], new Set([stop.key, ...(stop.alone ?? [])]));
	return [veil, ...withinVeil(own, plot)];
}

/**
 * The marks to draw over a picture while one of its stops is lit. In a chart that isolates they
 * are a veil and the stop's own marks again (`aloneNodes`), found among the scene's `nodes`.
 */
export function litNodes(scene: Lit, stop: HoverStop): SceneNode[] {
	if (scene.hover?.isolate === true) return aloneNodes(scene, stop);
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

/** How thick the line round a held cell or day is: as strong as any mark a grid draws on a cell. */
const HELD = 2;

/**
 * A line round a box, inside its edge, its corners turned as a mark's are: what marks the one
 * cell of a grid, or day of a calendar, that is held.
 */
function outline(box: Box): SceneNode {
	const half = HELD / 2;
	const [left, top] = [box.x + half, box.y + half];
	const [right, bottom] = [box.x + box.width - half, box.y + box.height - half];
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
 * A cell of a grid (a stop with its `cell`) and a day of a calendar (a stop that says it is
 * `shaded`) are also drawn round: among a hundred that differ by a shade, one a little stronger
 * than its neighbours is not found.
 *
 * In a chart that isolates (`Hover.isolate`), a held stop is drawn as one under a pointer is,
 * band or no band: the veil over the whole plot and the stop's own marks again over it
 * (`aloneNodes`), whichever of its values are held. That is all of it, so a renderer draws this
 * or `litNodes` for such a stop, never one over the other.
 */
export function heldNodes(scene: Lit, stop: HoverStop, held?: readonly HoverItem[]): SceneNode[] {
	if (scene.hover?.isolate === true) return aloneNodes(scene, stop);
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
	return stop.cell === undefined && stop.shaded !== true ? [veil] : [veil, outline(band)];
}
