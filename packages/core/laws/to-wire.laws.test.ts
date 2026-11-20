import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	QueryReferenceError,
	type StoredFormulaNode,
	type StoredQuery,
	toWire,
} from "../src/index";

/** Builds a valid stored query from sizes and a naming function for editing ids. */
function build(shape: Shape, id: (slot: string) => string): StoredQuery {
	const measures = Array.from({ length: shape.measures }, (_, i) => ({
		id: id(`m${i}`),
		measure: `job.measure${i}`,
	}));
	const dimensions = Array.from({ length: shape.dimensions }, (_, i) => ({
		id: id(`d${i}`),
		member: `job.dim${i}`,
	}));
	const calc = shape.calcRefs.map((ref, i) => {
		// A calc refers to a measure, or to an earlier calc when there is one.
		const target = i > 0 && ref % 2 === 1 ? `c${ref % i}` : `m${ref % shape.measures}`;
		const formula: StoredFormulaNode = { op: "+", args: [{ ref: id(target) }, { lit: 1 }] };
		return { id: id(`c${i}`), formula };
	});
	const sortable = [...measures, ...dimensions, ...calc];
	const by = sortable[shape.orderBy % sortable.length]?.id ?? id("m0");
	return {
		kind: "aggregate",
		source: "job",
		measures,
		dimensions,
		calc,
		order: [{ id: id("o"), by, dir: "desc" }],
	};
}

type Shape = { measures: number; dimensions: number; calcRefs: number[]; orderBy: number };
const shape: fc.Arbitrary<Shape> = fc.record({
	measures: fc.integer({ min: 1, max: 5 }),
	dimensions: fc.integer({ min: 0, max: 4 }),
	calcRefs: fc.array(fc.nat(20), { maxLength: 4 }),
	orderBy: fc.nat(20),
});

describe("toWire", () => {
	it("gives the same wire query whatever the editing ids are", () => {
		fc.assert(
			fc.property(shape, fc.string(), (s, salt) => {
				const plain = toWire(build(s, (slot) => slot)).wire;
				const renamed = toWire(build(s, (slot) => `${salt}:${slot}:${salt.length}`)).wire;
				expect(renamed).toEqual(plain);
			}),
		);
	});

	it("numbers aliases in stored order and maps each back to its id", () => {
		fc.assert(
			fc.property(shape, (s) => {
				const stored = build(s, (slot) => `id-${slot}`);
				const { wire, aliasToId } = toWire(stored);
				expect(wire.measures.map((m) => m.id)).toEqual(stored.measures.map((_, i) => `m${i + 1}`));
				expect(wire.calc?.map((c) => c.id)).toEqual(stored.calc?.map((_, i) => `c${i + 1}`));
				expect(Object.values(aliasToId).toSorted()).toEqual(
					[...stored.measures, ...(stored.dimensions ?? []), ...(stored.calc ?? [])]
						.map((entry) => entry.id)
						.toSorted(),
				);
			}),
		);
	});

	it("never lets a calc refer forward: every reference is to a measure or an earlier calc", () => {
		const refsOf = (formula: unknown) =>
			[...JSON.stringify(formula).matchAll(/"ref":"([^"]+)"/gu)].map((m) => m[1] ?? "");
		fc.assert(
			fc.property(shape, (s) => {
				const stored = build(s, (slot) => `id-${slot}`);
				const { wire, aliasToId } = toWire(stored);
				for (const [i, calc] of (wire.calc ?? []).entries()) {
					const refs = refsOf(calc.formula);
					// Each reference names the entry the stored formula named, not merely an earlier one.
					expect(refs.map((ref) => aliasToId[ref])).toEqual(refsOf(stored.calc?.[i]?.formula));
					const calcs = refs.filter((ref) => ref.startsWith("c"));
					expect(calcs.every((ref) => Number(ref.slice(1)) <= i)).toBe(true);
				}
			}),
		);
	});

	it("refuses a missing entry, a self or forward reference, a dimension in a formula, and a shared id", () => {
		const base: StoredQuery = {
			kind: "aggregate",
			source: "job",
			measures: [{ id: "m", measure: "job.count" }],
			dimensions: [{ id: "d", member: "job.kind" }],
		};
		const bad: StoredQuery[] = [
			{ ...base, order: [{ id: "o", by: "missing", dir: "asc" }] },
			{ ...base, calc: [{ id: "x", formula: { ref: "x" } }] },
			{
				...base,
				calc: [
					{ id: "x", formula: { ref: "y" } },
					{ id: "y", formula: { ref: "m" } },
				],
			},
			{ ...base, calc: [{ id: "x", formula: { ref: "d" } }] },
			{ ...base, dimensions: [{ id: "m", member: "job.kind" }] },
		];
		for (const stored of bad) expect(() => toWire(stored)).toThrow(QueryReferenceError);
	});
});
