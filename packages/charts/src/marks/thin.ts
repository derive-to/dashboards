import type { Point } from "./lines";

// A path needs no more points than the picture has pixels. Where a line packs more than two
// points into one pixel column, only four of them can change what is seen there: the first and
// the last (where the line comes in and goes out) and the least and the most (how far it
// reaches). The rest lie between those, inside the stroke already drawn, so they are left out
// of the path and the picture is the same to the eye. A spike is the least or the most of its
// column, so it is never lost. A break is kept: no line is drawn across a gap, however narrow.
// What a pointer finds is not thinned: every bucket keeps its own stop and its own value.

type At = { x: number; y: number };

/** How a thing along a path is read: where it stands across, and each height it has (a line's point has one, a band's place two). */
type Read<T> = { x: (item: T) => number; ys: readonly ((item: T) => number)[] };

/** The pixel column a thing stands in. */
const columnOf = <T>(item: T, read: Read<T>) => Math.floor(read.x(item));

/** The runs of things between breaks, in order. */
function runsIn<T>(items: readonly (T | undefined)[]): T[][] {
	const runs: T[][] = [];
	let run: T[] = [];
	for (const item of items) {
		if (item !== undefined) run.push(item);
		else if (run.length > 0) {
			runs.push(run);
			run = [];
		}
	}
	return run.length > 0 ? [...runs, run] : runs;
}

/** The places of the least and the most of one height, among a run's things from one place to another. */
function reach<T>(run: readonly T[], span: { from: number; to: number }, y: (item: T) => number) {
	let low = span.from;
	let high = span.from;
	let [least, most] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
	for (let i = span.from; i < span.to; i++) {
		const item = run[i];
		const at = item === undefined ? Number.NaN : y(item);
		if (at < least) [low, least] = [i, at];
		if (at > most) [high, most] = [i, at];
	}
	return [low, high];
}

/** The first and the last of a run's things from one place to another, and the least and the most of each height, in their order. */
function extremes<T>(run: readonly T[], span: { from: number; to: number }, read: Read<T>): T[] {
	if (span.to - span.from <= 2) return run.slice(span.from, span.to);
	const picks = [span.from, span.to - 1];
	for (const y of read.ys) picks.push(...reach(run, span, y));
	picks.sort((a, b) => a - b);
	const kept: T[] = [];
	let previous = -1;
	for (const at of picks) {
		if (at === previous) continue;
		previous = at;
		const item = run[at];
		if (item !== undefined) kept.push(item);
	}
	return kept;
}

/** A run with each pixel column's things thinned to its first, least, most and last. */
function thinnedRun<T>(run: readonly T[], read: Read<T>): T[] {
	const out: T[] = [];
	let from = 0;
	for (let to = 1; to <= run.length; to++) {
		const [first, next] = [run[from], run[to]];
		const same =
			first !== undefined && next !== undefined && columnOf(next, read) === columnOf(first, read);
		if (same) continue;
		out.push(...extremes(run, { from, to }, read));
		from = to;
	}
	return out;
}

/** The pixel column a run begins and ends in; none for a run that goes from one column to another. */
function within<T>(run: readonly T[], read: Read<T>): number | undefined {
	const [first, last] = [run[0], run.at(-1)];
	if (first === undefined || last === undefined) return undefined;
	const column = columnOf(first, read);
	return column === columnOf(last, read) ? column : undefined;
}

/**
 * Of some runs inside one pixel column, those that reach lowest and highest at each height (a
 * line's one, a band's two edges), in their order.
 */
function reaching<T>(runs: readonly T[][], read: Read<T>): T[][] {
	if (runs.length <= 2) return [...runs];
	const kept = new Set<readonly T[]>();
	for (const y of read.ys) {
		const least = (run: readonly T[]) => Math.min(...run.map((item) => y(item)));
		const most = (run: readonly T[]) => Math.max(...run.map((item) => y(item)));
		kept.add(runs.reduce((best, run) => (least(run) < least(best) ? run : best)));
		kept.add(runs.reduce((best, run) => (most(run) > most(best) ? run : best)));
	}
	return runs.filter((run) => kept.has(run));
}

/**
 * The runs a picture can show. Only a series with two gaps inside one pixel has runs that begin
 * and end in one column: of those, the ones reaching lowest and highest are kept, so the column
 * still shows how far its values reach and holds no more than a few marks.
 */
function shown<T>(runs: readonly T[][], read: Read<T>): T[][] {
	const out: T[][] = [];
	let inside: T[][] = [];
	let column: number | undefined;
	for (const run of runs) {
		const own = within(run, read);
		if (own === undefined || own !== column) {
			out.push(...reaching(inside, read));
			inside = [];
		}
		column = own;
		if (own === undefined) out.push(run);
		else inside.push(run);
	}
	return [...out, ...reaching(inside, read)];
}

/** Things in their order across, a break (nothing) between two runs, thinned to what the pixels can show. */
function thin<T>(items: readonly (T | undefined)[], read: Read<T>): (T | undefined)[] {
	const runs = shown(
		runsIn(items).map((run) => thinnedRun(run, read)),
		read,
	);
	return runs.flatMap((run, i): (T | undefined)[] => (i === 0 ? run : [undefined, ...run]));
}

const POINT: Read<At> = { x: (point) => point.x, ys: [(point) => point.y] };

/**
 * The points a path is drawn through, for points in their order across with a break (nothing)
 * wherever a line stops: in each pixel column each unbroken piece keeps its first, least, most
 * and last points. A line with no more than two points to a pixel column comes back whole.
 */
export const thinned = (points: readonly Point[]): Point[] => thin(points, POINT);

/** A place along a band: its upper and its lower edge there. */
type Edges = { top: At; bottom: At };

const EDGES: Read<Edges> = {
	x: (place) => place.top.x,
	ys: [(place) => place.top.y, (place) => place.bottom.y],
};

/**
 * A band's two edges, place for place, thinned together so they still pair: in each pixel
 * column each unbroken piece keeps its first and last places and the least and the most of
 * each edge. A place where either edge is missing is a break.
 */
export function thinnedBand(
	top: readonly Point[],
	bottom: readonly Point[],
): { top: Point[]; bottom: Point[] } {
	const places = top.map((upper, i): Edges | undefined => {
		const lower = bottom[i];
		return upper === undefined || lower === undefined ? undefined : { top: upper, bottom: lower };
	});
	const kept = thin(places, EDGES);
	return { top: kept.map((place) => place?.top), bottom: kept.map((place) => place?.bottom) };
}
