import { area, curveLinear, curveMonotoneX, curveStepAfter, line } from "d3-shape";
import { follows } from "../data/buckets";
import type { Bucket } from "../data/types";
import { PATH_DIGITS } from "../scene/markup";

// Paths through points. A place with no value breaks the path: a line is never drawn across
// data that is not there.

/** Straight segments, a smooth curve that never passes its points' highs and lows, or steps. */
export type Curve = "straight" | "smooth" | "step";

const CURVES = { straight: curveLinear, smooth: curveMonotoneX, step: curveStepAfter };

/** A point of a path, or nothing where there is no value. */
export type Point = { x: number; y: number } | undefined;

/** The points with a break put in wherever the data skips a bucket, so a path stops there. */
export function broken(points: readonly Point[], buckets: readonly Bucket[]): Point[] {
	return points.flatMap((point, i) =>
		i > 0 && !follows(buckets, i) ? [undefined, point] : [point],
	);
}

/** The path through the points. */
export function linePath(points: readonly Point[], curve: Curve): string {
	const draw = line<Point>()
		.defined((p) => p !== undefined)
		.x((p) => p?.x ?? 0)
		.y((p) => p?.y ?? 0)
		.curve(CURVES[curve])
		.digits(PATH_DIGITS);
	return draw([...points]) ?? "";
}

/** The shape between the points and a level `base`. */
export function areaPath(points: readonly Point[], base: number, curve: Curve): string {
	const draw = area<Point>()
		.defined((p) => p !== undefined)
		.x((p) => p?.x ?? 0)
		.y1((p) => p?.y ?? 0)
		.y0(base)
		.curve(CURVES[curve])
		.digits(PATH_DIGITS);
	return draw([...points]) ?? "";
}

/** The shape between two runs of points, place for place: one band of a stack. */
export function bandPath(top: readonly Point[], bottom: readonly Point[], curve: Curve): string {
	const draw = area<number>()
		.defined((i) => top[i] !== undefined && bottom[i] !== undefined)
		.x((i) => top[i]?.x ?? 0)
		.y1((i) => top[i]?.y ?? 0)
		.y0((i) => bottom[i]?.y ?? 0)
		.curve(CURVES[curve])
		.digits(PATH_DIGITS);
	return draw(top.map((_p, i) => i)) ?? "";
}

/** The points that stand alone, with no value either side: a path draws nothing for them, so a dot does. */
export function alone(points: readonly Point[]): { x: number; y: number }[] {
	return points.flatMap((p, i) =>
		p !== undefined && points[i - 1] === undefined && points[i + 1] === undefined ? [p] : [],
	);
}

/** The last point there is, and its place in the list. */
export function lastOf(
	points: readonly Point[],
): { at: { x: number; y: number }; index: number } | undefined {
	const index = points.findLastIndex((p) => p !== undefined);
	const at = points[index];
	return at === undefined ? undefined : { at, index };
}
