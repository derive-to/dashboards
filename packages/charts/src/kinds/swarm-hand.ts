import { quantileSorted } from "d3-array";
import { type KeptEach, onceEach } from "../data/remember";
import { endsOf, type Placed, placeOrder, type SwarmRow } from "./swarm-data";

// What each dot of a swarm stands for. When every pile fits, a dot is one point. When even the
// smallest dots do not fit, a dot stands for a handful: the smallest of 2, 5, 10, 20, 50, 100
// and so on at which every pile fits, the same for every row, so a dot means one count
// everywhere. A row's points are taken in value order that many at a time, and each handful is
// drawn at the middle value of its points. The points the chart is about stand alone: those in
// focus, and the ends when they are named. Only when even those do not fit alone are the ends
// folded in, and then those in focus.

/** What a dot stands for: one point, or a handful in value order, the first of them, and their middle value. */
export type Held = { points: readonly Placed[]; first: Placed; value: number };

/** Which points of a row stand alone, never in a handful. */
export type Alone = (row: SwarmRow) => ReadonlySet<Placed>;

/** One point as its own dot. */
const own = (p: Placed): Held => ({ points: [p], first: p, value: p.value });

/** The middle value of some points in value order. */
const middleOf = (points: readonly Placed[]) =>
	quantileSorted(
		points.map((p) => p.value),
		0.5,
	) ?? 0;

/** Points in value order taken `count` at a time, each handful at its middle value; a last handful of one is that point. */
function handfuls(rest: readonly Placed[], count: number): Held[] {
	const taken: { first: Placed; points: Placed[] }[] = [];
	for (const [i, p] of rest.entries()) {
		const last = taken.at(-1);
		if (last === undefined || i % count === 0) taken.push({ first: p, points: [p] });
		else last.points.push(p);
	}
	return taken.map((one) => ({ ...one, value: middleOf(one.points) }));
}

/**
 * A row's dots when each stands for `count` points: those that stand alone, and the rest taken
 * in value order `count` at a time. In order across.
 */
function heldMade(row: SwarmRow, count: number, alone: ReadonlySet<Placed>): Held[] {
	if (count <= 1) return row.points.map((p) => own(p));
	const rest = row.points.filter((p) => !alone.has(p));
	return [
		...row.points.filter((p) => alone.has(p)).map((p) => own(p)),
		...handfuls(rest, count),
	].toSorted((a, b) => a.value - b.value || placeOrder(a.first, b.first));
}

/** Each row's dots, by how many points a dot stands for and which stand alone (`onceEach`). */
const HELD: KeptEach<SwarmRow, Held[]> = new WeakMap();

/**
 * A row's dots when each stands for `count` points (`heldMade`), worked out once a row for each
 * count and each set of points standing alone: which points a dot holds hangs on no size, so a
 * resize tries the same counts and builds none again. Rows are kept once a list of points.
 */
export function heldOf(row: SwarmRow, count: number, alone: ReadonlySet<Placed>): Held[] {
	// One point a dot stands alone whatever is asked to; keys are told apart however they read.
	const key = count <= 1 ? "1" : JSON.stringify([count, ...[...alone].map((p) => p.key)]);
	return onceEach(HELD, row, key, () => heldMade(row, count, alone));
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
