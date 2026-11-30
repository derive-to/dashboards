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
 * How far a curve's control points may stand outside the circle it draws: a quarter of a pixel,
 * so the box of the points a path names is the box of what it draws, to within the half pixel a
 * picture's edge allows.
 */
const STRAY = 0.25;

/** How many straight pieces an edge of a ribbon's outline takes: it strays from its curve by less than a quarter of a pixel at any size a ring is drawn. */
const PIECES = 24;

/** How far along the way to its ring's middle an edge's control point stands: a curve that bends through the middle once. */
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

/** How many curves an arc of a circle is written with, from one angle to another. */
const curvesIn = (radius: number, from: number, to: number) =>
	Math.max(1, Math.ceil(Math.abs(to - from) / turnAt(radius)));

/** An arc of a circle from one angle to another, either way round, as curves that keep to it. */
function arcCurves(at: Centre, radius: number, from: number, to: number): Curve[] {
	const count = curvesIn(radius, from, to);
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
 * One edge of a ribbon, from a corner of one end to a corner of the other. It leaves each end
 * straight for that end's own ring's middle, so it meets its piece square and bends through the
 * middle: through one ring's middle on a chord, and between the two halves' middles on a loom,
 * where an edge between two ends at one height dips toward the middle and back.
 */
const edgeOf = (from: Point, to: Point, at: { from: Centre; to: Centre }): Curve => [
	toward(from, [at.from.cx, at.from.cy], PULL),
	toward(to, [at.to.cx, at.to.cy], PULL),
	to,
];

/** A ribbon's four corners and its two edges: from its source's last corner to its target's first, and back. */
function ribbonOf(source: RingEnd, target: RingEnd) {
	const corner = (end: RingEnd, angle: number) => pointOn(end, end.radius, angle);
	const start = corner(source, source.from);
	const leaves = corner(source, source.to);
	const reaches = corner(target, target.from);
	const turns = corner(target, target.to);
	return {
		start,
		leaves,
		turns,
		out: edgeOf(leaves, reaches, { from: source, to: target }),
		back: edgeOf(turns, start, { from: target, to: source }),
	};
}

/**
 * A ribbon between two pieces as a closed path: along its source's arc, a smooth edge to its
 * target, along the target's arc, and a smooth edge back. Each end is an arc of its own circle
 * and radius, so an end may touch its ring or stop short of it.
 */
export function ribbonPath(source: RingEnd, target: RingEnd): string {
	const ribbon = ribbonOf(source, target);
	const sourceArc = arcCurves(source, source.radius, source.from, source.to);
	const targetArc = arcCurves(target, target.radius, target.from, target.to);
	return `M${written(ribbon.start)}${curved([...sourceArc, ribbon.out, ...targetArc, ribbon.back])}Z`;
}

/** How many moves, lines and curves a piece's path is written with (`arcPath`): what the mark budget counts. */
export const arcCommands = (piece: RingPiece): number =>
	2 + curvesIn(piece.outer, piece.from, piece.to) + curvesIn(piece.inner, piece.from, piece.to);

/** How many moves and curves a ribbon's path is written with (`ribbonPath`): what the mark budget counts. */
export const ribbonCommands = (source: RingEnd, target: RingEnd): number =>
	3 +
	curvesIn(source.radius, source.from, source.to) +
	curvesIn(target.radius, target.from, target.to);

/** The point a share `t` of the way along a curve from a point. */
function curveAt(from: Point, [a, b, to]: Curve, t: number): Point {
	const s = 1 - t;
	const weights = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t] as const;
	return [
		weights[0] * from[0] + weights[1] * a[0] + weights[2] * b[0] + weights[3] * to[0],
		weights[0] * from[1] + weights[1] * a[1] + weights[2] * b[1] + weights[3] * to[1],
	];
}

/** The points along a curve from a point, after its start: where a share `t` along it stands. */
const curvePoints = (from: Point, curve: Curve): Point[] =>
	Array.from({ length: PIECES }, (_v, i) => curveAt(from, curve, (i + 1) / PIECES));

/**
 * A point on a ribbon's middle line, a share of the way along its run from its sending end:
 * halfway between its two edges, each that share of the way from the sending end.
 */
export function ribbonAlong(source: RingEnd, target: RingEnd, share: number): Point {
	const ribbon = ribbonOf(source, target);
	const [ax, ay] = curveAt(ribbon.leaves, ribbon.out, share);
	const [bx, by] = curveAt(ribbon.turns, ribbon.back, 1 - share);
	return [(ax + bx) / 2, (ay + by) / 2];
}

/** A ribbon as the points round its edge, on the curves its path draws: what a pointer finds it inside, and what lights. */
export function ribbonOutline(source: RingEnd, target: RingEnd): Point[] {
	const ribbon = ribbonOf(source, target);
	return [
		...arcPoints(source, source.radius, source.from, source.to),
		...curvePoints(ribbon.leaves, ribbon.out),
		...arcPoints(target, target.radius, target.from, target.to).slice(1),
		...curvePoints(ribbon.turns, ribbon.back).slice(0, -1),
	];
}
