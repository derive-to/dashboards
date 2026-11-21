import { keyOf, type ScatterPoint, type Scene, type Value } from "../src/index";
import { plottable } from "./scatter-dots";
import { texts } from "./scene";
import { type Painted, paintsOff, palette } from "./scene-reads";

// The colours a scatter owes its dots, worked out from the points given: a group's colour where
// groups are told apart, the chart's own where they are not.

/** Whether a point asks for a colour: one of its own, or a place in the palette. */
const asks = (p: ScatterPoint<Value>) => p.color !== undefined || p.slot !== undefined;

/** The keys that are one point's own: a key two points share cannot say which dot is whose. */
function ownKeys(points: readonly ScatterPoint<Value>[]): Set<string> {
	const keys = points.map((p) => keyOf(p));
	return new Set(keys.filter((key) => keys.filter((other) => other === key).length === 1));
}

/**
 * The groups the points fall into, in the order each is first met, as things the palette rule
 * paints: a group's dots are its points' (those whose key is their own), and the first of its
 * points that asks for a colour decides it.
 */
function groupsIn(points: readonly ScatterPoint<Value>[], own: ReadonlySet<string>): Painted[] {
	const names = [...new Set(points.flatMap((p) => (p.group === undefined ? [] : [p.group])))];
	return names.map((name) => {
		const first = points.find((p) => p.group === name && asks(p));
		const keys = points.filter((p) => p.group === name).map((p) => keyOf(p));
		return { keys: keys.filter((key) => own.has(key)), slot: first?.slot, color: first?.color };
	});
}

/**
 * Every colour a scatter draws a dot in, or shows a pointer for it, that its points do not owe
 * it (rule 60). Where a legend tells groups apart, each dot wears its group's colour (the one its points ask for, else the
 * next free place in the palette), and a dot in no group the quiet grey. Where none does, one
 * group that holds every dot and asks for a colour paints them all; else every dot wears the
 * chart's own colour, at its `slot`.
 */
export function paintsAstray(
	scene: Scene,
	points: readonly ScatterPoint<Value>[],
	slot: number | undefined,
): string[] {
	const placed = plottable(points);
	const own = ownKeys(placed);
	const groups = groupsIn(placed, own);
	if (texts(scene, "legend").length > 0) {
		const loose = placed.filter((p) => p.group === undefined).map((p) => keyOf(p));
		const grey = { keys: loose.filter((key) => own.has(key)), other: true };
		return paintsOff(scene, [...groups, grey]);
	}
	const [only] = groups;
	const whole = placed.every((p) => p.group !== undefined);
	const one = groups.length === 1 && whole && (only?.color ?? only?.slot) !== undefined;
	const all = { keys: [...own] };
	return one ? paintsOff(scene, groups) : paintsOff(scene, [all], palette(slot ?? 0));
}

/**
 * Whether a scatter with room tells its groups apart: two groups or more among the points that
 * can be plotted owe a legend, so the colours a law holds its dots to are never the chart's
 * choice alone.
 */
export const groupsUntold = (scene: Scene, points: readonly ScatterPoint<Value>[]): boolean =>
	new Set(plottable(points).flatMap((p) => (p.group === undefined ? [] : [p.group]))).size > 1 &&
	texts(scene, "legend").length === 0;
