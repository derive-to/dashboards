import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type Box,
	type Hover,
	type HoverItem,
	type HoverStop,
	heldNodes,
	litNodes,
	nearestStop,
	type Scene,
	type SceneNode,
	SURFACE,
} from "../src/index";

/**
 * A chart whose marks cross is read one stop at a time (`Hover.isolate`). Under a pointer or
 * held, a stop of such a chart draws a veil over its whole plot and then, over the veil, every
 * mark of the scene keyed by the stop or by a key it names, wherever in the scene the mark lies:
 * in the scene's order, as strong as it was, and still cut to every box it was cut to. Where its
 * outlines and dots overlap, a pointer finds the one drawn last. A chart that does not isolate
 * is untouched: it lights and fades as if the scene had no marks to draw again, and a pointer
 * finds the nearest of the shapes that hold it.
 *
 * No kind sets `isolate` here: the scenes are made of marks given as a tree of keys, so what is
 * owed is worked out from that tree and never from the scene.
 */

const KEYS = ["a", "b", "c", "d", "e"] as const;
const keys = fc.constantFrom(...KEYS);
const CLIPS: readonly Box[] = [
	{ x: 0, y: 0, width: 50, height: 50 },
	{ x: 10, y: 10, width: 80, height: 40 },
];

/** A mark as it is given: a key or none, how strong it is, and for a group what it holds and is cut to. */
type Given = {
	key: string | undefined;
	opacity: number | undefined;
	clip?: Box | undefined;
	holds?: readonly Given[];
};

const some = <T>(one: fc.Arbitrary<T>) => fc.option(one, { nil: undefined });
const own = { key: some(keys), opacity: some(fc.constantFrom(0.25, 0.5)) };

/** Marks in groups in groups, any of them keyed: a key on a group is the key of all it holds. */
const { marks } = fc.letrec<{ mark: Given; marks: Given[] }>((tie) => ({
	mark: fc.oneof(
		{ depthSize: "small" },
		fc.record(own),
		fc.record({ ...own, clip: some(fc.constantFrom(...CLIPS)), holds: tie("marks") }),
	),
	marks: fc.array(tie("mark"), { maxLength: 5 }),
}));

/** A given mark as a node. A mark that is no group is written with where it lies in the tree ("2.0.1"). */
const nodeOf = (mark: Given, at: string): SceneNode => {
	const shared = {
		...(mark.key === undefined ? {} : { key: mark.key }),
		...(mark.opacity === undefined ? {} : { opacity: mark.opacity }),
	};
	if (mark.holds === undefined) return { kind: "path", d: at, ...shared };
	const children = mark.holds.map((one, i) => nodeOf(one, `${at}.${String(i)}`));
	return {
		kind: "group",
		children,
		...shared,
		...(mark.clip === undefined ? {} : { clip: mark.clip }),
	};
};

/** A mark that is no group, as drawn: where it lies, how strong, and the boxes that cut it, outermost first. */
type Leaf = { at: string; strength: number; clips: readonly Box[] };
/** A leaf with every key over it: its own and those of the groups it is in. */
type Owed = Leaf & { keys: readonly string[] };

/** Every mark that is no group under a given mark, with what the groups over it give it. */
function leavesOf(mark: Given, above: Owed): Owed[] {
	const here: Owed = {
		at: above.at,
		strength: above.strength * (mark.opacity ?? 1),
		clips: mark.clip === undefined ? above.clips : [...above.clips, mark.clip],
		keys: mark.key === undefined ? above.keys : [...above.keys, mark.key],
	};
	if (mark.holds === undefined) return [here];
	return mark.holds.flatMap((one, i) => leavesOf(one, { ...here, at: `${here.at}.${String(i)}` }));
}

/** What is owed over the veil: the given marks keyed by one of some keys, themselves or by a group they are in. */
const owedOf = (all: readonly Given[], wanted: readonly string[]): Leaf[] =>
	all
		.flatMap((mark, i) => leavesOf(mark, { at: String(i), strength: 1, clips: [], keys: [] }))
		.filter((leaf) => leaf.keys.some((key) => wanted.includes(key)))
		.map(({ at, strength, clips }) => ({ at, strength, clips }));

/** The marks that are no group among some nodes, read as they are drawn. */
const drawnOf = (nodes: readonly SceneNode[], above: Omit<Leaf, "at">): Leaf[] =>
	nodes.flatMap((node) => {
		const strength = above.strength * (node.opacity ?? 1);
		if (node.kind !== "group") return [{ ...above, strength, at: "d" in node ? node.d : "" }];
		const clips = node.clip === undefined ? above.clips : [...above.clips, node.clip];
		return drawnOf(node.children, { strength, clips });
	});

const PLOT: Box = { x: 20, y: 10, width: 160, height: 100 };
const OWN: Box = { x: 40, y: 20, width: 60, height: 30 };

const item = (key: string): HoverItem => ({
	key,
	label: key,
	value: "1",
	color: "--dd-series-1",
	x: 0,
	y: 0,
});

/** A stop as a chart might write one: keyed, naming other keys or none, with or without a band, a plot, values. */
const stops: fc.Arbitrary<HoverStop> = fc
	.record({
		key: keys,
		alone: some(fc.subarray([...KEYS])),
		band: some(fc.constant({ x: 20, y: 30, width: 160, height: 20 })),
		plot: some(fc.constant(OWN)),
		items: fc.subarray(["v", "w", "z"]).map((names) => names.map((name) => item(name))),
	})
	.map(({ key, items, alone, band, plot }) => ({
		key,
		x: 100,
		y: 40,
		title: key,
		items,
		...(alone === undefined ? {} : { alone }),
		...(band === undefined ? {} : { band }),
		...(plot === undefined ? {} : { plot }),
	}));

/** A scene of the given marks, with one stop, which isolates or does not. */
const sceneOf = (all: readonly Given[], stop: HoverStop, isolate: boolean): Scene => ({
	width: 200,
	height: 120,
	plot: PLOT,
	summary: "",
	nodes: all.map((mark, i) => nodeOf(mark, String(i))),
	hover: { snap: "nearest", stops: [stop], ...(isolate ? { isolate } : {}) },
});

/** The veil over a box: the surface's colour at some strength short of hiding what is under it. */
const veilOver = (box: Box, opacity: unknown) => ({
	kind: "rect",
	part: "guide",
	...box,
	fill: SURFACE,
	opacity,
});

describe("a stop of a chart that isolates", () => {
	it("draws a veil over its whole plot, and over it exactly the marks keyed by it or by a key it names, in order, as strong and cut as they were", () => {
		fc.assert(
			fc.property(marks, stops, (all, stop) => {
				const [veil, ...over] = litNodes(sceneOf(all, stop, true), stop);
				expect(veil).toEqual(veilOver(stop.plot ?? PLOT, expect.any(Number)));
				expect(veil?.opacity).toBeGreaterThan(0);
				expect(veil?.opacity).toBeLessThan(1);
				expect(drawnOf(over, { strength: 1, clips: [] })).toEqual(
					owedOf(all, [stop.key, ...(stop.alone ?? [])]),
				);
			}),
		);
	});

	it("is drawn the same held as under a pointer, whichever of its values are held and whether or not it has a band", () => {
		fc.assert(
			fc.property(marks, stops, fc.nat({ max: 3 }), (all, stop, count) => {
				const scene = sceneOf(all, stop, true);
				const lit = litNodes(scene, stop);
				expect(heldNodes(scene, stop)).toEqual(lit);
				expect(heldNodes(scene, stop, stop.items.slice(0, count))).toEqual(lit);
			}),
		);
	});
});

/** Where a text lies, as given: inside the plot, or outside it on one side, written toward that side. */
const PLACES = {
	inside: { x: 100, y: 60, anchor: "middle", baseline: "middle" },
	left: { x: 14, y: 60, anchor: "end", baseline: "middle" },
	right: { x: 186, y: 60, anchor: "start", baseline: "middle" },
	above: { x: 100, y: 8, anchor: "middle", baseline: "alphabetic" },
	below: { x: 100, y: 112, anchor: "middle", baseline: "hanging" },
} as const;
const sides = fc.constantFrom<keyof typeof PLACES>("inside", "left", "right", "above", "below");

describe("a name of a chart that isolates", () => {
	it("is drawn again over the veil where it lies inside the veil's box, and left out where it lies wholly outside, at full strength already", () => {
		fc.assert(
			fc.property(
				fc.array(fc.record({ key: keys, place: sides, text: fc.string({ maxLength: 3 }) }), {
					maxLength: 6,
				}),
				keys,
				(given, key) => {
					const stop: HoverStop = { key, x: 100, y: 60, title: key, items: [] };
					const texts = given.map(
						(one): SceneNode => ({
							kind: "text",
							key: one.key,
							text: one.text,
							size: 2,
							fill: "--dd-ink",
							...PLACES[one.place],
						}),
					);
					const scene: Scene = {
						width: 200,
						height: 120,
						plot: PLOT,
						summary: "",
						nodes: texts,
						hover: { snap: "nearest", stops: [stop], isolate: true },
					};
					const owed = texts.filter(
						(_t, i) => given[i]?.key === key && given[i]?.place === "inside",
					);
					expect(litNodes(scene, stop).slice(1)).toEqual(owed);
				},
			),
		);
	});
});

describe("a stop of a chart that does not isolate", () => {
	it("lights and fades as if the scene had no marks to draw again: no veil under a pointer, and none held without a band", () => {
		fc.assert(
			fc.property(marks, stops, (all, stop) => {
				const scene = sceneOf(all, stop, false);
				const { nodes: _marks, ...bare } = scene;
				const lit = litNodes(scene, stop);
				expect(lit).toEqual(litNodes(bare, stop));
				expect(lit.filter((node) => node.kind === "rect" && node.fill === SURFACE)).toEqual([]);
				expect(heldNodes(scene, stop)).toEqual(heldNodes(bare, stop));
				expect(heldNodes(scene, stop).length).toBe(stop.band === undefined ? 0 : 1);
			}),
		);
	});
});

// The pointer. Boxes lie on even pixels and a pointer on odd ones, so it is never on an edge and
// never just as far as a dot's radius: what holds it is worked out here exactly, apart from the
// code. An outline is a box's four corners, so whether it holds a pointer needs no ray.

const even = fc.integer({ min: 0, max: 60 }).map((n) => n * 2);
const odd = fc.integer({ min: -2, max: 62 }).map((n) => n * 2 + 1);
const boxes = fc.record({ x: even, y: even, width: even, height: even });

/** A stop as given: its place, and the box of its outline, its band and its dot's radius where it has them. */
type Placed = { x: number; y: number; shape?: Box; band?: Box; r?: number };

const shaped: fc.Arbitrary<Placed> = fc.record(
	{ x: even, y: even, shape: boxes, r: fc.integer({ min: 0, max: 30 }) },
	{ requiredKeys: ["x", "y"] },
);
const banded: fc.Arbitrary<Placed> = fc.record(
	{ x: even, y: even, shape: boxes, band: boxes },
	{ requiredKeys: ["x", "y", "band"] },
);

/** Mostly stops found by an outline or a dot, which often overlap; now and then one with a band. */
const placed = fc.array(
	fc.oneof({ weight: 5, arbitrary: shaped }, { weight: 1, arbitrary: banded }),
	{ minLength: 1, maxLength: 10 },
);

const snaps = fc.constantFrom("x" as const, "y" as const, "nearest" as const);
const pointers = fc.record({ x: odd, y: odd });

type At = { x: number; y: number };

const corners = (box: Box): [number, number][] => [
	[box.x, box.y],
	[box.x + box.width, box.y],
	[box.x + box.width, box.y + box.height],
	[box.x, box.y + box.height],
];

const stopOf = (one: Placed, i: number): HoverStop => ({
	key: String(i),
	x: one.x,
	y: one.y,
	title: String(i),
	items: [],
	...(one.shape === undefined ? {} : { outline: corners(one.shape) }),
	...(one.band === undefined ? {} : { band: one.band }),
	...(one.r === undefined ? {} : { r: one.r }),
});

/** Whether a box holds a pointer that is on none of its edges. */
const inside = (box: Box | undefined, at: At) =>
	box !== undefined &&
	at.x > box.x &&
	at.x < box.x + box.width &&
	at.y > box.y &&
	at.y < box.y + box.height;

/** Whether a stop's dot holds a pointer, by whole numbers squared. */
const onDot = (one: Placed, at: At) =>
	one.r !== undefined && (one.x - at.x) ** 2 + (one.y - at.y) ** 2 < one.r ** 2;

/** How far a stop is from a pointer, squared, by the scene's snap. */
function farness(snap: Hover["snap"], stop: At, at: At): number {
	const across = (stop.x - at.x) ** 2;
	const down = (stop.y - at.y) ** 2;
	if (snap === "x") return across;
	return snap === "y" ? down : across + down;
}

/** The places in a list of the stops a pointer may find: those whose band holds it, else whose outline or dot does, else all. */
function holders(
	all: readonly Placed[],
	at: At,
): { places: number[]; by: "band" | "shape" | "all" } {
	const places = all.map((_one, i) => i);
	const inBand = places.filter((i) => inside(all[i]?.band, at));
	if (inBand.length > 0) return { places: inBand, by: "band" };
	const inShape = places.filter((i) => inside(all[i]?.shape, at) || onDot(all[i] ?? at, at));
	return inShape.length > 0 ? { places: inShape, by: "shape" } : { places, by: "all" };
}

/** What is wrong with the place of the stop found, where the nearest of some is owed: not one of them, or one of them is nearer. */
function notNearest(
	all: readonly Placed[],
	among: readonly number[],
	found: number,
	far: (one: At) => number,
) {
	const reach = far(all[found] ?? { x: Number.NaN, y: Number.NaN });
	return [
		...(among.includes(found) ? [] : [`${String(found)} is not among ${among.join(" ")}`]),
		...among
			.filter((i) => far(all[i] ?? { x: 0, y: 0 }) < reach)
			.map((i) => `${String(i)} is nearer`),
	];
}

/** What is wrong with the stop a pointer found on stops given, in a chart that isolates or does not. */
function wrong(all: readonly Placed[], at: At, how: { snap: Hover["snap"]; isolate: boolean }) {
	const hover: Hover = {
		snap: how.snap,
		stops: all.map((one, i) => stopOf(one, i)),
		...(how.isolate ? { isolate: how.isolate } : {}),
	};
	const stop = nearestStop(hover, at.x, at.y);
	const found = stop === undefined ? -1 : hover.stops.indexOf(stop);
	const { places, by } = holders(all, at);
	if (how.isolate && by === "shape")
		return found === places.at(-1)
			? []
			: [`${String(found)} is not the last of ${places.join(" ")}`];
	return notNearest(all, places, found, (one) => farness(how.snap, one, at));
}

describe("a pointer on a chart whose outlines and dots overlap", () => {
	it("finds the last, in the order of stops, of those that hold it in a chart that isolates; a band that holds it first, and the nearest stop where nothing does", () => {
		fc.assert(
			fc.property(placed, pointers, snaps, (all, at, snap) => {
				expect(wrong(all, at, { snap, isolate: true })).toEqual([]);
			}),
			{ numRuns: 1000 },
		);
	});

	it("finds the nearest of those that hold it in a chart that does not, as before", () => {
		fc.assert(
			fc.property(placed, pointers, snaps, (all, at, snap) => {
				expect(wrong(all, at, { snap, isolate: false })).toEqual([]);
			}),
			{ numRuns: 1000 },
		);
	});
});
