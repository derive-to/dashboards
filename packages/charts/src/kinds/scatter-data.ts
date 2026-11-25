import { quantile } from "d3-array";
import { drawable } from "../data/clean";
import { keyOf, type Named } from "../data/rows";
import type { Tint, Value, ValueIn } from "../data/types";
import { largestSize, sizedRadii } from "../scale/sized";

// What a scatter's dots are before they are placed: the points that can be drawn, the groups
// they fall into, each one's radius (its area in proportion to its size, when it has one) and which of them
// are named. All of it comes from the points alone, so the same points always draw the same dots.

/**
 * A point to place. The colour it asks for (`Tint`: its own `color`, else its palette `slot`,
 * as a series' and a ranked bar's) is its group's: the dots of a group share one colour, the
 * one asked for by the first of its points that asks. A point in no group wears the chart's
 * own colour, or grey beside groups.
 */
export type ScatterPoint<V extends ValueIn = Value> = Named &
	Tint & {
		x: V;
		y: V;
		/** The value the dot's area shows, when the chart is given a size measure. */
		size?: V;
		/** The dots of a group share a colour, and the groups are named in a legend. */
		group?: string;
	};

/**
 * A point that can be drawn: both its values are numbers, and its size one when it has any. It
 * carries its key (the host's, or its label), which its dot, its name and its stop all go by.
 */
export type Placed = Omit<ScatterPoint, "x" | "y" | "size" | "key"> & {
	key: string;
	x: number;
	y: number;
	size?: number;
};

/** The points that can be drawn: a point missing either value, or with one not finite, has no place. */
export function cleaned(points: readonly ScatterPoint<ValueIn>[]): Placed[] {
	return points.flatMap(({ x, y, size, ...rest }, i): Placed[] => {
		const across = drawable(x, "points[#].x", i);
		const up = drawable(y, "points[#].y", i);
		const sized = drawable(size, "points[#].size", i);
		if (across === null || up === null) return [];
		const key = keyOf(rest);
		return [{ ...rest, key, x: across, y: up, ...(sized === null ? {} : { size: sized }) }];
	});
}

/** The smallest a sized dot is drawn: a size whose area would be less, zero among them. */
const SMALLEST = 3;
/** The plain dot's radius: every dot's when unsized, and in a sized chart a dot's with no size. */
export const DOT = 4;
/**
 * Sizes are drawn only when the largest dot can be at least this much wider than the smallest:
 * any less and every dot looks the same, and the chart would claim a size it does not show.
 */
const TOLD_APART = 2;
/** The most dots named when the chart picks which to name. */
const NOTABLE = 8;

/** Whether a point asks for a colour: one of its own, or a place in the palette. */
const tinted = (p: Placed) => p.color !== undefined || p.slot !== undefined;

/**
 * The groups the points fall into, in the order each is first met, each with the colour its
 * points ask for: the first point of the group that asks for one decides it, its own colour
 * winning over its slot (which still holds its place in the palette, as a series' does); a
 * group none of whose points asks takes the next free place.
 */
export function groupsOf(points: readonly Placed[]): (Tint & { name: string })[] {
	const names = [...new Set(points.flatMap((p) => (p.group === undefined ? [] : [p.group])))];
	return names.map((name) => {
		const asks = points.find((p) => p.group === name && tinted(p));
		return {
			name,
			...(asks?.color === undefined ? {} : { color: asks.color }),
			...(asks?.slot === undefined ? {} : { slot: asks.slot }),
		};
	});
}

/**
 * A size an area can show: at zero or above; nothing for a point with none, or with one below
 * zero, which is drawn hollow as one with none is and said with its value.
 */
const sizeOf = (point: Placed) =>
	point.size === undefined || point.size < 0 ? undefined : point.size;

/**
 * Whether the dots can show sizes: some point has one an area can show, and the widest a dot
 * may be is far enough past the smallest to be seen.
 */
export const sizesShow = (points: readonly Placed[], biggest: number) =>
	biggest >= TOLD_APART * SMALLEST && points.some((p) => sizeOf(p) !== undefined);

/**
 * Each point's radius. With sizes, a dot's area is in proportion to its size from zero up to the
 * largest size, drawn the widest allowed (`largestSize`), and never less than the smallest radius
 * (`sizedRadii`); a point with no size, or one below zero, is the plain dot, drawn hollow
 * (`sizeless`), never the smallest size. Without sizes, every dot is the plain dot.
 */
export function radiiOf(
	points: readonly Placed[],
	at: { sized: boolean; biggest: number },
): number[] {
	if (!at.sized) return points.map(() => DOT);
	const scale = sizedRadii(largestSize(points.flatMap((p) => sizeOf(p) ?? [])), {
		least: SMALLEST,
		most: at.biggest,
	});
	return points.map((p) => {
		const size = sizeOf(p);
		return size === undefined ? DOT : scale(size);
	});
}

/**
 * Whether a point's dot is drawn hollow: in a sized chart, a point with no size, or with one
 * below zero, which no area can show. Its place is known and its size cannot be drawn, so it is
 * drawn as a value that is not whole, as a hollow dot is in every kind (a period still running):
 * a filled dot of any width would read as some size.
 */
export const sizeless = (point: Placed, sized: boolean) => sized && sizeOf(point) === undefined;

/** Index of the point that is best by a score, the first among equals; nothing for no points. */
function best(points: readonly Placed[], score: (p: Placed) => number): number[] {
	let found = -1;
	for (const [i, p] of points.entries())
		if (found === -1 || score(p) > score(points[found] ?? p)) found = i;
	return found === -1 ? [] : [found];
}

/** How far a point stands out: its distance from the middle of all, in each axis's own spread. */
function standing(points: readonly Placed[]): (p: Placed) => number {
	const xs = points.map((p) => p.x).toSorted((a, b) => a - b);
	const ys = points.map((p) => p.y).toSorted((a, b) => a - b);
	const spread = (sorted: readonly number[]) => (sorted.at(-1) ?? 0) - (sorted[0] ?? 0) || 1;
	const mid = { x: quantile(xs, 0.5) ?? 0, y: quantile(ys, 0.5) ?? 0 };
	return (p) => Math.hypot((p.x - mid.x) / spread(xs), (p.y - mid.y) / spread(ys));
}

/** The point that is highest, furthest right, lowest and furthest left, each once. */
const extremesOf = (points: readonly Placed[]) => [
	...best(points, (p) => p.y),
	...best(points, (p) => p.x),
	...best(points, (p) => -p.y),
	...best(points, (p) => -p.x),
];

/** The notable points (the extremes and the four largest), then every other by how far out it is. */
function byImportance(points: readonly Placed[]): { notable: number[]; all: number[] } {
	const far = standing(points);
	const scores = points.map((p) => far(p));
	const sizes = points.map((p) => sizeOf(p) ?? -1);
	const places = points.map((_p, i) => i);
	const largest = places
		.filter((i) => (sizes[i] ?? -1) >= 0)
		.toSorted((a, b) => (sizes[b] ?? 0) - (sizes[a] ?? 0) || a - b)
		.slice(0, 4);
	const rest = places.toSorted((a, b) => (scores[b] ?? 0) - (scores[a] ?? 0) || a - b);
	const notable = [...new Set([...extremesOf(points), ...largest])].slice(0, NOTABLE);
	return { notable, all: [...new Set([...notable, ...rest])] };
}

/** Which dots are named: the notable ones, all of them, or those listed by key. */
export type ScatterNamed = "notable" | "all" | readonly string[];

/** Which points are named, by their place: most important first, or in the order listed. */
export function chosenOf(points: readonly Placed[], named: ScatterNamed): number[] {
	if (typeof named !== "string")
		return [
			...new Set(
				named.flatMap((key) => {
					const i = points.findIndex((p) => keyOf(p) === key);
					return i === -1 ? [] : [i];
				}),
			),
		];
	const order = byImportance(points);
	return named === "all" ? order.all : order.notable;
}
