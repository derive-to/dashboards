import { type Kept, type KeptEach, once, onceEach } from "../data/remember";
import type { Place } from "../scale/value";
import { endsOf, type Placed, placeOrder, type SwarmRow } from "./swarm-data";

// What each dot of a swarm stands for. When every pile fits, a dot is one point. When even the
// smallest dots do not fit, a dot stands for a handful: the smallest of 2, 5, 10, 20, 50, 100
// and so on at which every pile fits, the same for every row, so a dot means one count
// everywhere. A row's points are taken in value order up to that many at a time, never more
// than a dot's width apart across, and each handful is drawn at the middle of its values: so
// its dot holds every one of them, and a point out on its own, the lowest and the highest too,
// is in a dot where it lies, never folded in with points far from it. A handful that holds
// fewer than the rest is a ring. The points the chart is about stand alone: those in focus,
// and the ends when they are named. Only when even those do not fit alone are the ends folded
// in, and then those in focus.

/** What a dot stands for: one point, or a handful in value order, the first of them, and the middle of their values. */
export type Held = { points: readonly Placed[]; first: Placed; value: number };

/** Which points of a row stand alone, never in a handful. */
export type Alone = (row: SwarmRow) => ReadonlySet<Placed>;

/**
 * How far apart across, in pixels, a handful's points may lie: a dot's least width, so the
 * handful, drawn at the middle of its values, holds every one of them under its dot. And where
 * values sit across, by which the points of a row are told near or far.
 */
type Spread = { x: Place; width: number };

/** One point as its own dot. */
const own = (p: Placed): Held => ({ points: [p], first: p, value: p.value });

/** The middle of the values of some points in value order: halfway from the first to the last. */
const middleOf = (points: readonly Placed[]) => {
	const low = points[0]?.value ?? 0;
	const high = points.at(-1)?.value ?? low;
	// Halved apart, so two values near the largest a float holds add up to no infinity.
	return low === high ? low : low / 2 + high / 2;
};

/**
 * Points in value order taken up to `count` at a time, a handful closed early where the next
 * point lies further across from its first than a dot is wide; each at the middle of its
 * values. A handful of one is that point.
 */
function handfuls(rest: readonly Placed[], count: number, across: Spread): Held[] {
	const taken: { first: Placed; points: Placed[]; at: number }[] = [];
	for (const p of rest) {
		const last = taken.at(-1);
		const at = across.x(p.value);
		if (last === undefined || last.points.length >= count || at - last.at > across.width)
			taken.push({ first: p, points: [p], at });
		else last.points.push(p);
	}
	return taken.map(({ first, points }) => ({ first, points, value: middleOf(points) }));
}

/** What a row's handfuls are made by: how many points a dot stands for, which stand alone, and where values sit across. */
export type HeldBy = { count: number; alone: ReadonlySet<Placed>; across: Spread };

/**
 * A row's dots when each stands for `count` points: those that stand alone, and the rest taken
 * in value order up to `count` at a time, never wider than a dot (`handfuls`). In order across.
 */
function heldMade(row: SwarmRow, by: HeldBy): Held[] {
	if (by.count <= 1) return row.points.map((p) => own(p));
	const rest = row.points.filter((p) => !by.alone.has(p));
	return [
		...row.points.filter((p) => by.alone.has(p)).map((p) => own(p)),
		...handfuls(rest, by.count, by.across),
	].toSorted((a, b) => a.value - b.value || placeOrder(a.first, b.first));
}

/** Each row's dots one a point (`once`): they hang on no width, so they are kept while the row is. */
const ONES: Kept<SwarmRow, Held[]> = new WeakMap();

/**
 * Each row's dots in handfuls, by how many points a dot stands for and which stand alone, at the
 * last place across only (`onceEach`): a handful hangs on where its points lie across, which
 * moves with the width, so a width left behind is let go.
 */
const HELD: KeptEach<SwarmRow, Held[]> = new WeakMap();

/**
 * A row's dots when each stands for `count` points (`heldMade`). One a point, worked out once a
 * row. In handfuls, worked out once a row for each count and each set of points standing alone
 * at one place across of the row's ends, which with the dot's width settle which points lie
 * near: the layout tries one count with and without its lanes, and builds it once. Rows are kept
 * once a list of points.
 */
export function heldOf(row: SwarmRow, by: HeldBy): Held[] {
	if (by.count <= 1) return once(ONES, row, [], () => heldMade(row, by));
	const low = row.points[0]?.value ?? 0;
	const high = row.points.at(-1)?.value ?? low;
	// Keys are told apart however they read.
	const place = JSON.stringify([by.across.width, by.across.x(low), by.across.x(high)]);
	const key = JSON.stringify([by.count, ...[...by.alone].map((p) => p.key)]);
	return onceEach(HELD, row, { place, key }, () => heldMade(row, by));
}

/** The next count a dot may stand for, after this one: 2, 5, 10, 20, 50, 100 and so on. */
export function nextCount(count: number): number {
	if (count < 2) return 2;
	const tens = 10 ** Math.floor(Math.log10(count) + 1e-9);
	const lead = Math.round(count / tens);
	if (lead < 2) return 2 * tens;
	return lead < 5 ? 5 * tens : 10 * tens;
}

/**
 * The ways of choosing which points stand alone, most kept first: those in focus and the ends
 * named, then those in focus alone, then none. A way that keeps no fewer than the one before is passed.
 */
export function aloneWays(focus: ReadonlySet<string> | undefined, ends: boolean): Alone[] {
	const focused = (row: SwarmRow) => row.points.filter((p) => focus?.has(p.key) === true);
	const all: Alone = (row) => new Set([...focused(row), ...(ends ? endsOf(row) : [])]);
	const some: Alone = (row) => new Set(focused(row));
	const none: Alone = () => new Set();
	return [...(ends ? [all] : []), ...(focus === undefined ? [] : [some]), none];
}

/** How many points of the rows may fold into handfuls, at most in one row: past it, a larger count changes nothing. */
export const mostFolded = (rows: readonly SwarmRow[], alone: Alone) =>
	rows.reduce((most, row) => Math.max(most, row.points.length - alone(row).size), 0);
