import { quantile } from "d3-array";
import { scaleSqrt } from "d3-scale";
import { drawable } from "../data/clean";
import type { Measure } from "../data/types";
import type { Paint } from "../scene/types";
import { OTHER, paintsOf } from "../theme";

// What a scatter's dots are before they are placed: each one's colour (one per group), its
// radius (its area is its size, when it has one) and which of them are named. All of it comes
// from the points alone, so the same points always draw the same dots.

export type ScatterPoint = {
	label: string;
	x: number;
	y: number;
	/** The value the dot's area shows, when the chart is given a size measure. */
	size?: number;
	/** The dots of a group share a colour, and the groups are named in a legend. */
	group?: string;
	/** The group's place in the palette. */
	slot?: number;
};

/** The points that can be drawn: both values finite, and a size only when it is finite. */
export function cleaned(points: readonly ScatterPoint[]): ScatterPoint[] {
	return points.flatMap(({ x, y, size, ...rest }) => {
		const across = drawable(x);
		const up = drawable(y);
		const sized = drawable(size);
		if (across === null || up === null) return [];
		return [{ ...rest, x: across, y: up, ...(sized === null ? {} : { size: sized }) }];
	});
}

/** A group of dots and its colour. */
export type Group = { name: string; color: Paint };

/** The smallest a sized dot is drawn, and the plain dot's radius. */
const SMALLEST = 3;
export const PLAIN = 4;
/** Sizes above this share of all sizes are drawn as large as the largest allowed. */
const CAP = 0.95;
/** The most dots named when the chart picks which to name. */
const NOTABLE = 8;

/**
 * Each group in the order it is first met, with its colour: its points' slot, else the next
 * free place in the palette. A point with no group, among points that have one, is grey.
 */
export function groupsOf(points: readonly ScatterPoint[], measure: Measure): Group[] {
	const names = [...new Set(points.flatMap((p) => (p.group === undefined ? [] : [p.group])))];
	const series = names.map((name) => {
		const slot = points.find((p) => p.group === name)?.slot;
		return { key: name, label: name, values: [], measure, ...(slot === undefined ? {} : { slot }) };
	});
	const paints = paintsOf(series);
	return names.map((name, i) => ({ name, color: paints[i] ?? OTHER }));
}

/** A point's colour: its group's, grey when it has none among groups, or the one hue of all. */
export function colorOf(point: ScatterPoint, groups: readonly Group[], one: Paint): Paint {
	if (groups.length === 0) return one;
	return groups.find((g) => g.name === point.group)?.color ?? OTHER;
}

/** A finite size, never below zero; nothing for a point with none. */
const sizeOf = (point: ScatterPoint) =>
	point.size === undefined || !Number.isFinite(point.size) ? undefined : Math.max(0, point.size);

/**
 * Each point's radius. With sizes, a dot's area is its value: radius 3 at zero up to the widest
 * allowed at the 95th percentile of the sizes, so one huge value does not shrink every other dot.
 */
export function radiiOf(
	points: readonly ScatterPoint[],
	at: { sized: boolean; biggest: number },
): number[] {
	if (!at.sized) return points.map(() => PLAIN);
	const sizes = points.flatMap((p) => sizeOf(p) ?? []).toSorted((a, b) => a - b);
	const cap = quantile(sizes, CAP) ?? 0;
	const top = Math.max(SMALLEST, at.biggest);
	const scale = scaleSqrt()
		.domain([0, cap > 0 ? cap : 1])
		.range([SMALLEST, top])
		.clamp(true);
	return points.map((p) => {
		const size = sizeOf(p);
		return size === undefined ? SMALLEST : scale(size);
	});
}

/** Index of the point that is best by a score, the first among equals; nothing for no points. */
function best(points: readonly ScatterPoint[], score: (p: ScatterPoint) => number): number[] {
	let found = -1;
	for (const [i, p] of points.entries())
		if (found === -1 || score(p) > score(points[found] ?? p)) found = i;
	return found === -1 ? [] : [found];
}

/** How far a point stands out: its distance from the middle of all, in each axis's own spread. */
function standing(points: readonly ScatterPoint[]): (p: ScatterPoint) => number {
	const xs = points.map((p) => p.x).toSorted((a, b) => a - b);
	const ys = points.map((p) => p.y).toSorted((a, b) => a - b);
	const spread = (sorted: readonly number[]) => (sorted.at(-1) ?? 0) - (sorted[0] ?? 0) || 1;
	const mid = { x: quantile(xs, 0.5) ?? 0, y: quantile(ys, 0.5) ?? 0 };
	return (p) => Math.hypot((p.x - mid.x) / spread(xs), (p.y - mid.y) / spread(ys));
}

/** The point that is highest, furthest right, lowest and furthest left, each once. */
const extremesOf = (points: readonly ScatterPoint[]) => [
	...best(points, (p) => p.y),
	...best(points, (p) => p.x),
	...best(points, (p) => -p.y),
	...best(points, (p) => -p.x),
];

/** The notable points (the extremes and the four largest), then every other by how far out it is. */
function byImportance(points: readonly ScatterPoint[]): { notable: number[]; all: number[] } {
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

/** Which points are named, by their place, most important first. */
export function namedOf(
	points: readonly ScatterPoint[],
	label: "notable" | "all" | readonly string[],
): number[] {
	if (typeof label !== "string")
		return [
			...new Set(
				label.flatMap((name) => {
					const i = points.findIndex((p) => p.label === name);
					return i === -1 ? [] : [i];
				}),
			),
		];
	const order = byImportance(points);
	return label === "all" ? order.all : order.notable;
}
