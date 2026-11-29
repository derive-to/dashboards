import { pathRound } from "../scene/markup";

// The two shapes a ring is drawn with: a piece of the ring, and a ribbon between two pieces. A
// scene has no transforms and its paths are moves, lines and curves, so both are written in the
// picture's own coordinates with each arc cut into curves short enough to keep to its circle.
// Angles are in radians, clockwise from twelve o'clock. A chord, a loom and a progress ring draw
// with these, and what a pointer finds them inside is made here too, from the same points.

/** A place in the picture. */
export type Point = readonly [x: number, y: number];

/** A circle's centre. */
type Centre = { cx: number; cy: number };

/** A piece of a ring: between two radii about a centre, from one angle clockwise to another. */
export type RingPiece = Centre & { inner: number; outer: number; from: number; to: number };

/** One end of a ribbon: an arc of a circle, from one angle clockwise to another. */
export type RingEnd = Centre & { radius: number; from: number; to: number };

/**
 * How a ribbon's two edges run between its ends: bent through the middle of the one ring both
 * ends are on, or level across the gap between two rings set side by side.
 */
export type RibbonWay = "through" | "across";

/**
 * How far a curve's control points may stand outside the circle it draws: a quarter of a pixel,
 * so the box of the points a path names is the box of what it draws, to within the half pixel a
 * picture's edge allows.
 */
const STRAY = 0.25;

/** How many straight pieces an edge of a ribbon's outline takes: it strays from its curve by less than a quarter of a pixel at any size a ring is drawn. */
const PIECES = 24;

/** How far along the way to its ring's centre an edge's control point stands: a curve drawn through the centre once. */
const PULL = 2 / 3;

/** The point at an angle on a circle. */
export const pointOn = (at: Centre, radius: number, angle: number): Point => [
	at.cx + radius * Math.sin(angle),
	at.cy - radius * Math.cos(angle),
];

/** The widest turn one curve takes at a radius and keeps its control points `STRAY` from the circle. */
function turnAt(radius: number): number {
	const reach = Math.sqrt((1 + STRAY / Math.max(radius, STRAY)) ** 2 - 1);
	return Math.min(Math.PI / 2, 4 * Math.atan((3 * reach) / 4));
}

/** A curve from where the one before it ended: its two control points and its end. */
type Curve = readonly [Point, Point, Point];

/** An arc of a circle from one angle to another, either way round, as curves that keep to it. */
function arcCurves(at: Centre, radius: number, from: number, to: number): Curve[] {
	const count = Math.max(1, Math.ceil(Math.abs(to - from) / turnAt(radius)));
	const step = (to - from) / count;
	const reach = (4 / 3) * Math.tan(step / 4) * radius;
	return Array.from({ length: count }, (_v, i): Curve => {
		const a = from + i * step;
		const b = a + step;
		const [ax, ay] = pointOn(at, radius, a);
		const [bx, by] = pointOn(at, radius, b);
		return [
			[ax + reach * Math.cos(a), ay + reach * Math.sin(a)],
			[bx - reach * Math.cos(b), by - reach * Math.sin(b)],
			[bx, by],
		];
	});
}

/** A point as a path writes it. */
const written = ([x, y]: Point) => `${pathRound(x)},${pathRound(y)}`;

/** Some curves as a path writes them, one after another. */
const curved = (curves: readonly Curve[]) =>
	curves.map(([a, b, end]) => `C${written(a)} ${written(b)} ${written(end)}`).join("");

/**
 * A piece of a ring as a closed path: along its outer edge from its first angle to its last,
 * straight in to its inner edge, and back along that. Its ends are flat, so its turn is exactly
 * the turn it is given. A whole turn is a whole ring.
 */
export function arcPath(piece: RingPiece): string {
	const start = pointOn(piece, piece.outer, piece.from);
	const turn = pointOn(piece, piece.inner, piece.to);
	const outer = arcCurves(piece, piece.outer, piece.from, piece.to);
	const inner = arcCurves(piece, piece.inner, piece.to, piece.from);
	return `M${written(start)}${curved(outer)}L${written(turn)}${curved(inner)}Z`;
}

/** The widest turn one straight piece of an outline takes at a radius and strays `STRAY` from the circle. */
const facetAt = (radius: number) =>
	Math.min(Math.PI / 4, Math.sqrt((8 * STRAY) / Math.max(radius, STRAY)));

/** The points along an arc from one angle to another, its two ends among them. */
function arcPoints(at: Centre, radius: number, from: number, to: number): Point[] {
	const count = Math.max(1, Math.ceil(Math.abs(to - from) / facetAt(radius)));
	return Array.from({ length: count + 1 }, (_v, i) =>
		pointOn(at, radius, from + ((to - from) * i) / count),
	);
}

/** A piece of a ring as the points round its edge: what a pointer finds it inside. */
export const arcOutline = (piece: RingPiece): Point[] => [
	...arcPoints(piece, piece.outer, piece.from, piece.to),
	...arcPoints(piece, piece.inner, piece.to, piece.from),
];

/** The point a share of the way from one point to another. */
const toward = (from: Point, to: Point, share: number): Point => [
	from[0] + (to[0] - from[0]) * share,
	from[1] + (to[1] - from[1]) * share,
];

/**
 * One edge of a ribbon, from a corner of one end to a corner of the other. Through one ring it
 * leaves each end straight for the ring's centre, so every ribbon bends through the middle and
 * meets its piece square. Across the gap between two rings it leaves each end level and turns
 * halfway, so a ribbon between two ends at one height runs straight.
 */
function edgeOf(from: Point, to: Point, at: { from: Centre; to: Centre; way: RibbonWay }): Curve {
	if (at.way === "through")
		return [
			toward(from, [at.from.cx, at.from.cy], PULL),
			toward(to, [at.to.cx, at.to.cy], PULL),
			to,
		];
	const middle = (from[0] + to[0]) / 2;
	return [[middle, from[1]], [middle, to[1]], to];
}

/** A ribbon's four corners and its two edges: from its source's last corner to its target's first, and back. */
function ribbonOf(source: RingEnd, target: RingEnd, way: RibbonWay) {
	const corner = (end: RingEnd, angle: number) => pointOn(end, end.radius, angle);
	const start = corner(source, source.from);
	const leaves = corner(source, source.to);
	const reaches = corner(target, target.from);
	const turns = corner(target, target.to);
	return {
		start,
		leaves,
		turns,
		out: edgeOf(leaves, reaches, { from: source, to: target, way }),
		back: edgeOf(turns, start, { from: target, to: source, way }),
	};
}

/**
 * A ribbon between two pieces as a closed path: along its source's arc, a smooth edge to its
 * target, along the target's arc, and a smooth edge back. Each end is an arc of its own circle
 * and radius, so an end may touch its ring or stop short of it.
 */
export function ribbonPath(source: RingEnd, target: RingEnd, way: RibbonWay = "through"): string {
	const ribbon = ribbonOf(source, target, way);
	const sourceArc = arcCurves(source, source.radius, source.from, source.to);
	const targetArc = arcCurves(target, target.radius, target.from, target.to);
	return `M${written(ribbon.start)}${curved([...sourceArc, ribbon.out, ...targetArc, ribbon.back])}Z`;
}

/** The points along a curve from a point, after its start: where a share `t` along it stands. */
function curvePoints(from: Point, [a, b, to]: Curve): Point[] {
	return Array.from({ length: PIECES }, (_v, i) => {
		const t = (i + 1) / PIECES;
		const s = 1 - t;
		const weights = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t] as const;
		return [
			weights[0] * from[0] + weights[1] * a[0] + weights[2] * b[0] + weights[3] * to[0],
			weights[0] * from[1] + weights[1] * a[1] + weights[2] * b[1] + weights[3] * to[1],
		];
	});
}

/** The middle of a ribbon's run: halfway between the middles of its two edges, where its value is said to be. */
export function ribbonMiddle(
	source: RingEnd,
	target: RingEnd,
	way: RibbonWay = "through",
): Point {
	const ribbon = ribbonOf(source, target, way);
	const [ax, ay] = curvePoints(ribbon.leaves, ribbon.out)[PIECES / 2 - 1] ?? ribbon.leaves;
	const [bx, by] = curvePoints(ribbon.turns, ribbon.back)[PIECES / 2 - 1] ?? ribbon.turns;
	return [(ax + bx) / 2, (ay + by) / 2];
}

/** A ribbon as the points round its edge, on the curves its path draws: what a pointer finds it inside, and what lights. */
export function ribbonOutline(
	source: RingEnd,
	target: RingEnd,
	way: RibbonWay = "through",
): Point[] {
	const ribbon = ribbonOf(source, target, way);
	return [
		...arcPoints(source, source.radius, source.from, source.to),
		...curvePoints(ribbon.leaves, ribbon.out),
		...arcPoints(target, target.radius, target.from, target.to).slice(1),
		...curvePoints(ribbon.turns, ribbon.back).slice(0, -1),
	];
}
