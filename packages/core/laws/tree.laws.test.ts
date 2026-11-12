import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { BoundFilter } from "../src/index";
import { evaluateFilter, type RowReader } from "../src/oracle/index";

/**
 * Laws of filter trees, checked on generated trees and rows. Each law is an equation
 * between two filters that must agree on every row.
 */
type Row = { a: number | null; b: number | null; kids: Row[] };

const reader: RowReader<Row> = {
	value: (row, member) => (member === "a" ? row.a : row.b),
	children: (row) => row.kids,
};

const value = fc.constantFrom(null, 0, 1, 2);
const flat = fc.record({ a: value, b: value, kids: fc.constant<Row[]>([]) });
const row: fc.Arbitrary<Row> = fc.record({
	a: value,
	b: value,
	kids: fc.array(flat, { maxLength: 3 }),
});

const leaf: fc.Arbitrary<BoundFilter> = fc.record({
	member: fc.constantFrom("a", "b"),
	op: fc.constantFrom("equals", "notEquals", "in", "gt", "lte", "between", "set", "notSet"),
	values: fc.array(value, { maxLength: 2 }),
});

const { tree } = fc.letrec<{ tree: BoundFilter }>((tie) => ({
	tree: fc.oneof(
		{ maxDepth: 3 },
		leaf,
		fc.record({ all: fc.array(tie("tree"), { maxLength: 3 }) }),
		fc.record({ any: fc.array(tie("tree"), { maxLength: 3 }) }),
		fc.record({ not: tie("tree") }),
		fc.record({ some: fc.record({ join: fc.constant("kids"), where: tie("tree") }) }),
		fc.record({ none: fc.record({ join: fc.constant("kids"), where: tie("tree") }) }),
	),
}));

const run = (filter: BoundFilter, r: Row) => evaluateFilter(filter, r, reader);

/** Two filters agree on every generated row. */
function equivalent(build: (f: BoundFilter, g: BoundFilter) => [BoundFilter, BoundFilter]) {
	fc.assert(
		fc.property(tree, tree, row, (f, g, r) => {
			const [left, right] = build(f, g);
			return run(left, r) === run(right, r);
		}),
	);
}

describe("filter trees", () => {
	it("double negation changes nothing", () => {
		equivalent((f) => [{ not: { not: f } }, f]);
	});

	it("De Morgan: not(all) is any(not), and not(any) is all(not)", () => {
		equivalent((f, g) => [{ not: { all: [f, g] } }, { any: [{ not: f }, { not: g }] }]);
		equivalent((f, g) => [{ not: { any: [f, g] } }, { all: [{ not: f }, { not: g }] }]);
	});

	it("none is exactly not(some)", () => {
		equivalent((f) => [
			{ none: { join: "kids", where: f } },
			{ not: { some: { join: "kids", where: f } } },
		]);
	});

	it("all of nothing is true and any of nothing is false", () => {
		fc.assert(fc.property(row, (r) => run({ all: [] }, r) && !run({ any: [] }, r)));
	});

	it("adding a filter with AND never adds a row (locks and plugins can only narrow)", () => {
		fc.assert(
			fc.property(tree, tree, row, (query, extra, r) => {
				return !run({ all: [query, extra] }, r) || run(query, r);
			}),
		);
	});

	it("some needs one child row that matches the whole inner filter", () => {
		const parent: Row = {
			a: 0,
			b: 0,
			kids: [
				{ a: 1, b: 0, kids: [] },
				{ a: 0, b: 1, kids: [] },
			],
		};
		const both: BoundFilter = {
			some: {
				join: "kids",
				where: {
					all: [
						{ member: "a", op: "equals", values: [1] },
						{ member: "b", op: "equals", values: [1] },
					],
				},
			},
		};
		expect(run(both, parent)).toBe(false);
	});
});
