import { keyOf, type ScatterPoint, type Scene, SURFACE, type Value } from "../src/index";
import { settled } from "./arbitraries";
import { dots, plottable } from "./scatter-dots";
import { noValueSaid } from "./scene";
import { offScale } from "./scene-data";

// What the laws of a scatter read of its dots' sizes: whether each filled dot is as wide as its
// size on one scale, which dots are hollow for a size they lack or have below zero, and whether
// the chart says so.
// Passed on by `scatter-dots.ts`.

type Dot = ReturnType<typeof dots>[number];

/** Whether a dot is hollow: filled with the surface, ringed in its colour. */
const hollow = (d: Dot) => d.fill === SURFACE;

/**
 * The plain dot's radius, as the laws state it: every dot of a scatter with no sizes, and a dot
 * with no size in a sized one, is this wide, whatever its room.
 */
const PLAIN = 4;

/** The ring of the surface a filled dot wears, as the laws state it: its colour ends half of it inside its radius. */
const SURFACE_RING = 1.5;

/** Where a dot's colour ends: a filled one's inside its surface ring, a hollow one's at the outside of its stroke. */
const colourEdge = (d: Dot) =>
	hollow(d) ? d.r + (d.strokeWidth ?? 0) / 2 : d.r - SURFACE_RING / 2;

/** The least radius of a sized dot, as the laws state it: a dot of any size above it is in proportion. */
const SMALLEST = 3;

/** Whether a point can be plotted and has no size an area can show (none, or below zero): in a sized chart, a dot drawn hollow. */
const sizeless = (p: ScatterPoint<Value>) => (settled(p.size ?? null) ?? -1) < 0;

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
		const sizes = group
			.flatMap((p) => (sizeless(p) ? [] : (settled(p.size ?? null) ?? [])))
			.toSorted((a, b) => a - b);
		const radii = (drawn.get(key) ?? []).map((d) => d.r).toSorted((a, b) => a - b);
		return radii.flatMap((r, i) => {
			const size = sizes[i];
			return size === undefined ? [] : [{ size, r }];
		});
	});
}

/** The largest size, the one a dot is drawn widest at; one for sizes that are all zero. */
const largestOf = (given: readonly number[]) => Math.max(0, ...given) || 1;

/**
 * Every way some sized dots break "a dot's area is in proportion to its size, from zero up to the
 * largest size": each dot's radius against the root of its size as a share of the largest, on
 * one scale through zero, by the one checker of marks on a scale (`offScale`); a dot at the least
 * radius need only stand for a size no larger. A larger size drawn as a smaller dot, sizes that
 * differ drawn alike (as a cap draws them), and a dot off the scale the rest are on are each a
 * fault.
 */
export function areasOff(pairs: readonly { size: number; r: number }[], least: number): string[] {
	const largest = largestOf(pairs.map((pair) => pair.size));
	return offScale(
		pairs.map(({ r }, i) => ({ key: String(i), at: r })),
		pairs.map(({ size }, i) => ({ key: String(i), value: Math.sqrt(Math.max(0, size) / largest) })),
		{ span: 1, zero: 0, least },
	);
}

/**
 * Every way a scatter that says its dots are sized breaks "a dot's area is in proportion to its
 * size, up to the largest, never under a least radius" (`areasOff`). A scatter that does not say
 * so draws every dot one size (`saysWhatItSizes`).
 */
export function sizesOff(scene: Scene, points: readonly ScatterPoint<Value>[]): string[] {
	if (!scene.summary.includes("sized by")) return [];
	return areasOff(sizesAndRadii(scene, points), SMALLEST);
}

/** How many points a summary says were drawn hollow for want of a size: "Drawn hollow, no Tickets: 2 points". */
const hollowCount = (summary: string) =>
	Number(/Drawn hollow, no [^:]*: (?<count>[\d,]+) points?\./u.exec(summary)?.groups?.count ?? 0);

/** The points a summary names as drawn hollow for a size below zero: "Drawn hollow, Tickets below zero: A, −5". */
const belowSaid = (summary: string) => /Drawn hollow, [^:]* below zero: /u.test(summary);

/**
 * What breaks the rule of a size that cannot be drawn, read from the points given: where the
 * summary says the dots are sized, each point that can be plotted and has no size, or one below
 * zero, is a hollow dot of its key at the plain dot's radius (`PLAIN`: its ring ends where a plain
 * filled dot's colour does), no point with a size is,
 * the summary counts those with none apart from any with no value, and says it of those below
 * zero; where it does not, no dot is hollow and none is said. Each key whose dots break it, and
 * what the summary says when it is not what is owed.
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
		// A ring at the plain radius ends where a plain filled dot's colour does.
		const wide = rings.every((d) => Math.abs(colourEdge(d) - (PLAIN - SURFACE_RING / 2)) < 1e-9);
		return rings.length === (due.get(key) ?? []).length && wide ? [] : [key];
	});
	const owing = [...due.values()].flat();
	const none = owing.filter((p) => settled(p.size ?? null) === null).length;
	const below = owing.length > none;
	const said = hollowCount(scene.summary);
	return [
		...wrong,
		...(said === none ? [] : [`said ${String(said)} with no size, not ${String(none)}`]),
		...(belowSaid(scene.summary) === below ? [] : [`said a size below zero wrongly`]),
		...(noValueSaid(scene.summary, "point with no size", "points with no size") === 0
			? []
			: ["counted points with a value under no value"]),
	];
}

/** Whether a scene draws its dots at one size, or says they are sized. */
export const saysWhatItSizes = (scene: Scene) =>
	scene.summary.includes("sized by") || new Set(dots(scene).map((d) => d.r)).size <= 1;
