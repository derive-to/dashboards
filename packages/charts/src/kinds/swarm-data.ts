import { digitsOf, drawable } from "../data/clean";
import { halfwayDigits, type Reading, readOrder } from "../data/digits";
import { said } from "../data/format";
import { keyOf, type Named, textOrder } from "../data/rows";
import type { Value, ValueIn } from "../data/types";

// What a swarm's dots are before they are placed: the points that can be drawn, in the one
// order they are placed in, and the rows they fall into. All of it comes from the points as a
// set, never from the order they came in, so the same points in any order draw the same picture.

/** A point of a swarm: one thing, by its value; with a group, it lies in that group's row. */
export type SwarmPoint<V extends ValueIn = Value> = Named & {
	value: V;
	/** The row the point lies in; points with no group share one row. */
	group?: string;
	/** The value its dot's area shows, when the chart is given a size measure. */
	size?: V;
	/**
	 * Its group's place in the palette, as a scatter's points take it, so a group wears one colour
	 * on every chart: a density draws each group in the first its points give. A swarm's dots wear
	 * the chart's one colour.
	 */
	slot?: number;
};

/**
 * A point that can be drawn: its value a number, its size one above or at zero when it has any,
 * and its key (the host's, or its label), which its dot, its name and its stop all go by.
 */
export type Placed = {
	key: string;
	label: string;
	value: number;
	group: string | undefined;
	size: number | undefined;
	/** Its size when it was given below zero, which no area can show: it has no `size`, and is said with this. */
	below: number | undefined;
	/** Its value's and its size's digits, when given as decimal text, so each is written with every one. */
	digits: { value: string | undefined; size: string | undefined };
};

/** A row of the swarm: its group's name (the words for no group when it has none) and its points in order. */
export type SwarmRow = {
	key: string;
	label: string;
	points: readonly Placed[];
	median: number;
};

/** Two points' digits in a fixed order: one value written two ways ("1.5", "1.50") still places alike. */
const digitsOrder = (a: Placed["digits"], b: Placed["digits"]) =>
	textOrder(a.value ?? "", b.value ?? "") || textOrder(a.size ?? "", b.size ?? "");

/** A point's size as given, to order by: one below zero too, and none before any. */
const sizeGiven = (p: Placed) => p.size ?? p.below ?? Number.NEGATIVE_INFINITY;

/**
 * The one order dots are placed in: by value, by the digits it was given where a float cannot
 * tell two values apart, then by key, then by what is left to tell them apart. Two points equal
 * in all of it are the same dot twice, so which goes first draws alike. So the median and the
 * ends a swarm says are of the values as given, whatever the points are named.
 */
export function placeOrder(a: Placed, b: Placed): number {
	return (
		a.value - b.value ||
		readOrder(
			{ value: a.value, digits: a.digits.value },
			{ value: b.value, digits: b.digits.value },
		) ||
		textOrder(a.key, b.key) ||
		textOrder(a.group ?? "", b.group ?? "") ||
		sizeGiven(a) - sizeGiven(b) ||
		textOrder(a.label, b.label) ||
		digitsOrder(a.digits, b.digits)
	);
}

/**
 * The points that can be drawn, in placing order, and how many given cannot be: a point with no
 * value, or NaN, has no place. A size below zero is no size an area can show, so the point keeps
 * its place and is drawn as one with no size, and that size is kept to say it by. An empty
 * group is no group.
 */
export function cleaned(points: readonly SwarmPoint<ValueIn>[]): Placed[] {
	return points
		.flatMap((point, i): Placed[] => {
			const value = drawable(point.value, "points[#].value", i);
			const size = drawable(point.size, "points[#].size", i);
			if (value === null) return [];
			const below = size !== null && size < 0;
			return [
				{
					key: keyOf(point),
					label: point.label,
					value,
					group: said(point.group),
					size: size === null || below ? undefined : size,
					below: below ? size : undefined,
					digits: {
						value: digitsOf(point.value),
						size: size === null ? undefined : digitsOf(point.size),
					},
				},
			];
		})
		.toSorted(placeOrder);
}

/** A point given with no value, which has no dot: its key, its name, and its group's name when it has one. */
export type Unplaced = { key: string; label: string; group: string | undefined };

/**
 * The points given with no value, in the order of their keys, so the same points in any order
 * name them alike.
 */
export const withoutValue = (points: readonly SwarmPoint<ValueIn>[]): Unplaced[] =>
	points
		.flatMap((point, i) =>
			drawable(point.value, "points[#].value", i) === null
				? [{ key: keyOf(point), label: point.label, group: said(point.group) }]
				: [],
		)
		.toSorted((a, b) => textOrder(a.key, b.key) || textOrder(a.label, b.label));

/** A median shared by the geometry and its label. Only the two middle points need reading. */
export function medianReading(sorted: readonly Placed[]): Reading {
	const low = sorted[Math.floor((sorted.length - 1) / 2)];
	const high = sorted[Math.floor(sorted.length / 2)];
	if (low === undefined || high === undefined) return { value: 0 };
	const a = { value: low.value, digits: low.digits.value };
	if (low === high) return a;
	const b = { value: high.value, digits: high.digits.value };
	const digits = halfwayDigits(a, b);
	// Numeric hosts retain their own formatter. Decimal input can also supply its exact digits.
	const value = digits === undefined ? a.value / 2 + b.value / 2 : Number(digits);
	return { value, digits: a.digits === undefined && b.digits === undefined ? undefined : digits };
}

/**
 * The rows the points lie in. Without groups, one row of all of them. With groups, one row per
 * group, the highest median first (as ranked bars put the largest first), ties by name, and the
 * points with no group last, under `ungrouped`.
 */
export function rowsOf(all: readonly Placed[], ungrouped: string): SwarmRow[] {
	const row = (key: string, label: string, points: readonly Placed[]): SwarmRow => ({
		key,
		label,
		points,
		median: medianReading(points).value,
	});
	if (all.every((p) => p.group === undefined)) return all.length === 0 ? [] : [row("", "", all)];
	const { named, loose } = byGroup(all);
	const groups = [...named]
		.map(([name, points]) => row(name, name, points))
		.toSorted((a, b) => b.median - a.median || textOrder(a.key, b.key));
	return loose.length === 0 ? groups : [...groups, row("", ungrouped, loose)];
}

/**
 * The points by group, in one pass: each group's in placing order, the groups in the order they
 * first come, and the points in no group.
 */
function byGroup(all: readonly Placed[]): { named: Map<string, Placed[]>; loose: Placed[] } {
	const named = new Map<string, Placed[]>();
	const loose: Placed[] = [];
	for (const p of all) {
		const into = p.group === undefined ? loose : (named.get(p.group) ?? []);
		into.push(p);
		if (p.group !== undefined) named.set(p.group, into);
	}
	return { named, loose };
}

/** Whether the points fall into rows by group: any point has one. */
export const grouped = (all: readonly Placed[]) => all.some((p) => p.group !== undefined);

/**
 * The points named at a row's ends: the few furthest out on each side, most extreme first, low
 * and high in turn. A row of more points names more of its ends, up to three a side.
 */
export function endsOf(row: SwarmRow): Placed[] {
	const { points } = row;
	const side = Math.min(3, Math.max(1, Math.floor(points.length / 6)));
	const picked = Array.from({ length: side }, (_v, i) => [
		points[i],
		points[points.length - 1 - i],
	]).flat();
	return [...new Set(picked.flatMap((p) => p ?? []))];
}
