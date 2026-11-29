import { describe, expect, it } from "vitest";
import { OPERAND_LISTS, VALUES_DOMAIN } from "../laws/domain";
import { type AccessParts, type BoundFilter, effectiveFilter, type Op } from "../src/index";
import { evaluateLeaf } from "../src/oracle/filter";
import { evaluateFilter, type RowReader } from "../src/oracle/tree";
import { NEGATIVE_OPS, NULL_OPS, POSITIVE_OPS } from "../src/query/filter";
import { runBridge, tla, val } from "./spec";

/**
 * The filter operators and the access kernel against their TLA+ model (specs/Values.tla,
 * specs/Access.tla). The model's theorems are checked on every case of the world below, and
 * the TypeScript must give the model's answer on every one of the same cases.
 */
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
/** None, or one of two filters: enough to tell an AND that drops a part from one that keeps it. */
const optional: BoundFilter[][] = [[], [pick[0] as BoundFilter], [pick[3] as BoundFilter]];
const queries: BoundFilter[] = [...pick, { not: pick[1] as BoundFilter }];
/** Every composition, in the order the model's Comp enumerates them. */
const composed: AccessParts[] = pick.flatMap((tenant) =>
	pick.flatMap((policy) =>
		optional.flatMap((locks) =>
			optional.flatMap((required) =>
				queries.flatMap((query) =>
					optional.map((deltas) => ({ tenant, policy, locks, required, query, deltas })),
				),
			),
		),
	),
);

/** A filter tree as Access.tla writes it. */
function filter(f: BoundFilter): string {
	if ("all" in f) return `All(<<${f.all.map((x) => filter(x)).join(", ")}>>)`;
	if ("any" in f) return `Any(<<${f.any.map((x) => filter(x)).join(", ")}>>)`;
	if ("not" in f) return `Not(${filter(f.not)})`;
	if ("member" in f)
		return `[k |-> "leaf", member |-> ${tla(f.member)}, op |-> ${tla(f.op)}, values |-> <<${f.values.map((v) => val(v as never)).join(", ")}>>]`;
	throw new Error("joins are not in the model");
}
const seq = (items: readonly string[]) => `<<${items.join(", ")}>>`;
const row = (r: Row) => `[a |-> ${val(r.a)}, b |-> ${val(r.b)}]`;

const bits = (line: string | undefined) =>
	(line ?? "").match(/TRUE|FALSE/gu)?.map((b) => b === "TRUE") ?? [];

/** The first case where the TypeScript and the model differ, or "agree". */
function compare<T>(cases: readonly T[], model: boolean[], ours: (c: T) => boolean) {
	if (model.length !== cases.length) return `sizes differ: ${model.length} vs ${cases.length}`;
	const at = cases.findIndex((c, i) => ours(c) !== model[i]);
	return at === -1 ? "agree" : { case: at, input: cases[at] };
}

const { failed, printed } = runBridge({
	extends: ["Access"],
	defs: {
		OpSeq: seq(ALL_OPS.map((x) => tla(x))),
		VSeq: seq(VALUES_DOMAIN.map((x) => val(x))),
		LSeq: seq(OPERAND_LISTS.map((xs) => seq(xs.map((x) => val(x))))),
		V: "{VSeq[i] : i \\in 1..Len(VSeq)}",
		L: "{LSeq[i] : i \\in 1..Len(LSeq)}",
		Trees: seq(trees.map((x) => filter(x))),
		Rows: seq(rows.map((x) => row(x))),
		Pick: seq(pick.map((x) => filter(x))),
		Opt: seq(optional.map((fs) => seq(fs.map((x) => filter(x))))),
		Queries: seq(queries.map((x) => filter(x))),
		"Comp(t, p, l, rq, q, d)":
			"[tenant |-> Pick[t], policy |-> Pick[p], locks |-> Opt[l], required |-> Opt[rq], query |-> Queries[q], deltas |-> Opt[d]]",
		T: "{Trees[i] : i \\in 1..Len(Trees)}",
		Leaves: `{${leaves.map((x) => filter(x)).join(", ")}}`,
		R: "{Rows[i] : i \\in 1..Len(Rows)}",
		P: "1..Len(Pick)",
		O: "1..Len(Opt)",
		C: "{Comp(t, p, l, rq, q, d) : t, p \\in P, l, rq, d \\in O, q \\in 1..Len(Queries)}",
	},
	theorems: {
		NullMatchesNoPositive: "NullMatchesNoPositive(L)",
		NullMatchesEveryNegative: "NullMatchesEveryNegative(L)",
		NullOperandMatchesNoPositive: "NullOperandMatchesNoPositive(V)",
		SetIsNotNotSet: "SetIsNotNotSet(V)",
		NegativeIsNotPositive: "NegativeIsNotPositive(V, L)",
		InIsAnyEquals: "InIsAnyEquals(V)",
		Trichotomy: "Trichotomy(V)",
		GteIsGtOrEquals: "GteIsGtOrEquals(V)",
		LtIsTransitive: "LtIsTransitive(V)",
		BetweenIsBothEnds: "BetweenIsBothEnds(V)",
		DifferentTypesNeverCompare: "DifferentTypesNeverCompare(V)",
		DoubleNegation: "DoubleNegation(T, R)",
		DeMorgan: "DeMorgan(Leaves, R)",
		NoRowEscapes: "NoRowEscapes(C, R)",
		PluginsOnlyNarrow: "PluginsOnlyNarrow(C, R)",
	},
	print: [
		"[o \\in 1..Len(OpSeq) |-> [v \\in 1..Len(VSeq) |-> [x \\in 1..Len(LSeq) |-> Leaf(OpSeq[o], VSeq[v], LSeq[x])]]]",
		"[t \\in 1..Len(Trees) |-> [r \\in 1..Len(Rows) |-> Eval(Rows[r], Trees[t])]]",
		"[t \\in P |-> [p \\in P |-> [l \\in O |-> [rq \\in O |-> [q \\in 1..Len(Queries) |-> [d \\in O |-> [r \\in 1..Len(Rows) |-> Visible(Comp(t, p, l, rq, q, d), Rows[r])]]]]]]]",
	],
});
const [leafAnswers, treeAnswers, composedAnswers] = printed;

describe("the operator and access model", () => {
	it("keeps every theorem on the world", () => {
		expect(failed).toEqual([]);
	});

	it("reports a theorem that does not hold: the checker is not a rubber stamp", () => {
		const check = runBridge({
			extends: ["Values"],
			defs: { V: `{${VALUES_DOMAIN.map((x) => val(x)).join(", ")}}` },
			theorems: {
				SetOrNot: '\\A v \\in V : Leaf("set", v, <<>>) \\/ Leaf("notSet", v, <<>>)',
				NullIsSet: '\\A v \\in V : Leaf("set", v, <<>>)',
				EmptyTextIsSet: 'Leaf("set", Text(<<>>), <<>>)',
			},
			print: [],
		});
		expect(check.failed).toEqual(["NullIsSet"]);
	});
});

describe("the TypeScript and the model agree", () => {
	it("on every leaf: 14 operators, 14 values, 211 operand lists", () => {
		const cases = ALL_OPS.flatMap((op) =>
			VALUES_DOMAIN.flatMap((v) => OPERAND_LISTS.map((xs) => ({ op, v, xs }))),
		);
		expect(compare(cases, bits(leafAnswers), ({ op, v, xs }) => evaluateLeaf(v, op, xs))).toBe(
			"agree",
		);
	});

	it("on filter trees: 544 trees on 9 rows", () => {
		const cases = trees.flatMap((f) => rows.map((r) => ({ f, r })));
		expect(compare(cases, bits(treeAnswers), ({ f, r }) => evaluateFilter(f, r, reader))).toBe(
			"agree",
		);
	});

	it("on the filter that runs: tenant, policy, lock, required, query and plugin on 9 rows", () => {
		const cases = composed.flatMap((c) => rows.map((r) => ({ c, r })));
		expect(
			compare(cases, bits(composedAnswers), ({ c, r }) =>
				evaluateFilter(effectiveFilter(c), r, reader),
			),
		).toBe("agree");
	});
});
