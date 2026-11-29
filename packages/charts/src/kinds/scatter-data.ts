import { quantile } from "d3-array";
import { drawable } from "../data/clean";
import { tintOf } from "../data/fold";
import { said } from "../data/format";
import { keyOf, type Named, pairKey } from "../data/rows";
import type { Reference, Tint, Value, ValueIn } from "../data/types";
import { largestSize, sizedRadii } from "../scale/sized";
import { pictureAllowed } from "../scene/picture";
import { MARK } from "../theme";

// What a scatter's dots are before they are placed: the points that can be drawn, the groups
// they fall into, each one's radius (its area in proportion to its size, when it has one) and which of them
// are named; which points are drawn as their pictures; which corner of the plot each is in, when
// two levels part it in four; and the panels the points fall into, when each group has its own.
// All of it comes from the points alone, so the same points always draw the same dots.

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
		/**
		 * A small picture drawn as this point's mark: a logo, a face. Its address starts `https:`
		 * or `data:image/`; a picture from any other is not drawn, and the point's dot stands.
		 * Pictures are drawn for eighty points or fewer, and never beside a size measure.
		 */
		image?: string;
	};

/**
 * What the four corners of a scatter's plot are called, each in a few words: with one level on
 * each axis (`references`), the names of the four quarters the two lines make.
 */
export type ScatterCorners = {
	topLeft?: string;
	topRight?: string;
	bottomLeft?: string;
	bottomRight?: string;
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
		return { name, ...(asks === undefined ? {} : tintOf(asks)) };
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

/** A picture is a circle this wide: about the least at which one logo or face is told from the next. */
export const PICTURE = 22;
/**
 * The most points a scatter draws as pictures: past it they lie over each other more than they
 * show, and every point is a dot.
 */
const PICTURES = 80;
/**
 * The radius of the dot a picture is drawn over: the picture's own, a hairline of the dot's
 * colour left round it as the picture's ring, and the half of the dot's surface ring that lies
 * inside its edge.
 */
export const PICTURED = PICTURE / 2 + MARK.hair + MARK.ring / 2;

/** The picture a point may be drawn as: its own, when its address is one a chart draws. */
export const pictureOf = (point: Placed): string | undefined =>
	point.image !== undefined && pictureAllowed(point.image) ? point.image : undefined;

/**
 * Whether a scatter's points are to be drawn as their pictures: it is given no size measure (a
 * dot's area would be lost under one), there are few enough of them, and one at least has a
 * picture to draw.
 */
export const picturesWanted = (points: readonly Placed[], sizes: boolean) =>
	!sizes && points.length <= PICTURES && points.some((p) => pictureOf(p) !== undefined);

/** The four corners of a plot, in the order they are read and said. */
export const CORNERS = ["topLeft", "topRight", "bottomLeft", "bottomRight"] as const;
export type Corner = (typeof CORNERS)[number];

/** The one level drawn on an axis (a reference whose value is a number); none when it has none, or several. */
export function oneLevel(references: readonly Reference[] | undefined): number | undefined {
	const levels = (references ?? []).map((r) => r.value).filter((v) => Number.isFinite(v));
	return levels.length === 1 ? levels[0] : undefined;
}

/** The corners that are given a name, each with it, in reading order: an empty name is no name. */
export const namedCorners = (corners: ScatterCorners | undefined) =>
	CORNERS.flatMap((corner) => {
		const name = said(corners?.[corner]);
		return name === undefined ? [] : [{ corner, name }];
	});

/**
 * The corner a point is in, by the level on each axis: none for a point on either line, which
 * is on neither side of it.
 */
export function cornerOf(
	point: { x: number; y: number },
	at: { x: number; y: number },
): Corner | undefined {
	if (point.x === at.x || point.y === at.y) return undefined;
	const high = point.y > at.y;
	if (point.x < at.x) return high ? "topLeft" : "bottomLeft";
	return high ? "topRight" : "bottomRight";
}

/** How many points each named corner holds, how many lie on a line, and how many there are. */
export type CornerCounts = {
	named: readonly { name: string; count: number }[];
	onLine: number;
	all: number;
};

/**
 * The points counted by corner: only with exactly one level on each axis, which are the two
 * lines that part the plot in four, and a corner named. With fewer or more lines the corners'
 * names are of the plot itself, and nothing is counted.
 */
export function cornerCounts(
	points: readonly Placed[],
	corners: ScatterCorners | undefined,
	references: { x?: readonly Reference[]; y?: readonly Reference[] } | undefined,
): CornerCounts | undefined {
	const x = oneLevel(references?.x);
	const y = oneLevel(references?.y);
	const names = namedCorners(corners);
	// No point to count: "0 of 0 are in" a corner says nothing.
	if (x === undefined || y === undefined || names.length === 0 || points.length === 0)
		return undefined;
	const where = points.map((p) => cornerOf(p, { x, y }));
	return {
		named: names.map(({ corner, name }) => ({
			name,
			count: where.filter((one) => one === corner).length,
		})),
		onLine: where.filter((one) => one === undefined).length,
		all: points.length,
	};
}

/**
 * Some of a scatter's points taken together: a group's, or those in no group (`group` left
 * out), by their places among the points. A fit runs through one, and a panel holds one.
 */
export type PointSet = { key: string; group: string | undefined; at: readonly number[] };

/** The key of the set of points in no group: written in two parts, as no group's name reads. */
export const NO_GROUP = pairKey("", "none");

/**
 * The sets the points fall into by group, in the order each group is first met, those in no
 * group last.
 */
export function setsOf(points: readonly Placed[]): PointSet[] {
	const places = points.map((_p, i) => i);
	const loose = places.filter((i) => points[i]?.group === undefined);
	const grouped = places.filter((i) => points[i]?.group !== undefined);
	const byGroup = Map.groupBy(grouped, (i) => points[i]?.group ?? "");
	const named = [...byGroup].map(([group, at]) => ({ key: group, group, at }));
	return [
		...named,
		...(loose.length === 0 ? [] : [{ key: NO_GROUP, group: undefined, at: loose }]),
	];
}

/** The key of the set of every point, where none is told from another by its group. */
const EVERY = pairKey("", "all");

/** Every point as one set: what one fit runs through where no groups are told apart. */
export const everyPoint = (points: readonly Placed[]): PointSet => ({
	key: EVERY,
	group: undefined,
	at: points.map((_p, i) => i),
});

/** Whether a set is every point (`everyPoint`), and not the points of no group among groups. */
export const isEvery = (set: PointSet) => set.key === EVERY;
