import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Hover, type HoverItem, type HoverStop, nearestItem, nearestStop } from "../src/index";

/**
 * What a pointer finds, in every renderer: the stop no other stop is nearer to, by the way the
 * scene says its stops lie (across for "x", down for "y", both for "nearest"), and nothing on a
 * scene with no stops; then, of that stop's items, the one no other is nearer to (the first of
 * two equally near), and nothing for a stop with no items. Places are whole pixels, so how far
 * each thing is is worked out here exactly, apart from the code: as a square, never a root.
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
