import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type AccessParts, type BoundFilter, effectiveFilter, type Op } from "../src/index";
import { evaluateLeaf } from "../src/oracle/filter";
import { evaluateFilter, type RowReader } from "../src/oracle/tree";
import { NEGATIVE_OPS, NULL_OPS, POSITIVE_OPS } from "../src/query/filter";
import { OPERAND_LISTS, VALUES_DOMAIN } from "./domain";

/**
 * Differential test against the Lean model in /lean.
 *
 * The theorems there are proven about the Lean model, not about this TypeScript. This test
 * is the bridge. `lean/table.txt` holds the model's answers, printed by `lean/Table.lean`:
 * line 1 for every leaf, line 2 for filter trees, line 3 for the filter that runs. Each
 * list below is built in the same order as its Lean counterpart, and the TypeScript must
 * give the same answer in every case. CI rebuilds the table and fails if it is stale.
 */
const [leafTable, treeTable, composedTable] = readFileSync(
	new URL("../../../lean/table.txt", import.meta.url),
	"utf8",
)
	.trim()
	.split("\n");

type Row = { a: number | null; b: number | null };
const reader: RowReader<Row> = {
	value: (row, member) => row[member as "a" | "b"],
	children: () => [],
};

const ALL_OPS: readonly Op[] = [...POSITIVE_OPS, ...NEGATIVE_OPS, ...NULL_OPS];
const LEAF_OPS: readonly Op[] = ["equals", "notEquals", "gt", "set"];
const leaves: BoundFilter[] = ["a", "b"].flatMap((member) =>
	LEAF_OPS.flatMap((op) => [0, 1].map((x) => ({ member, op, values: [x] }))),
);
const pairs = (wrap: (f: BoundFilter, g: BoundFilter) => BoundFilter) =>
	leaves.flatMap((f) => leaves.map((g) => wrap(f, g)));
const trees: BoundFilter[] = [
	...leaves,
	...leaves.map((f) => ({ not: f })),
	...pairs((f, g) => ({ all: [f, g] })),
	...pairs((f, g) => ({ any: [f, g] })),
];
const cells = [null, 0, 1];
const rows: Row[] = cells.flatMap((a) => cells.map((b) => ({ a, b })));
const pick = [0, 5, 10, 15].map((i) => leaves[i] as BoundFilter);
const composed: AccessParts[] = pick.flatMap((tenant) =>
	pick.flatMap((policy) =>
		pick.flatMap((lock) =>
			pick.flatMap((query) =>
				pick.map((delta) => ({
					tenant,
					policy,
					locks: [lock],
					required: [],
					query,
					deltas: [delta],
				})),
			),
		),
	),
);

/** The first case where TypeScript and the Lean table differ, or "agree". */
function compare<T>(cases: readonly T[], table: string | undefined, answer: (c: T) => boolean) {
	if (table?.length !== cases.length) return `sizes differ: ${table?.length} vs ${cases.length}`;
	const at = cases.findIndex((c, i) => answer(c) !== (table[i] === "1"));
	return at === -1 ? "agree" : { case: at, input: cases[at] };
}

describe("the TypeScript and the Lean model agree", () => {
	it("on every leaf: 14 operators, 14 values, 211 operand lists", () => {
		const cases = ALL_OPS.flatMap((op) =>
			VALUES_DOMAIN.flatMap((v) => OPERAND_LISTS.map((xs) => ({ op, v, xs }))),
		);
		expect(compare(cases, leafTable, ({ op, v, xs }) => evaluateLeaf(v, op, xs))).toBe("agree");
	});

	it("on filter trees: 544 trees on 9 rows", () => {
		const cases = trees.flatMap((f) => rows.map((row) => ({ f, row })));
		expect(compare(cases, treeTable, ({ f, row }) => evaluateFilter(f, row, reader))).toBe("agree");
	});

	it("on the filter that runs: 1,024 combinations of tenant, policy, lock, query and plugin on 9 rows", () => {
		const cases = composed.flatMap((parts) => rows.map((row) => ({ parts, row })));
		expect(
			compare(cases, composedTable, ({ parts, row }) =>
				evaluateFilter(effectiveFilter(parts), row, reader),
			),
		).toBe("agree");
	});
});
