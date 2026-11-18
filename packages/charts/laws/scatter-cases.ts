import * as fc from "fast-check";
import { keyOf, scatterChart } from "../src/index";
import {
	anySlots,
	colors,
	envs,
	headers,
	keyed,
	measures,
	names,
	references,
	rowsOf,
	values,
} from "./arbitraries";

// The scatters every law of a scatter is run over: any points (none, one, many; values missing
// or not finite; sizes or none; groups past the palette, or in none; a palette place or a colour
// of its own; two with one label and no key), in any room, sized or not, with any dots asked to
// be named and reference lines on either axis.

/** Up to twelve groups, some with names long enough to crowd a legend. */
const GROUPS = Array.from({ length: 12 }, (_v, i) =>
	i % 3 === 0 ? `Group ${String(i + 1)} with a longish name` : `Group ${String(i + 1)}`,
);

/** A point as a host might send it; the colour it brings, when it brings one, is a host's. */
const point = fc
	.record(
		{
			label: names,
			x: values,
			y: values,
			size: fc.oneof(values, fc.integer({ min: 0, max: 50_000 })),
			group: fc.constantFrom(...GROUPS),
			slot: anySlots,
			color: colors,
		},
		{ requiredKeys: ["label", "x", "y", "color"] },
	)
	.map(({ color, ...p }) => (color === undefined ? p : { ...p, color }));

export const scatters = fc.record({
	points: keyed(rowsOf(point)),
	env: envs,
	header: headers,
	x: measures,
	y: measures,
	sized: fc.boolean(),
	named: fc.oneof(
		fc.constantFrom("notable" as const, "all" as const),
		fc.array(fc.nat({ max: 119 }), { maxLength: 6 }),
	),
	slot: anySlots,
	xs: fc.array(references, { maxLength: 2 }),
	ys: fc.array(references, { maxLength: 2 }),
});

export type Given = typeof scatters extends fc.Arbitrary<infer T> ? T : never;

/** The dots asked to be named: a choice, or the keys of the points at some places. */
export const namedOf = (given: Given) =>
	typeof given.named === "string"
		? given.named
		: given.named.flatMap((i) => {
				const p = given.points[i];
				return p === undefined ? [] : [keyOf(p)];
			});

/** The options a generated scatter is drawn with. */
export const optionsOf = (given: Given) => ({
	...given.header,
	x: given.x,
	y: given.y,
	...(given.sized ? { size: given.y } : {}),
	named: namedOf(given),
	slot: given.slot,
	references: { x: given.xs, y: given.ys },
});

/** A generated scatter, drawn. */
export const draw = (given: Given) => scatterChart(given.points, optionsOf(given), given.env);
