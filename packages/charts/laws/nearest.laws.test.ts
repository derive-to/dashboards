import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type Hover,
	type HoverItem,
	type HoverStop,
	measure,
	nearestItem,
	nearestStop,
	partsChart,
	type Scene,
	treemapChart,
} from "../src/index";
import { coveredReading, heldStop } from "../src/scene/nearest";
import { roomyEnvs } from "./arbitraries";
import { of } from "./scene";

/**
 * What a pointer finds, in every renderer: the stop no other stop is nearer to, by the way the
 * scene says its stops lie (across for "x", down for "y", both for "nearest"), and nothing on a
 * scene with no stops; then, of that stop's items, the one no other is nearer to (the first of
 * two equally near), and nothing for a stop with no items. Places are whole pixels, so how far
 * each thing is is worked out here exactly, apart from the code: as a square, never a root.
 *
 * A stop that stands for a place is found anywhere in it, whatever centre is nearer: a pointer
 * inside a treemap's cell finds that cell, inside a parts bar's segment that segment (a flow's
 * ribbons, bars and labels have laws of their own). Where no stop has a place to hold a pointer,
 * or stops have only bands and none holds it or the nearest's own does, the nearest is found
 * without asking the others: always the stop the whole search finds.
 */

/** A place on a picture, in whole pixels, and past its edges; often a few pixels apart, so two things are as near. */
const place = fc.oneof(fc.integer({ min: -400, max: 1600 }), fc.integer({ min: 0, max: 3 }));

const items: fc.Arbitrary<HoverItem[]> = fc.array(
	fc
		.record({ key: fc.string({ maxLength: 4 }), x: place, y: place })
		.map((item): HoverItem => ({ ...item, label: item.key, value: "1", color: "--dd-series-1" })),
	{ maxLength: 6 },
);

const stops: fc.Arbitrary<HoverStop[]> = fc.array(
	fc
		.record({ key: fc.string({ maxLength: 4 }), x: place, y: place, items })
		.map((stop): HoverStop => ({ ...stop, title: stop.key })),
	{ maxLength: 12 },
);

const hovers: fc.Arbitrary<Hover> = fc.record({
	snap: fc.constantFrom("x" as const, "y" as const, "nearest" as const),
	stops,
});

const pointers = fc.record({ x: place, y: place });

/** A box on a picture, in whole pixels. */
const box = fc.record({
	x: place,
	y: place,
	width: fc.integer({ min: 0, max: 600 }),
	height: fc.integer({ min: 0, max: 600 }),
});

/** Stops each of which may have a band, boxes, an outline or a dot's radius to hold a pointer. */
const holding: fc.Arbitrary<HoverStop[]> = fc.array(
	fc
		.record(
			{
				key: fc.string({ maxLength: 4 }),
				x: place,
				y: place,
				band: box,
				boxes: fc.array(box, { maxLength: 2 }),
				outline: fc.array(fc.tuple(place, place), { minLength: 3, maxLength: 5 }),
				r: fc.integer({ min: 0, max: 40 }),
			},
			{ requiredKeys: ["key", "x", "y"] },
		)
		.map((stop): HoverStop => ({ ...stop, title: stop.key, items: [] })),
	{ maxLength: 12 },
);

/** Hovers whose stops hold a pointer: none of them, only by bands and boxes, or by outlines and dots too. */
const holdingHovers: fc.Arbitrary<Hover> = fc.record({
	snap: fc.constantFrom("x" as const, "y" as const, "nearest" as const),
	stops: fc.oneof(
		stops,
		holding.map((list) => list.map(({ outline: _o, r: _r, ...stop }) => stop)),
		holding,
	),
});

type At = { x: number; y: number };

/** How far a stop is from a pointer, squared, by the scene's snap. */
function farness(snap: Hover["snap"], stop: At, at: At): number {
	const across = (stop.x - at.x) ** 2;
	const down = (stop.y - at.y) ** 2;
	if (snap === "x") return across;
	return snap === "y" ? down : across + down;
}

/** The place in a list of the first thing nearest a pointer; -1 for an empty list. */
function firstNearest(things: readonly At[], far: (thing: At) => number): number {
	const least = Math.min(...things.map((thing) => far(thing)));
	return things.findIndex((thing) => far(thing) === least);
}

/**
 * What is wrong with the stop found: one that is not among the scene's stops, none found on a
 * scene with stops, and every stop nearer the pointer than it.
 */
function missed(hover: Hover, at: At, found: HoverStop | undefined): string[] {
	if (found === undefined)
		return hover.stops.map((stop) => `none found, though ${stop.key} is there`);
	const far = (stop: At) => farness(hover.snap, stop, at);
	return [
		...(hover.stops.includes(found) ? [] : [`${found.key} is not a stop of the scene`]),
		...hover.stops.filter((stop) => far(stop) < far(found)).map((stop) => `${stop.key} is nearer`),
	];
}

/** A stop's items; none when no stop is found. */
const itemsOf = (stop: HoverStop | undefined) => stop?.items ?? [];

describe("the pointer", () => {
	it("finds a stop no other stop is nearer to, by the scene's snap, and none on a scene with no stops", () => {
		fc.assert(
			fc.property(hovers, pointers, (hover, at) => {
				const found = nearestStop(hover, at.x, at.y);
				expect(missed(hover, at, found)).toEqual([]);
				expect(found === undefined).toBe(hover.stops.length === 0);
			}),
		);
	});

	it("finds the stop the whole search finds, however its stops hold a pointer", () => {
		fc.assert(
			fc.property(holdingHovers, pointers, (hover, at) => {
				const whole = coveredReading(hover.stops, heldStop(hover, at.x, at.y), at.x, at.y);
				expect(nearestStop(hover, at.x, at.y)).toBe(whole);
			}),
			{ numRuns: 1000 },
		);
	});

	it("chooses, of the stop it finds, the item nearest it (the first of two as near), and none for a stop with no items", () => {
		fc.assert(
			fc.property(hovers, pointers, (hover, at) => {
				const given = itemsOf(nearestStop(hover, at.x, at.y));
				const nearest = firstNearest(given, (item) => farness("nearest", item, at));
				expect(nearestItem(given, at)).toBe(given[nearest]);
			}),
		);
	});
});

/** Shares of a box's width and height: where in a mark a pointer is put. */
const within = fc.array(
	fc.record({
		u: fc.double({ min: 0.02, max: 0.98, noNaN: true }),
		v: fc.double({ min: 0.02, max: 0.98, noNaN: true }),
	}),
	{ minLength: 1, maxLength: 4 },
);

/** Some values above zero, each its own part by key: a few large and many small, so sizes differ widely. */
const valued = fc
	.array(fc.oneof(fc.integer({ min: 1, max: 40 }), fc.integer({ min: 200, max: 90_000 })), {
		minLength: 1,
		maxLength: 30,
	})
	.map((values) =>
		values.map((value, i) => ({ key: `k${String(i)}`, label: `Part ${String(i)}`, value })),
	);

const visits = measure("Visits");

/** Every mark of a part whose key the pointer does not find, put at some places inside it. */
function foundElsewhere(
	scene: Scene,
	part: "cell" | "bar",
	places: readonly { u: number; v: number }[],
): string[] {
	const hover = scene.hover ?? { snap: "nearest" as const, stops: [] };
	return of(scene, part, "rect").flatMap((rect) =>
		places.flatMap(({ u, v }) => {
			const x = rect.x + u * rect.width;
			const y = rect.y + v * rect.height;
			const found = nearestStop(hover, x, y)?.key;
			return found === rect.key
				? []
				: [`${String(rect.key)} at ${String(x)},${String(y)} finds ${String(found)}`];
		}),
	);
}

describe("a pointer inside a place", () => {
	it("finds the treemap cell it is in, whatever cell's centre is nearer", () => {
		fc.assert(
			fc.property(valued, roomyEnvs, within, (rows, env, places) => {
				const scene = treemapChart(rows, { measure: visits }, env);
				expect(foundElsewhere(scene, "cell", places)).toEqual([]);
			}),
		);
	});

	it("finds the parts bar's segment it is in, however thin its neighbour", () => {
		fc.assert(
			fc.property(valued, roomyEnvs, within, (rows, env, places) => {
				const scene = partsChart(rows, { measure: visits }, env);
				expect(foundElsewhere(scene, "bar", places)).toEqual([]);
			}),
		);
	});
});
