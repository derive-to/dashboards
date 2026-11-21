// The paths a chart draws, read as the points they pass through: the one reader of a path's
// text, whether a path passes through a point, and whether a line keeps to the values it is
// drawn through. Re-exported by `scene-data.ts`.

type Vertex = { x: number; y: number };

/**
 * A run of a path: what one move starts. `vertices` are the points it passes through (a curve's
 * end, not its control points), `straight` whether the way to each is a straight line, and
 * `every` each point its numbers name, control points too: a curve lies inside them.
 */
export type Run = { vertices: Vertex[]; straight: boolean[]; every: Vertex[] };

/** The numbers of a path command, in pairs. */
function pairsIn(text: string): Vertex[] {
	const numbers = [...text.matchAll(/-?\d*\.?\d+(?:e[-+]?\d+)?/gu)].map((found) =>
		Number(found[0]),
	);
	return numbers.flatMap((n, i) => (i % 2 === 1 ? [{ x: numbers[i - 1] ?? 0, y: n }] : []));
}

/**
 * A path of moves, lines and curves (every path a chart draws) in its runs. The one reader of
 * a path's text: every law that reads a path reads it here.
 */
export function runsOf(d: string): Run[] {
	const runs: Run[] = [];
	for (const [, command = "", rest = ""] of d.matchAll(/([MLCZ])([^MLCZ]*)/gu)) {
		const points = pairsIn(rest);
		if (command === "M") runs.push({ vertices: [], straight: [], every: [] });
		const run = runs.at(-1);
		if (run === undefined || command === "Z") continue;
		const ends = command === "C" ? points.filter((_p, i) => i % 3 === 2) : points;
		run.every.push(...points);
		for (const point of ends) {
			run.vertices.push(point);
			run.straight.push(command !== "C");
		}
	}
	return runs;
}

/** How far a point is from the segment between two others. */
function fromSegment(p: Vertex, a: Vertex, b: Vertex): number {
	const along = { x: b.x - a.x, y: b.y - a.y };
	const length = along.x ** 2 + along.y ** 2;
	const t = length === 0 ? 0 : ((p.x - a.x) * along.x + (p.y - a.y) * along.y) / length;
	const share = Math.max(0, Math.min(1, t));
	return Math.hypot(p.x - (a.x + share * along.x), p.y - (a.y + share * along.y));
}

/** Whether a path passes through a point: one of its ends, or on one of its straight pieces. */
function passes(run: Run, p: Vertex, slack: number): boolean {
	return run.vertices.some((v, i) => {
		if (Math.hypot(v.x - p.x, v.y - p.y) <= slack) return true;
		const before = run.vertices[i - 1];
		return before !== undefined && run.straight[i] === true && fromSegment(p, before, v) <= slack;
	});
}

/**
 * How far a point may be from a path and be on it: a path's numbers are written to a tenth, so
 * each is off by at most a twentieth, and a point by that across and down.
 */
export const PATH_SLACK = 0.05 * Math.SQRT2 + 1e-9;

/** The points no path passes through, nor any dot is centred on. */
export function offPaths(
	points: readonly Vertex[],
	paths: { ds: readonly string[]; dots?: readonly Vertex[] },
): Vertex[] {
	const runs = paths.ds.flatMap((d) => runsOf(d));
	const slack = PATH_SLACK;
	return points.filter(
		(p) =>
			!runs.some((run) => passes(run, p, slack)) &&
			!(paths.dots ?? []).some((dot) => Math.hypot(dot.x - p.x, dot.y - p.y) <= slack),
	);
}

/** Every point a path passes through, by the x it is at: what a band is made of at each stop. */
export function verticesAt(d: string, x: number): number[] {
	const all = runsOf(d).flatMap((run) => run.vertices);
	// The nearest place across the path writes, within its rounding: a neighbour may be nearly as near.
	const near = Math.min(...all.map((v) => Math.abs(v.x - x)));
	return near > PATH_SLACK ? [] : all.flatMap((v) => (Math.abs(v.x - x) === near ? [v.y] : []));
}

/** A piece of a run: the way from one point it passes through to the next, and the control points that bend it (none for a straight piece). */
type Piece = { from: Vertex; to: Vertex; controls: Vertex[] };

/** A run in its pieces. A run's numbers name its first point, then each piece's control points and its end. */
function piecesOf(run: Run): Piece[] {
	const pieces: Piece[] = [];
	let at = 1;
	for (const [i, to] of run.vertices.entries()) {
		if (i === 0) continue;
		const bent = run.straight[i] !== true;
		const controls = bent ? run.every.slice(at, at + 2) : [];
		pieces.push({ from: run.vertices[i - 1] ?? to, to, controls });
		at += bent ? 3 : 1;
	}
	return pieces;
}

/** Whether a number lies between two others, either way round. */
const between = (n: number, a: number, b: number, slack: number) =>
	n >= Math.min(a, b) - slack && n <= Math.max(a, b) + slack;

/**
 * Whether a point is a step's corner among values in order across: at one value's place across,
 * at the height of the value next to it.
 */
const cornerOf = (p: Vertex, values: readonly Vertex[], slack: number) =>
	values.some(
		(value, i) =>
			Math.abs(p.x - value.x) <= slack &&
			[values[i - 1], values[i + 1]].some(
				(next) => next !== undefined && Math.abs(p.y - next.y) <= slack,
			),
	);

/** How a line is drawn from value to value: straight, smooth, or in steps. */
type Way = "straight" | "smooth" | "step";

/**
 * The points of a line's paths that its values do not owe (rule 59): a line is held between its
 * values, not only through them. Every point a path passes through is one of the values'
 * points, or, on a line in steps (or one whose way is not said), a step's corner: at a value's
 * place across, at its neighbour's height. Every control point of a smooth piece lies between
 * the two values the piece runs between, across and up, so a curve never passes their highs and
 * lows. A spike between two values, and a curve that overshoots them, are both faults.
 */
export function strays(ds: readonly string[], values: readonly Vertex[], way?: Way): Vertex[] {
	const slack = PATH_SLACK;
	const across = values.toSorted((a, b) => a.x - b.x);
	const valued = (p: Vertex) => across.some((v) => Math.hypot(v.x - p.x, v.y - p.y) <= slack);
	const steps = way === undefined || way === "step";
	return ds
		.flatMap((d) => runsOf(d))
		.flatMap((run) => [
			...run.vertices.filter(
				(v, i) => !valued(v) && !(steps && run.straight[i] === true && cornerOf(v, across, slack)),
			),
			...piecesOf(run).flatMap(({ from, to, controls }) =>
				controls.filter(
					(c) => !between(c.x, from.x, to.x, slack) || !between(c.y, from.y, to.y, slack),
				),
			),
		]);
}
