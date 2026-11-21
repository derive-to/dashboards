import {
	type Env,
	keyOf,
	type Measure,
	type ScatterNamed,
	type ScatterPoint,
	type Scene,
	SURFACE,
	type Value,
} from "../src/index";
import { ROOMY, settled } from "./arbitraries";
import { owed, reach } from "./drawn";
import { anchored, of, reaches, textBoxes, texts } from "./scene";
import { offScale } from "./scene-data";
import { type Tick, ticksAlong, ticksUp } from "./scene-ticks";

export { saysWhatItSizes, sizelessHollow, sizesOff } from "./scatter-sizes";

// What the laws of a scatter read off a scene, worked out from the scene and the points alone:
// the dots it owes, its dots, which point each is of and where it lies, which names it was not
// asked for, what names cover, how many colours it wears and how many rows its legend takes.
// What it reads of the dots' sizes is in `scatter-sizes.ts`, passed on here.

/** The scene's dots. */
export const dots = (scene: Scene) => of(scene, "dot", "circle");

type Dot = ReturnType<typeof dots>[number];

/** Whether a dot is hollow: filled with the surface, ringed in its colour. */
const hollow = (d: Dot) => d.fill === SURFACE;

/** The colour a dot wears: its fill, or its ring's when it is hollow. */
const paintOf = (d: Dot) => (hollow(d) ? d.stroke : d.fill);

/** How a summary counts the points it was given: "1 point", "12 points". */
export const givenSaid = (count: number) =>
	`, ${String(count)} ${count === 1 ? "point" : "points"}`;

/** The points that can be plotted: both values numbers. */
export const plottable = (points: readonly ScatterPoint<Value>[]) =>
	points.filter((p) => settled(p.x) !== null && settled(p.y) !== null);

/**
 * How many dots a scatter may draw, read from the points given: one for every point that can be
 * plotted; with less room than `ROOMY` by `ROOMY`, that or none.
 */
export function dotsOwed(
	points: readonly ScatterPoint<Value>[],
	env: Pick<Env, "width" | "height">,
) {
	const all = plottable(points).length;
	return env.width >= ROOMY && env.height >= ROOMY ? [all] : [0, all];
}

/**
 * The names a scatter writes that it was not asked for, by their key: asked to name a list of
 * keys, a name may be left out for want of room, but each name drawn is of a point that can be
 * plotted whose key is listed. Asked by a choice instead, it lists none.
 */
export function namesUnasked(
	scene: Scene,
	points: readonly ScatterPoint<Value>[],
	named: ScatterNamed,
): string[] {
	const listed = new Set(typeof named === "string" ? [] : named);
	const asked = new Set(plottable(points).flatMap((p) => (listed.has(keyOf(p)) ? [keyOf(p)] : [])));
	return of(scene, "name", "text").flatMap((name) =>
		name.key !== undefined && asked.has(name.key) ? [] : [`${name.key ?? "no key"}: ${name.text}`],
	);
}

/** A point with every value that is not finite taken as missing. */
export const settledPoint = ({ size, ...p }: ScatterPoint<Value>): ScatterPoint<Value> => ({
	...p,
	x: settled(p.x),
	y: settled(p.y),
	...(size === undefined ? {} : { size: settled(size) }),
});

/** What a scatter's scale on one axis is made for, besides its points: the measure that reads it and the levels marked on it. */
export type Scaled = { reads: Measure; levels: readonly number[] };

/** One axis of a scatter as a law reads it: a point's value on it and a dot's place along it. */
type Axis = {
	value: (p: ScatterPoint<Value>) => number | null;
	place: (d: Dot) => number;
	of: Scaled;
};

/**
 * The dots not at their points' places: on each axis one scale (rising across, and up the
 * picture) holds every dot, paired with a point of its key, and every number the axis writes.
 * It is made for the points and the levels marked on it, in its measure, so values far closer
 * than those reach may share a place. Every point that can be plotted is owed a dot, read from
 * the points given, unless the chart is its header alone: a point with no dot is a failure.
 */
export function offTheirPoints(
	scene: Scene,
	points: readonly ScatterPoint<Value>[],
	axes: { x: Scaled; y: Scaled },
): string[] {
	const drawn = dots(scene);
	const given = owed(scene, plottable(points));
	const along = (axis: Axis, ticks: readonly Tick[]) =>
		offScale(
			drawn.map((d) => ({ key: d.key, at: axis.place(d) })),
			given.map((p) => ({ key: keyOf(p), value: settled(axis.value(p)) ?? 0 })),
			{
				span: reach([...given.map((p) => axis.value(p)), ...axis.of.levels], {
					zero: false,
					reads: axis.of.reads,
				}),
				axis: { ticks, reads: axis.of.reads },
			},
		);
	return [
		// Across from the picture's left edge; up as a height above its top, so larger is higher.
		...along({ value: (p) => p.x, place: (d) => d.cx, of: axes.x }, ticksAlong(scene, 0)),
		...along({ value: (p) => p.y, place: (d) => -d.cy, of: axes.y }, ticksUp(scene, 0)),
	];
}

/** Whether the dots wear several groups' colours with no legend to name the groups. */
export const unnamedGroups = (scene: Scene) =>
	new Set(dots(scene).map((d) => paintOf(d))).size > 1 && texts(scene, "legend").length === 0;

/** The names and reference names that reach into a dot, by their words. */
export function namesOverDots(scene: Scene, env: Env): string[] {
	const circles = dots(scene).map((d) => ({ x: d.cx, y: d.cy, r: d.r }));
	return textBoxes(scene, env.measure)
		.filter((t) => t.part === "name" || t.part === "reference")
		.filter((t) => circles.some((c) => reaches(t.box, c)))
		.map((t) => t.text);
}

/** How far a box is from a dot's edge: nothing when they touch. */
function apart(box: ReturnType<typeof anchored>, dot: Dot): number {
	const across = Math.max(box.left - dot.cx, 0, dot.cx - box.right);
	const down = Math.max(box.top - dot.cy, 0, dot.cy - box.bottom);
	return Math.max(0, Math.hypot(across, down) - dot.r);
}

/**
 * How much nearer another dot may seem than a name's own: a name's box is placed with a pixel
 * of air above and below its words, so read off its words alone each distance may be a pixel
 * off; and float error.
 */
const NEARER = 1 + 1e-6;

/**
 * The names set nearer another dot than their own, by their words: a name reads as the nearest
 * dot's, so the dot of its key (the nearest such, when several share it) must be at least as
 * near its box as any other. A name of no drawn dot's key is one too.
 */
export function namesNearerOthers(scene: Scene, env: Env): string[] {
	const all = dots(scene);
	return of(scene, "name", "text").flatMap((name) => {
		const width = env.measure(name.text, { size: name.size });
		const box = anchored(name, { width, height: name.size });
		const nearest = (list: readonly Dot[]) => Math.min(...list.map((d) => apart(box, d)));
		const own = nearest(all.filter((d) => d.key === name.key));
		const other = nearest(all.filter((d) => d.key !== name.key));
		return Number.isFinite(own) && own <= other + NEARER ? [] : [name.text];
	});
}

/** The rows the legend's words take. */
export const legendRows = (scene: Scene) =>
	new Set(textBoxes(scene, () => 0).flatMap((t) => (t.part === "legend" ? [t.box.top] : []))).size;
