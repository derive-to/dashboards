import * as fc from "fast-check";
import { keyOf, type SwarmPoint, swarmChart, type Value } from "../src/index";
import {
	envs,
	headers,
	measures,
	names,
	placeSlots,
	rowsOf,
	twinless,
	values,
} from "./arbitraries";

// The swarms every law of a swarm is run over: any points (none, one, many, a crowd of hundreds
// on a narrow span, a throng of thousands; values missing or NaN; sizes or none; in no group, in
// one, in several, or some in none), in any room, sized or not, with any dots in focus, their
// ends named or not, one colour or a colour per row, and any palette place.

/** Up to eight groups, some with names long enough to crowd the names' column. */
const GROUPS = Array.from({ length: 8 }, (_v, i) =>
	i % 3 === 0 ? `Group ${String(i + 1)} with a longish name` : `Group ${String(i + 1)}`,
);

/** A point as a host might send it. */
const point = fc.record(
	{ label: names, value: values, size: fc.oneof(values, fc.integer({ min: 0, max: 50_000 })) },
	{ requiredKeys: ["label", "value"] },
);

/** A point in a group, or with an empty group's name, which is no group. */
const inGroup = fc
	.tuple(point, fc.constantFrom(...GROUPS, ""))
	.map(([p, group]) => ({ ...p, group }));

/** A crowd: hundreds of points on a narrow span, so piles fill their rows and dots stand for handfuls in small rooms. */
const crowd = fc
	.array(
		fc.record({
			label: names,
			value: fc.integer({ min: 0, max: 40 }),
			group: fc.constantFrom(...GROUPS.slice(0, 3)),
		}),
		{ minLength: 150, maxLength: 320 },
	)
	.map((list) => list.map((p, i) => ({ ...p, key: `c${String(i)}` })));

/** A throng: thousands of points, some sharing a value, so dots stand for handfuls in any room. */
const throng = fc
	.tuple(fc.integer({ min: 1000, max: 3000 }), fc.integer({ min: 1, max: 997 }), fc.boolean())
	.map(([count, step, grouped]) =>
		Array.from({ length: count }, (_v, i) => ({
			key: `t${String(i)}`,
			label: `T${String(i)}`,
			value: (i * step) % 211,
			...(grouped ? { group: GROUPS[i % 3] } : {}),
		})),
	);

/** Points of a swarm: few or many, in groups or not, a crowd, or a throng. */
const pointsOf: fc.Arbitrary<SwarmPoint<Value>[]> = fc.oneof(
	{ weight: 8, arbitrary: twinless(rowsOf(inGroup)) },
	{ weight: 6, arbitrary: twinless(rowsOf(point)) },
	{ weight: 2, arbitrary: crowd },
	{ weight: 1, arbitrary: throng },
);

/** A point with no size: a swarm drawn with no size measure is given none, as sizes with none to draw them by are refused. */
function unsized(p: SwarmPoint<Value>): SwarmPoint<Value> {
	if (p.size === undefined) return p;
	const { size: _size, ...rest } = p;
	return rest;
}

export const swarms = fc
	.record({
		points: pointsOf,
		env: envs,
		header: headers,
		measure: measures,
		sized: fc.boolean(),
		focus: fc.array(fc.nat({ max: 119 }), { maxLength: 4 }),
		label: fc.constantFrom("focus" as const, "ends" as const),
		colors: fc.constantFrom("one" as const, "group" as const),
		slot: placeSlots,
	})
	.map((given) => (given.sized ? given : { ...given, points: given.points.map(unsized) }));

export type Given = typeof swarms extends fc.Arbitrary<infer T> ? T : never;

/** The keys in focus: those of the points at some places. */
export const focusOf = (given: Given) =>
	given.focus.flatMap((i) => {
		const p = given.points[i];
		return p === undefined ? [] : [keyOf(p)];
	});

/** The options a generated swarm is drawn with. */
export const optionsOf = (given: Given) => ({
	...given.header,
	measure: given.measure,
	...(given.sized ? { size: given.measure } : {}),
	focus: focusOf(given),
	label: given.label,
	colors: given.colors,
	slot: given.slot,
});

/** The same swarm with a key of its own for every point, so a point is told from any other by key. */
export const uniquely = (given: Given): Given => ({
	...given,
	points: given.points.map((p, i) => ({ ...p, key: `u${String(i)}` })),
});

/** A generated swarm, drawn. */
export const draw = (given: Given) => swarmChart(given.points, optionsOf(given), given.env);
