import { keyOf, type ScatterPoint, type Scene, SURFACE, type Value } from "../src/index";
import { settled } from "./arbitraries";
import { dots, plottable } from "./scatter-dots";
import { noValueSaid } from "./scene";
import { offScale } from "./scene-data";

// What the laws of a scatter read of its dots' sizes: whether each filled dot is as wide as its
// size on one scale, which dots are hollow for a size they lack, and whether the chart says so.
// Passed on by `scatter-dots.ts`.

type Dot = ReturnType<typeof dots>[number];

/** Whether a dot is hollow: filled with the surface, ringed in its colour. */
const hollow = (d: Dot) => d.fill === SURFACE;

/**
 * The plain dot's radius, as the laws state it: every dot of a scatter with no sizes, and a dot
 * with no size in a sized one, is this wide, whatever its room.
 */
const PLAIN = 4;

/** The least radius of a sized dot, as the laws state it: a dot of any size above it is in proportion. */
const SMALLEST = 3;

/** Whether a point can be plotted and has no size: in a sized chart, a dot drawn hollow. */
const sizeless = (p: ScatterPoint<Value>) => settled(p.size ?? null) === null;

/**
 * Each sized point with the radius of a filled dot of its key: among points that share a key,
 * the smallest size with the smallest dot, so dots that share a key need not be told apart. A
 * point with no size is drawn hollow, apart from the sizes (`sizelessHollow`).
 */
function sizesAndRadii(scene: Scene, points: readonly ScatterPoint<Value>[]) {
	const drawn = Map.groupBy(
		dots(scene).filter((d) => !hollow(d)),
		(d) => d.key,
	);
	return [...Map.groupBy(plottable(points), (p) => keyOf(p))].flatMap(([key, group]) => {
		const sizes = group.flatMap((p) => settled(p.size ?? null) ?? []).toSorted((a, b) => a - b);
		const radii = (drawn.get(key) ?? []).map((d) => d.r).toSorted((a, b) => a - b);
		return radii.flatMap((r, i) => {
			const size = sizes[i];
			return size === undefined ? [] : [{ size, r }];
		});
	});
}

/** The value a share `p` of the way along some values in order, between two of them in proportion. */
function along(sorted: readonly number[], p: number): number {
	const at = (sorted.length - 1) * p;
	const low = sorted[Math.floor(at)] ?? 0;
	return low + ((sorted[Math.ceil(at)] ?? low) - low) * (at - Math.floor(at));
}

/**
 * The size past which a dot is no wider, as the laws state it: of 21 sizes or more, the 95th
 * percentile; of fewer, the largest size above zero that is at most four times the one under it
 * (the least above zero always is). One for sizes that are all zero.
 */
function capOf(given: readonly number[]): number {
	const sizes = given.map((size) => Math.max(0, size)).toSorted((a, b) => a - b);
	const above = sizes.filter((size) => size > 0);
	const stepped = above.filter((size, i) => i === 0 || size <= 4 * (above[i - 1] ?? 0));
	const cap = sizes.length >= 21 ? along(sizes, 0.95) : (stepped.at(-1) ?? 0);
	return cap > 0 ? cap : 1;
}

/**
 * Every way some sized dots break "a dot's area is in proportion to its size, between a least
 * and a most": each dot's radius against the root of its size as a share of the size past
 * which a dot is no wider (`capOf`), on one scale through zero, by the one checker of marks on a
 * scale (`offScale`); a dot at the least radius need only stand for a size no larger. A larger
 * size drawn as a smaller dot, sizes that differ drawn alike, and a dot off the scale the rest
 * are on are each a fault.
 */
export function areasOff(pairs: readonly { size: number; r: number }[], least: number): string[] {
	const cap = capOf(pairs.map((pair) => pair.size));
	return offScale(
		pairs.map(({ r }, i) => ({ key: String(i), at: r })),
		pairs.map(({ size }, i) => ({
			key: String(i),
			value: Math.sqrt(Math.min(1, Math.max(0, size) / cap)),
		})),
		{ span: 1, zero: 0, least },
	);
}

/**
 * Every way a scatter that says its dots are sized breaks "a dot's area is in proportion to its
 * size, between a least and a most" (`areasOff`). A scatter that does not say so draws every
 * dot one size (`saysWhatItSizes`).
 */
export function sizesOff(scene: Scene, points: readonly ScatterPoint<Value>[]): string[] {
	if (!scene.summary.includes("sized by")) return [];
	return areasOff(sizesAndRadii(scene, points), SMALLEST);
}

/**
 * What breaks the rule of a missing size, read from the points given: where the summary says
 * the dots are sized, each point that can be plotted and has no size is a hollow dot of its key
 * at the plain dot's radius (`PLAIN`), no point with a size is, and the summary counts them; where it does not, no dot is hollow and none is counted.
 * Each key whose dots break it, and the count the summary gives when it is not the count owed.
 */
export function sizelessHollow(scene: Scene, points: readonly ScatterPoint<Value>[]): string[] {
	const sized = scene.summary.includes("sized by");
	const due = Map.groupBy(
		plottable(points).filter((p) => sized && sizeless(p)),
		(p) => keyOf(p),
	);
	const drawn = Map.groupBy(
		dots(scene).filter((d) => hollow(d)),
		(d) => d.key ?? "",
	);
	const keys = new Set([...due.keys(), ...drawn.keys()]);
	const wrong = [...keys].flatMap((key) => {
		const rings = drawn.get(key) ?? [];
		const wide = rings.every((d) => Math.abs(d.r - PLAIN) < 1e-9);
		return rings.length === (due.get(key) ?? []).length && wide ? [] : [key];
	});
	const said = noValueSaid(scene.summary, "point with no size", "points with no size");
	const owedCount = [...due.values()].flat().length;
	return said === owedCount ? wrong : [...wrong, `said ${String(said)} with no size`];
}

/** Whether a scene draws its dots at one size, or says they are sized. */
export const saysWhatItSizes = (scene: Scene) =>
	scene.summary.includes("sized by") || new Set(dots(scene).map((d) => d.r)).size <= 1;
