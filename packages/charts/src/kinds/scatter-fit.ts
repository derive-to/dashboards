import { least, most } from "../data/range";
import { type Placed, type PointSet, setsOf } from "./scatter-data";

// A scatter's fits, worked out from the points alone before anything is placed: how strongly two
// measures move together (r), whether that many points carry a link at all, and the line or the
// smooth fit through some points. A fit runs only from the least to the most x of its own points,
// and only through enough of them: a line through six points, or a curve through thirty, shows a
// shape the next six would not.

/** A straight line by least squares, or a smooth fit: a straight line fitted locally at each place. */
export type ScatterFit = "line" | "smooth";

/**
 * The fewest points a fit is drawn through. Ten for a line: two numbers are estimated, and under
 * ten points one of them moves the line. Fifty for a smooth fit: it is fitted from a share of
 * the points at each place (`SHARE`), and each such fit wants its own few dozen.
 */
export const LEAST: Readonly<Record<ScatterFit, number>> = { line: 10, smooth: 50 };

type At = { x: number; y: number };

/** The sums a line through some points, each with a weight, is worked out from. */
function sumsOf(points: readonly At[], weight: (i: number) => number) {
	let w = 0;
	let wx = 0;
	let wy = 0;
	for (const [i, p] of points.entries()) {
		w += weight(i);
		wx += weight(i) * p.x;
		wy += weight(i) * p.y;
	}
	const mx = wx / w;
	const my = wy / w;
	let sxx = 0;
	let sxy = 0;
	let syy = 0;
	for (const [i, p] of points.entries()) {
		sxx += weight(i) * (p.x - mx) ** 2;
		sxy += weight(i) * (p.x - mx) * (p.y - my);
		syy += weight(i) * (p.y - my) ** 2;
	}
	return { mx, my, sxx, sxy, syy };
}

const EVEN = () => 1;

/**
 * Half of how far some values run, from least to most: what each is divided by before r is
 * worked out. Half, so a run across the largest numbers is still a number.
 */
const runOf = (values: readonly number[]) => most(values) / 2 - least(values) / 2;

/**
 * The correlation coefficient of the points' x and y; nothing when either does not vary. Each
 * axis is first divided by how far it runs, which leaves r as it is: values as small as 1e-160
 * would otherwise square to nothing and read as a perfect line.
 */
export function correlation(points: readonly At[]): number | undefined {
	if (points.length < 2) return undefined;
	const across = runOf(points.map((p) => p.x));
	const up = runOf(points.map((p) => p.y));
	if (!(across > 0 && up > 0)) return undefined;
	const scaled = points.map((p) => ({ x: p.x / across, y: p.y / up }));
	const { sxx, sxy, syy } = sumsOf(scaled, EVEN);
	const r = sxy / Math.sqrt(sxx * syy);
	// Rounding can carry a perfect line a hair past one, which no correlation is.
	return Number.isFinite(r) ? Math.max(-1, Math.min(1, r)) : undefined;
}

/** Fewer points than this carry no link, however they lie: seven on a line are still seven. */
const FEWEST = 8;
/** How far from none a link must stand, in standard errors, to be said: one chance in twenty of a link that is not there. */
const CLEAR = 1.96;

/**
 * Whether so many points carry a link of strength `r`: by Fisher's z, r stands further from none
 * than chance alone would put it for that count (about 0.7 at eight points, 0.44 at twenty, 0.2
 * at a hundred). A fixed threshold would call a link in eight points that have none two times in
 * three.
 */
export const carried = (r: number | undefined, count: number): r is number =>
	r !== undefined && count >= FEWEST && Math.abs(Math.atanh(r)) * Math.sqrt(count - 3) > CLEAR;

/**
 * Whether some group's own points carry a link that runs against the one all the points carry
 * together (`pooled`, a link `carried` says): groups placed apart can each fall while the whole
 * cloud rises. Said of two named groups or more, each tested on its own points alone.
 */
export function groupAgainst(points: readonly Placed[], pooled: number): boolean {
	const named = setsOf(points).filter((set) => set.group !== undefined);
	if (named.length < 2) return false;
	return named.some((set) => {
		const own = set.at.flatMap((i) => points[i] ?? []);
		const r = correlation(own);
		return carried(r, own.length) && Math.sign(r) !== Math.sign(pooled);
	});
}

/**
 * The value at `x` of the least-squares line through some weighted points: through the point of
 * their two means, and level there when their x does not vary.
 */
function lineAt(points: readonly At[], weight: (i: number) => number, x: number): number {
	const { mx, my, sxx, sxy } = sumsOf(points, weight);
	return sxx > 0 ? my + (sxy / sxx) * (x - mx) : my;
}

/**
 * The share of the points a smooth fit is fitted from at each place: the nearest half. A wider
 * share lays a straight line across a bend and misses the ends of a cloud that curves; a
 * narrower one chases a handful of points. Half of the fewest points a smooth fit takes is
 * twenty-five, still enough for a line of its own.
 */
const SHARE = 0.5;
/**
 * The most places along x a smooth fit is worked out at, its own points' x each: joined by
 * straight pieces they read as a curve, since a plot is seldom wider than ten pixels a piece.
 */
const PLACES = 60;

/**
 * The stretch of points sorted by x that holds the `count` nearest a place `x` among them, as
 * its first place and the one past its last: grown from the point at `from` one neighbour at a
 * time, the nearer side first.
 */
function nearestTo(sorted: readonly At[], from: number, count: number): [number, number] {
	const x = sorted[from]?.x ?? 0;
	// How far the point at a place is from x: endless past either end, so it is never taken.
	const gap = (at: number) => {
		const point = sorted[at];
		return point === undefined ? Number.POSITIVE_INFINITY : Math.abs(point.x - x);
	};
	const wanted = Math.min(count, sorted.length);
	let low = from;
	let high = from + 1;
	while (high - low < wanted) {
		if (gap(low - 1) <= gap(high)) low -= 1;
		else high += 1;
	}
	return [low, high];
}

/**
 * The smooth fit's value at one of its points: a straight line fitted to the nearest share of
 * the points, each weighed by how near it is (the tricube weight, which falls to nothing at the
 * furthest of them), read at that point's x. Not an average of them: an average flattens both
 * ends, and makes a steady rise look as if it levels off.
 */
function localAt(sorted: readonly At[], from: number, count: number): At {
	const x = sorted[from]?.x ?? 0;
	const [low, high] = nearestTo(sorted, from, count);
	const near = sorted.slice(low, high);
	const far = Math.max(x - (near[0]?.x ?? x), (near.at(-1)?.x ?? x) - x);
	const weight = (i: number) => {
		const share = far > 0 ? Math.abs((near[i]?.x ?? x) - x) / far : 0;
		return (1 - share ** 3) ** 3;
	};
	return { x, y: lineAt(near, weight, x) };
}

/** The places among so many sorted points a smooth fit is worked out at: the first, the last, and evenly between. */
function placesAmong(sorted: readonly At[]): number[] {
	const last = sorted.length - 1;
	const steps = Math.min(PLACES - 1, last);
	const places = Array.from({ length: steps + 1 }, (_v, i) => Math.round((i * last) / steps));
	// Points that share an x have one place on the fit: the first of them.
	return places.filter((at, i) => i === 0 || sorted[at]?.x !== sorted[places[i - 1] ?? at]?.x);
}

/** A smooth fit through some points with more than one x among them: its value at some of their x, left to right. */
function smoothThrough(points: readonly At[]): At[] {
	const sorted = points.toSorted((a, b) => a.x - b.x);
	const count = Math.max(2, Math.ceil(SHARE * sorted.length));
	return placesAmong(sorted).map((from) => localAt(sorted, from, count));
}

/** A straight line through some points with more than one x among them: its two ends, at their least and most x. */
function lineThrough(points: readonly At[], ends: readonly [number, number]): At[] {
	return ends.map((x) => ({ x, y: lineAt(points, EVEN, x) }));
}

/**
 * What a fit through one set of points came to: the places it runs through, in the data's own
 * units and left to right, with its r for a straight line that has one; or why there is none:
 * too `few` points, or points that share one x (`flat`), through which no line can be told.
 */
export type Fitted = {
	set: PointSet;
	count: number;
	path?: readonly At[];
	r?: number;
	why?: "few" | "flat";
};

/** The fit through one set of the points. */
function fitOf(points: readonly Placed[], set: PointSet, kind: ScatterFit): Fitted {
	const own = set.at.flatMap((i) => points[i] ?? []);
	const count = own.length;
	if (count < LEAST[kind]) return { set, count, why: "few" };
	const xs = own.map((p) => p.x);
	const ends = [least(xs), most(xs)] as const;
	if (ends[0] === ends[1]) return { set, count, why: "flat" };
	if (kind === "smooth") return { set, count, path: smoothThrough(own) };
	const r = correlation(own);
	return { set, count, path: lineThrough(own, ends), ...(r === undefined ? {} : { r }) };
}

/** The fit through each of some sets of the points; none for a chart that asks for no fit. */
export const fitsOf = (
	points: readonly Placed[],
	sets: readonly PointSet[],
	kind: ScatterFit | undefined,
): Fitted[] => (kind === undefined ? [] : sets.map((set) => fitOf(points, set, kind)));

/** Every value on y a chart's fits reach, which its axis must reach too. */
export const fitReach = (fits: readonly Fitted[]): number[] =>
	fits.flatMap((fit) => (fit.path ?? []).map((p) => p.y));

/**
 * r as it is written: to two places, with a true minus, and no sign on one that reads as
 * nothing. None for a line that has none (a level one).
 */
export function rText(r: number | undefined): string | undefined {
	if (r === undefined) return undefined;
	const size = Math.abs(r).toFixed(2);
	return r < 0 && Number(size) !== 0 ? `−${size}` : size;
}
