import * as fc from "fast-check";
import {
	type DensityOptions,
	densityChart,
	type Env,
	type Header,
	type Measure,
	type Reference,
	type SwarmPoint,
	type Value,
} from "../src/index";
import { envs, headers, measures, placeSlots, references, values } from "./arbitraries";

// The density charts every law of one is run over: any points (none, a few, hundreds; values
// missing or NaN, huge, tiny, all alike, bunched in one band; in no group, in one, in several,
// or some in none; groups of enough values for a curve beside groups of too few), under any
// header, in any measure, with any cut-offs and any palette place, in any room.

/** Eight groups, more than the palette has colours for, one with a name long enough to be cut. */
const GROUPS = [
	"Won",
	"Lost",
	"A group with a name long enough that a legend cuts it",
	"Trial",
	"Paused",
	"East",
	"West",
	"North",
];

/** One group's values, by how they are spread. */
const spreads: fc.Arbitrary<Value[]> = fc.oneof(
	// Enough for a curve, on a narrow run of whole numbers: ties, and whole bands.
	{
		weight: 4,
		arbitrary: fc.array(fc.integer({ min: 0, max: 40 }), { minLength: 30, maxLength: 120 }),
	},
	// Enough for a curve, spread wide.
	{
		weight: 3,
		arbitrary: fc.array(fc.integer({ min: -2000, max: 90_000 }), { minLength: 30, maxLength: 90 }),
	},
	// Too few for a curve, of every hard value: missing, not a number, huge, tiny, alike.
	{ weight: 3, arbitrary: fc.array(values, { maxLength: 29 }) },
	// Right at the least count for a curve, one under and one over.
	{
		weight: 1,
		arbitrary: fc
			.constantFrom(29, 30, 31)
			.chain((count) =>
				fc.array(fc.integer({ min: 0, max: 40 }), { minLength: count, maxLength: count }),
			),
	},
	// Enough values, hard ones among them.
	{ weight: 1, arbitrary: fc.array(values, { minLength: 30, maxLength: 60 }) },
	// Nearly all in one place and a few far out: nine tenths in one band.
	{
		weight: 1,
		arbitrary: fc
			.tuple(fc.integer({ min: 30, max: 90 }), fc.integer({ min: 0, max: 50 }))
			.map(([count, at]) => [...Array.from({ length: count }, () => at), at + 400, at + 900]),
	},
	// All one value: no shape to draw.
	{
		weight: 1,
		arbitrary: fc
			.tuple(fc.integer({ min: 30, max: 60 }), fc.integer({ min: -5, max: 500 }))
			.map(([count, at]) => Array.from({ length: count }, () => at)),
	},
);

/** Some groups' values as points, group by group in the order given: a group named "" is no group. */
const pointsOf = (groups: readonly (readonly Value[])[], named: readonly string[]) =>
	groups.flatMap((list, g) =>
		list.map(
			(value, i): SwarmPoint<Value> => ({
				label: `P${String(g)}-${String(i)}`,
				value,
				...(named[g] === undefined || named[g] === "" ? {} : { group: named[g] }),
			}),
		),
	);

/** Points in some groups: none, one, two or three (what the chart is for), or up to eight. */
const grouped: fc.Arbitrary<SwarmPoint<Value>[]> = fc
	.tuple(
		fc.oneof(
			{ weight: 1, arbitrary: fc.constant<Value[][]>([]) },
			{ weight: 6, arbitrary: fc.array(spreads, { minLength: 1, maxLength: 3 }) },
			{ weight: 2, arbitrary: fc.array(spreads, { minLength: 4, maxLength: 8 }) },
		),
		fc.shuffledSubarray([...GROUPS, ""], { minLength: 8 }),
	)
	.map(([groups, named]) => pointsOf(groups, named));

/** Points in no group at all: one curve, or one median. */
const loose: fc.Arbitrary<SwarmPoint<Value>[]> = spreads.map((list) => pointsOf([list], [""]));

export type Given = {
	points: SwarmPoint<Value>[];
	env: Env;
	header: Header;
	measure: Measure;
	references: Reference[];
	slot: number | undefined;
};

export const densities: fc.Arbitrary<Given> = fc.record({
	points: fc.oneof({ weight: 5, arbitrary: grouped }, { weight: 1, arbitrary: loose }),
	env: envs,
	header: headers,
	measure: measures,
	references: fc.array(references, { maxLength: 3 }),
	slot: fc.option(placeSlots, { nil: undefined }),
});

/** The options a generated density chart is drawn with. */
export const optionsOf = (given: Given): DensityOptions => ({
	...given.header,
	measure: given.measure,
	...(given.references.length === 0 ? {} : { references: given.references }),
	...(given.slot === undefined ? {} : { slot: given.slot }),
});

/** A generated density chart, drawn. */
export const draw = (given: Given) => densityChart(given.points, optionsOf(given), given.env);
