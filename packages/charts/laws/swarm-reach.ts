import type { Scene } from "../src/index";
import { stopsOf } from "./scene";
import type { Given } from "./swarm-cases";
import { dots } from "./swarm-dots";
import { layoutFor } from "./swarm-lanes";

// What the laws of a swarm read of how far its picture reaches: its axis against the values of
// the rows it draws, and each dot against the points it holds, on the layout the scene was drawn
// from, laid out again from the same points and options. A reader finds the lowest and the
// highest where they are, and no stretch of the axis past them is left empty.

/** How far a value may lie past a dot's edge and still be said to be under it: float error only. */
const EPS = 1e-6;

/** A value as a scale places it: nearer zero than the least normal float, at zero. */
const placed = (value: number) => (Math.abs(value) < 2 ** -1022 ? 0 : value);

/** The lowest and the highest of some values as placed; none for no values. */
function endsOf(values: readonly number[]): { low: number; high: number } | undefined {
	if (values.length === 0) return undefined;
	return values.reduce(
		(ends, v) => ({ low: Math.min(ends.low, placed(v)), high: Math.max(ends.high, placed(v)) }),
		{ low: Number.POSITIVE_INFINITY, high: Number.NEGATIVE_INFINITY },
	);
}

/** Why an axis end is astray: short of its end value, or past it to anything but zero. */
function endAstray(end: number, value: number, way: 1 | -1, name: string): string[] {
	if (way * (end - value) < 0)
		return [`the axis ${name} at ${String(end)}, short of ${String(value)}`];
	return end === value || end === 0
		? []
		: [`the axis ${name} at ${String(end)}, past ${String(value)}`];
}

/**
 * Every way a swarm's axis strays from its values: an end short of the lowest or the highest
 * value drawn, or past it to anything but zero, which the axis keeps when the values sit near
 * it. Values all alike have no spread to fill.
 */
export function axisAstray(scene: Scene, given: Given): string[] {
	if (dots(scene).length === 0) return [];
	const layout = layoutFor(given);
	const ends = endsOf(layout.kept.flatMap((row) => row.points.map((p) => p.value)));
	if (ends === undefined || ends.low === ends.high) return [];
	const { min, max } = layout.axis;
	return [...endAstray(min, ends.low, -1, "starts"), ...endAstray(max, ends.high, 1, "ends")];
}

/**
 * Every point drawn that its dot does not hold: one whose value lies across outside the dot
 * that stands for it (a handful too), and a dot the layout places that is not the dot drawn.
 */
export function heldAstray(scene: Scene, given: Given): string[] {
	if (dots(scene).length === 0) return [];
	const layout = layoutFor(given);
	const stops = new Map(stopsOf(scene).map((stop) => [stop.key, stop.x]));
	return layout.dots.flatMap((dot) => [
		...(stops.get(dot.key) === dot.x ? [] : [`${dot.key} is not the dot drawn`]),
		...dot.points
			.filter((p) => Math.abs(layout.x(p.value) - dot.x) > dot.r + EPS)
			.map((p) => `${p.key} (${String(p.value)}) lies outside its dot ${dot.key}`),
	]);
}
