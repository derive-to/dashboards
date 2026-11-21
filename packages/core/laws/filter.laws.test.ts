import { describe, expect, it } from "vitest";
import type { Op, Primitive } from "../src/index";
import { evaluateLeaf } from "../src/oracle/filter";
import { NEGATION_OF, NEGATIVE_OPS, NULL_OPS, POSITIVE_OPS } from "../src/query/filter";
import { fold } from "../src/value/casefold";
import { compareValues as compare } from "../src/value/compare";
import { forAll, OPERAND_LISTS, VALUES_DOMAIN } from "./domain";

/**
 * Laws checked on EVERY combination of operator, value and operand list in a small world
 * (14 values, 211 operand lists), in both collations. This is exhaustive over that world,
 * not a sample. The unbounded versions of the operator laws are proven in proofs/.
 */
const ALL_OPS: readonly Op[] = [...POSITIVE_OPS, ...NEGATIVE_OPS, ...NULL_OPS];
const HOLDS = { holds: true };
const cases = VALUES_DOMAIN.flatMap((v) => OPERAND_LISTS.map((xs) => [v, xs] as const));

function everyCase(check: (v: Primitive, xs: readonly Primitive[]) => boolean) {
	return forAll(cases, [0], ([v, xs]) => check(v, xs));
}

describe("the leaf truth table, on every combination", () => {
	it("a negative operator is exactly NOT of its positive", () => {
		for (const op of NEGATIVE_OPS) {
			expect(
				everyCase((v, xs) => evaluateLeaf(v, op, xs) === !evaluateLeaf(v, NEGATION_OF[op], xs)),
			).toEqual(HOLDS);
		}
	});

	it("null matches no positive operator and every negative one", () => {
		for (const xs of OPERAND_LISTS) {
			for (const op of POSITIVE_OPS) expect(evaluateLeaf(null, op, xs)).toBe(false);
			for (const op of NEGATIVE_OPS) expect(evaluateLeaf(null, op, xs)).toBe(true);
		}
	});

	it("set and notSet depend only on whether the value is null", () => {
		expect(everyCase((v, xs) => evaluateLeaf(v, "set", xs) === (v !== null))).toEqual(HOLDS);
		expect(everyCase((v, xs) => evaluateLeaf(v, "notSet", xs) === (v === null))).toEqual(HOLDS);
	});

	it("in is equals against any one operand, and an empty list never matches", () => {
		expect(
			everyCase(
				(v, xs) => evaluateLeaf(v, "in", xs) === xs.some((x) => evaluateLeaf(v, "equals", [x])),
			),
		).toEqual(HOLDS);
	});

	it("between is gte the first operand and lte the second, both ends included", () => {
		expect(
			everyCase(
				(v, xs) =>
					evaluateLeaf(v, "between", xs) ===
					(evaluateLeaf(v, "gte", xs.slice(0, 1)) && evaluateLeaf(v, "lte", xs.slice(1, 2))),
			),
		).toEqual(HOLDS);
	});

	it("a null operand, or one of another type, never matches a positive operator", () => {
		expect(
			forAll(VALUES_DOMAIN, VALUES_DOMAIN, (v, x) => {
				const comparable = v !== null && x !== null && typeof v === typeof x;
				return comparable || POSITIVE_OPS.every((op) => !evaluateLeaf(v, op, [x, x]));
			}),
		).toEqual(HOLDS);
	});

	it("ci is binary on folded values, for every operator", () => {
		const folded = (x: Primitive) => (typeof x === "string" ? fold(x) : x);
		for (const op of ALL_OPS) {
			expect(
				everyCase(
					(v, xs) =>
						evaluateLeaf(v, op, xs, "ci") ===
						evaluateLeaf(
							folded(v),
							op,
							xs.map((x) => folded(x)),
						),
				),
			).toEqual(HOLDS);
		}
	});
});

describe("the order the oracle compares by", () => {
	const same = (a: Primitive, b: Primitive) => a !== null && b !== null && typeof a === typeof b;

	it("is defined exactly for two non-null values of one type", () => {
		expect(
			forAll(VALUES_DOMAIN, VALUES_DOMAIN, (a, b) => (compare(a, b) !== undefined) === same(a, b)),
		).toEqual(HOLDS);
	});

	it("is a strict total order: reflexive-equal, antisymmetric, transitive", () => {
		const sign = (a: Primitive, b: Primitive) => Math.sign(compare(a, b) ?? 0);
		expect(
			forAll(VALUES_DOMAIN, VALUES_DOMAIN, (a, b) => {
				if (!same(a, b)) return true;
				const flipped = sign(a, b) === -sign(b, a);
				const zeroOnlyWhenEqual = (sign(a, b) === 0) === (a === b);
				const transitive = VALUES_DOMAIN.every(
					(c) => !same(b, c) || !(sign(a, b) < 0 && sign(b, c) < 0) || sign(a, c) < 0,
				);
				return flipped && zeroOnlyWhenEqual && transitive;
			}),
		).toEqual(HOLDS);
	});

	it("is what gt, gte, lt, lte and equals answer by", () => {
		const expected: [Op, (sign: number) => boolean][] = [
			["gt", (c) => c > 0],
			["gte", (c) => c >= 0],
			["lt", (c) => c < 0],
			["lte", (c) => c <= 0],
			["equals", (c) => c === 0],
		];
		for (const [op, want] of expected) {
			expect(
				forAll(VALUES_DOMAIN, VALUES_DOMAIN, (a, b) => {
					const c = compare(a, b);
					return evaluateLeaf(a, op, [b]) === (c !== undefined && want(c));
				}),
			).toEqual(HOLDS);
		}
	});

	it("orders text by code point, not by UTF-16 unit", () => {
		expect(compare("\u{1F600}", "￿")).toBeGreaterThan(0);
	});
});
