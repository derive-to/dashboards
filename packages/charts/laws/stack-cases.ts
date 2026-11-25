import * as fc from "fast-check";
import {
	type Env,
	type Header,
	type Measure,
	measure,
	type Scene,
	type StackArrange,
	type StackData,
	type StackPart,
	type StackRow,
	stackChart,
} from "../src/index";
import {
	colors,
	envs,
	headers,
	measures,
	names,
	placeSlots,
	rowsOf,
	settled,
	twinless,
	values,
} from "./arbitraries";

// What a stack's laws draw: rows and parts as a host might send them (none, one, more parts
// than the palette, a host's own Other among them, rows Other too, two rows with one label),
// values missing, not finite, zero and below zero, a row's list short of the parts, in any
// measure (one that does not add up among them), every way of standing and either order.

/** A stack's input and where it is drawn, as a law reads it. */
export type Given = {
	data: StackData<number | null>;
	env: Env;
	header: Header;
	measure: Measure;
	arrange: StackArrange | undefined;
	sort: "given" | "value" | undefined;
};

/** A part: any name, sometimes Other, sometimes a slot or a colour of its own. Every part has a key of its own. */
const part = fc.record({
	label: names,
	other: fc.option(fc.constant(true), { nil: undefined, freq: 8 }),
	slot: fc.option(placeSlots, { nil: undefined, freq: 3 }),
	color: colors,
});

/** A few parts, past the palette's six at times. */
const partLists: fc.Arbitrary<StackPart[]> = fc
	.array(part, { minLength: 0, maxLength: 9 })
	.map((list) =>
		list.map(({ label, other, slot, color }, i) => ({
			label,
			key: `p${String(i)}`,
			...(other === undefined ? {} : { other }),
			...(slot === undefined ? {} : { slot }),
			...(color === undefined ? {} : { color }),
		})),
	);

/** A row: any name, sometimes Other. Two may share a name, never a key: a stack refuses twin rows. */
const row = fc
	.record({ label: names, other: fc.option(fc.constant(true), { nil: undefined, freq: 10 }) })
	.map(({ label, other }): StackRow => ({ label, ...(other === undefined ? {} : { other }) }));

/** A row's values, one a part, sometimes fewer: the rest are missing. */
const valueRows = (parts: number, rows: number) =>
	fc.array(fc.array(values, { minLength: 0, maxLength: parts }), {
		minLength: rows,
		maxLength: rows,
	});

/** Values above zero alone, sometimes huge: what a stack most often holds. */
const plainRows = (parts: number, rows: number) =>
	fc.array(fc.array(fc.integer({ min: 1, max: 90_000 }), { minLength: parts, maxLength: parts }), {
		minLength: rows,
		maxLength: rows,
	});

/** Rows and parts, and a value for each, as a host might send them, or plain. */
const stacks: fc.Arbitrary<StackData<number | null>> = fc
	.record({ rows: twinless(rowsOf(row)), parts: partLists, plain: fc.boolean() })
	.chain(({ rows, parts, plain }) =>
		(plain ? plainRows(parts.length, rows.length) : valueRows(parts.length, rows.length)).map(
			(table): StackData<number | null> => ({ rows, parts, values: table }),
		),
	);

export const stackCases: fc.Arbitrary<Given> = fc.record({
	data: stacks,
	env: envs,
	header: headers,
	measure: measures,
	arrange: fc.constantFrom(undefined, "stacked" as const, "share" as const, "grouped" as const),
	sort: fc.constantFrom(undefined, "given" as const, "value" as const),
});

/** The same stack with every row keyed apart, so a stop names one row. */
export const apart: fc.Arbitrary<Given> = stackCases.map((given) => ({
	...given,
	data: { ...given.data, rows: given.data.rows.map((r, i) => ({ ...r, key: `r${String(i)}` })) },
}));

/** The chart a case draws. */
export const chartOf = (given: Given): Scene =>
	stackChart(
		given.data,
		{
			...given.header,
			measure: given.measure,
			...(given.arrange === undefined ? {} : { arrange: given.arrange }),
			...(given.sort === undefined ? {} : { sort: given.sort }),
		},
		given.env,
	);

/** The case with every value that is not finite taken as missing. */
export const settledOf = (given: Given): Given => ({
	...given,
	data: { ...given.data, values: given.data.values.map((list) => list.map((v) => settled(v))) },
});

/** How the bars stand, as owed: a measure that does not add up stands side by side, whatever is asked. */
export const standing = (given: Given): StackArrange =>
	given.measure.additive === false ? "grouped" : (given.arrange ?? "stacked");

/** A value given, finite, or none. */
export const valueAt = (given: Given, r: number, p: number): number | null =>
	settled(given.data.values[r]?.[p] ?? null);

/** Whether the data has a value to draw: above zero in a stack, any finite one side by side. */
export const someOf = (given: Given) =>
	given.data.parts.length > 0 &&
	given.data.rows.some((_r, i) =>
		given.data.parts.some((_p, j) => {
			const value = valueAt(given, i, j);
			return value !== null && (value > 0 || standing(given) === "grouped");
		}),
	);

/**
 * A stack of a measure that does not add up with more parts than the palette has colours, so
 * some are left out: rows "R0" on, parts "P0" on, so a name on a line reads back to one thing.
 */
export const pastCases: fc.Arbitrary<Given> = fc
	.record({
		rows: fc.integer({ min: 1, max: 8 }),
		parts: fc.integer({ min: 7, max: 10 }),
		values: fc.array(fc.array(values, { minLength: 10, maxLength: 10 }), {
			minLength: 8,
			maxLength: 8,
		}),
		env: envs,
	})
	.map(({ rows, parts, values: table, env }) => ({
		data: {
			rows: Array.from({ length: rows }, (_r, r) => ({ label: `R${String(r)}` })),
			parts: Array.from({ length: parts }, (_p, p) => ({ label: `P${String(p)}` })),
			values: table.slice(0, rows).map((list) => list.slice(0, parts)),
		},
		env,
		header: {},
		measure: measure("Churn", { percent: true }),
		arrange: undefined,
		sort: undefined,
	}));
