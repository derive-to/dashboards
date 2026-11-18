import * as fc from "fast-check";
import {
	type CalcAlias,
	type FormulaNode,
	type MeasureAlias,
	type MeasureDef,
	type Model,
	type Numeric,
	shareOf,
	validateModel,
	type WireFilter,
	type WireQuery,
} from "../src/index";
import type { DataRow } from "../src/oracle/index";

/**
 * The small world the additive laws run in: sales with a team, a region and a day, every kind
 * of measure under every merge, formulas of every shape over them, and rows with nulls.
 * Amounts are exact at two places and scores are floats. Every constant a formula multiplies
 * by is a whole number, so of all its cells only a quotient is rounded.
 */

type Merge = MeasureDef["merge"];
type Over = "sum" | "min" | "max" | "avg";
/** A measure of the world: its name in the model, its kind in words, and its definition. */
export type Drawn = { name: string; kind: string; def: MeasureDef };

const MERGES: readonly Merge[] = ["sum", "min", "max", "none"];
const EXACT: Numeric = { scale: 2, stored: "minor_units" };
const TEAM_A: WireFilter = { member: "sale.team", op: "equals", values: ["a"] };

const over =
	(kind: Over, numeric: Numeric, where?: WireFilter) =>
	(merge: Merge): MeasureDef => ({
		kind,
		of: numeric === "float" ? "score" : "cents",
		numeric,
		merge,
		...(where === undefined ? {} : { where }),
	});

/** Each kind, over the exact column and the float one, and with a filter of its own. */
const KINDS: readonly (readonly [string, (merge: Merge) => MeasureDef])[] = [
	["count", (merge) => ({ kind: "count", merge })],
	["count", (merge) => ({ kind: "count", where: TEAM_A, merge })],
	["distinct", (merge) => ({ kind: "count", distinct: "buyer", merge })],
	...(["sum", "min", "max", "avg"] as const).flatMap((kind) => [
		[kind, over(kind, EXACT)] as const,
		[kind, over(kind, "float")] as const,
		[kind, over(kind, EXACT, TEAM_A)] as const,
	]),
	["percentile", (merge) => ({ kind: "percentile", of: "score", p: 50, merge })],
	["ratio", (merge) => ({ kind: "ratio", numerator: "amount", denominator: "rows", merge })],
];

/** Every kind under every merge, whether or not the model check accepts it. */
export const MEASURES: readonly Drawn[] = KINDS.flatMap(([kind, of], i) =>
	MERGES.map((merge) => ({ name: `k${i}_${merge}`, kind, def: of(merge) })),
);

/** A model of one source with the given measures, beside a count of rows and a sum of amounts. */
export function modelOf(measures: readonly Drawn[]): Model {
	return {
		version: 1,
		tenant: { keys: ["org"] },
		sources: {
			sale: {
				table: "sale",
				in: "main",
				key: ["id"],
				time: "at",
				tenant: { columns: { org: "org_id" } },
				policy: "all",
				measures: {
					rows: { kind: "count", merge: "sum" },
					amount: { kind: "sum", of: "cents", numeric: EXACT, merge: "sum" },
					...Object.fromEntries(measures.map((m) => [m.name, m.def])),
				},
				dimensions: {
					team: { kind: "string", column: "team", collation: "binary" },
					region: { kind: "string", column: "region", collation: "binary" },
					at: { kind: "time", column: "at", storage: "timestamptz" },
				},
			},
		},
	};
}

/** Whether the model check accepts a model with this measure. */
export const accepted = (measure: Drawn) => validateModel(modelOf([measure])).length === 0;

type Ref = MeasureAlias | CalcAlias;

/**
 * A formula of each shape over one or two entries: sums and differences, a constant times or
 * over, shares of the total and of the bucket, rates and products, an offset, a previous value.
 * `m1` is always the count of rows, so its total is a whole number, and `m2` the sum of
 * amounts, so a formula can always name a value that adds up and takes either sign.
 */
const SHAPES: readonly ((a: Ref, b: Ref) => FormulaNode)[] = [
	(a) => ({ ref: a }),
	(a, b) => ({ op: "+", args: [{ ref: a }, { ref: b }] }),
	(a, b) => ({ op: "-", args: [{ ref: a }, { ref: b }] }),
	(a) => ({ op: "*", args: [{ ref: a }, { lit: 2 }] }),
	(a) => ({ op: "*", args: [{ lit: 2 }, { ref: a }] }),
	(a) => ({ op: "*", args: [{ ref: a }, { ref: "m1", of: "total" }] }),
	(a) => ({ op: "/", args: [{ ref: a }, { lit: 4 }] }),
	(a) => ({ op: "/", args: [{ ref: a }, { ref: a, of: "total" }] }),
	(a) => shareOf(a),
	(a) => shareOf(a, "bucket"),
	(a, b) => ({ op: "/", args: [{ ref: a }, { ref: b }] }),
	(a, b) => ({ op: "*", args: [{ ref: a }, { ref: b }] }),
	(a) => ({ op: "/", args: [{ lit: 4 }, { ref: a }] }),
	(a) => ({ op: "+", args: [{ ref: a }, { lit: 1 }] }),
	(a) => ({ op: "-", args: [{ ref: a }, { ref: a, of: "total" }] }),
	(a) => ({ op: "abs", args: [{ ref: a }] }),
	(a) => ({ ref: a, of: "total" }),
	(a) => ({ ref: a, of: "previous" }),
	(a, b) => ({ op: "-", args: [{ ref: a }, { ref: b, of: "previous" }] }),
	() => ({ op: "*", args: [{ lit: 2 }, { lit: 4 }] }),
];

const at = <T>(list: readonly T[], i: number): T | undefined => list[i % list.length];

/** Up to three calcs, each a shape over the measures and the calcs before it. */
function calcsOf(measures: number, picks: readonly (readonly [number, number, number])[]) {
	const refs: Ref[] = Array.from({ length: measures }, (_, i): Ref => `m${i + 1}`);
	return picks.map(([shape, a, b], i) => {
		const id: CalcAlias = `c${i + 1}`;
		const formula = at(SHAPES, shape)?.(at(refs, a) ?? "m1", at(refs, b) ?? "m1") ?? { lit: 0 };
		refs.push(id);
		return { id, formula };
	});
}

const RANGE = { from: "2026-11-03T00:00:00Z", to: "2026-11-05T00:00:00Z" };
const COMPARED = { dimension: "sale.at", range: RANGE, compare: "previous_period" } as const;
/** No time, a day grain, or (as often as both) a comparison with the two days before. */
const TIMES: readonly WireQuery["time"][] = [
	undefined,
	{ dimension: "sale.at", grain: "day", range: RANGE },
	COMPARED,
	COMPARED,
];

const row: fc.Arbitrary<DataRow> = fc.record({
	org_id: fc.constant("o1"),
	team: fc.constantFrom(null, "a", "b", "c"),
	region: fc.constantFrom(null, "north", "south"),
	buyer: fc.constantFrom(null, "u1", "u2", "u3"),
	cents: fc.option(fc.integer({ min: -500, max: 500 }), { nil: null }),
	score: fc.option(fc.double({ min: -100, max: 100, noNaN: true }), { nil: null }),
	at: fc.constantFrom(
		"2026-11-01T05:00:00Z",
		"2026-11-02T05:00:00Z",
		"2026-11-03T05:00:00Z",
		"2026-11-04T05:00:00Z",
	),
});

/** A group of a query and the same query split by one more field, over a model and its rows. */
export type Split = {
	model: Model;
	measures: readonly Drawn[];
	whole: WireQuery;
	parts: WireQuery;
	data: { sale: DataRow[] };
};

const pick = fc.tuple(fc.nat(), fc.nat(), fc.nat());

/** The alias of the drawn measure at `i`: they follow the two every query has. */
export const aliasOf = (i: number): MeasureAlias => `m${i + 3}`;

/** A model of measures drawn from `world`, a query over them, and its split by a field. */
export function splits(world: readonly Drawn[]): fc.Arbitrary<Split> {
	return fc
		.record({
			measures: fc.subarray([...world], { minLength: 1, maxLength: 3 }),
			calcs: fc.array(pick, { maxLength: 3 }),
			fields: fc.constantFrom(["sale.team", "sale.region"], ["sale.region", "sale.team"]),
			grouped: fc.boolean(),
			time: fc.constantFrom(...TIMES),
			rows: fc.array(row, { maxLength: 12 }),
		})
		.map(({ measures, calcs, fields, grouped, time, rows }) => {
			const [by = "", other = ""] = fields;
			const whole: WireQuery = {
				kind: "aggregate",
				source: "sale",
				measures: [
					{ id: "m1", measure: "sale.rows" },
					{ id: "m2", measure: "sale.amount" },
					...measures.map((m, i) => ({ id: aliasOf(i), measure: `sale.${m.name}` })),
				],
				dimensions: grouped ? [{ id: "d1", member: other }] : [],
				calc: calcsOf(measures.length + 2, calcs),
				...(time === undefined ? {} : { time }),
			};
			const split = { id: grouped ? ("d2" as const) : ("d1" as const), member: by };
			return {
				model: modelOf(measures),
				measures,
				whole,
				parts: { ...whole, dimensions: [...(whole.dimensions ?? []), split] },
				data: { sale: rows.map((r, i) => ({ ...r, id: `s${i}` })) },
			};
		});
}
