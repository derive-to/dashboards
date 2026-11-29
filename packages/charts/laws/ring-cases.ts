import * as fc from "fast-check";
import type { ChordData, ChordNode, Value } from "../src/index";
import {
	envs,
	envsWithin,
	headers,
	measures,
	names,
	placeSlots,
	ROOMY,
	settled,
	sometimes,
	values,
} from "./arbitraries";

// The links every law of a chord and a loom is drawn from: a few things, now and then far more
// than a ring has room for, joined by links in any direction (a link back the way another came,
// a link from a thing to itself), one link for each from and to (a second is refused), and
// values as a host might send them: missing, not finite, zero, below zero, huge and tiny.
// Sometimes the host lists its things, with names, now and then a colour or a palette place of
// its own, and now and then a thing no link has.

/** A thing's key by its place. */
const keyAt = (place: number) => `k${String(place)}`;

/** How many things: a few, now and then more than a ring has room for. */
const counts = fc.oneof(
	{ weight: 6, arbitrary: fc.integer({ min: 2, max: 8 }) },
	{ weight: 1, arbitrary: fc.integer({ min: 12, max: 40 }) },
);

/** A link as two numbers that pick its ends among the things, and its value. */
const picks = (value: fc.Arbitrary<Value>) => fc.record({ a: fc.nat(), b: fc.nat(), value });

/** The links with the first of each from and to kept: a ring takes one link for each. */
const onceEach = <T extends { from: string; to: string }>(links: readonly T[]): T[] =>
	[
		...new Map(links.toReversed().map((link) => [`${link.from}\u0000${link.to}`, link])).values(),
	].toReversed();

/** How a thing the host lists may look: a name, and now and then its own colour or palette place. */
const listings = fc.record({
	label: fc.option(names, { nil: undefined }),
	color: sometimes(fc.constantFrom("#7c3aed", "--dd-series-3", "currentColor"), 7),
	slot: sometimes(placeSlots, 7),
});

type Shape = {
	count: number;
	picks: readonly { a: number; b: number; value: Value }[];
	listed: boolean;
	spare: number;
	looks: readonly {
		label: string | undefined;
		color: string | undefined;
		slot: number | undefined;
	}[];
};

/** The host's list of things: each a link names, then some no link has, each as it looks. */
function nodesOf(links: readonly { from: string; to: string }[], shape: Shape): ChordNode[] {
	const spare = Array.from({ length: shape.spare }, (_v, i) => `spare${String(i)}`);
	const keys = [...new Set(links.flatMap((link) => [link.from, link.to])), ...spare];
	return keys.map((key, i) => {
		const look = shape.looks[i % shape.looks.length];
		return {
			key,
			...(look?.label === undefined ? {} : { label: look.label }),
			...(look?.color === undefined ? {} : { color: look.color }),
			...(look?.slot === undefined ? {} : { slot: look.slot }),
		};
	});
}

/** A ring's data made from its shape. */
function dataOf(shape: Shape): ChordData<Value> {
	const links = onceEach(
		shape.picks.map((pick) => ({
			from: keyAt(pick.a % shape.count),
			to: keyAt(pick.b % shape.count),
			value: pick.value,
		})),
	);
	return shape.listed ? { links, nodes: nodesOf(links, shape) } : { links };
}

const shapes = (value: fc.Arbitrary<Value>, count: fc.Arbitrary<number>) =>
	fc.record({
		count,
		picks: fc.array(picks(value), { maxLength: 60 }),
		listed: fc.boolean(),
		spare: fc.nat({ max: 2 }),
		looks: fc.array(listings, { minLength: 1, maxLength: 6 }),
	});

/** Any ring's data, with values as a host might send them. */
export const ringsGiven = shapes(values, counts).map((shape) => dataOf(shape));

/** A ring's data of a few things, each link a count above zero, named only by key: nothing folds, every link has a mark. */
export const plainRings = shapes(
	fc.integer({ min: 1, max: 100_000 }),
	fc.integer({ min: 2, max: 6 }),
).map((shape) => dataOf({ ...shape, listed: false }));

/** The data with every value that is not finite taken as missing. */
export const settledRing = (data: ChordData<Value>): ChordData<Value> => ({
	...data,
	links: data.links.map((link) => ({ ...link, value: settled(link.value) })),
});

/** The options a ring may be drawn in: a measure that adds up, now and then one that does not. */
export const looks = fc.record({
	header: headers,
	measure: fc.oneof(
		{ weight: 8, arbitrary: measures },
		{ weight: 1, arbitrary: measures.map((m) => ({ ...m, additive: false as const })) },
	),
	slot: placeSlots,
});

/** A wide, tall picture with no header: room for a ring and every name of a few things. */
export const spacious = envsWithin([ROOMY + 400, 1600], [ROOMY + 240, 1000]);

export { envs };
