import { describe, expect, it } from "vitest";
import {
	addsUp,
	changeOf,
	defineModel,
	type FormulaNode,
	resultColumns,
	shareOf,
	type WireQuery,
} from "../src/index";

const exact = { scale: 2, stored: "decimal" } as const;
const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		task: {
			table: "task",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: {
				count: { kind: "count", merge: "sum" },
				hours: { kind: "sum", of: "hours", numeric: exact, merge: "sum" },
				billed: { kind: "sum", of: "billed", numeric: exact, merge: "sum" },
				avgHours: { kind: "avg", of: "hours", numeric: exact, merge: "none" },
				held: { kind: "sum", of: "held", numeric: exact, merge: "none" },
				p90: { kind: "percentile", of: "hours", p: 90, merge: "none" },
			},
			dimensions: { status: { kind: "string", column: "status", collation: "binary" } },
		},
	},
});

/** m1 hours and m2 billed are sums; m3 is an average; m4 is a sum the model says not to merge. */
const query: WireQuery = {
	kind: "aggregate",
	source: "task",
	measures: [
		{ id: "m1", measure: "task.hours" },
		{ id: "m2", measure: "task.billed" },
		{ id: "m3", measure: "task.avgHours" },
		{ id: "m4", measure: "task.held" },
	],
};

const calcsOf = (formulas: readonly FormulaNode[]) =>
	resultColumns(model, {
		...query,
		calc: formulas.map((formula, i) => ({ id: `c${i + 1}` as const, formula })),
	}).slice(query.measures.length);

const m1 = { ref: "m1" } as const;
const m2 = { ref: "m2" } as const;
const total = { ref: "m1", of: "total" } as const;
const two = { lit: 2 } as const;

/** [what the calc is, its formula, whether its values add up across the parts of a split] */
const CALCS: [string, FormulaNode, boolean][] = [
	["a sum alone", m1, true],
	// A part with hours and nothing billed has no value for either calc, and is left out whole.
	["a sum of two sums: a part may have one and not the other", { op: "+", args: [m1, m2] }, false],
	["a difference of two sums, for the same reason", { op: "-", args: [m1, m2] }, false],
	["a sum times a constant, either way round", { op: "*", args: [two, m1] }, true],
	["a sum over a constant", { op: "/", args: [m1, two] }, true],
	["a share of the total: the total is the same in every part", shareOf("m1"), true],
	["a share of the time bucket", shareOf("m1", "bucket"), true],
	["a rate, one sum over another", { op: "/", args: [m1, m2] }, false],
	["a product of two sums", { op: "*", args: [m1, m2] }, false],
	["a sum plus a constant, which each part would count again", { op: "+", args: [m1, two] }, false],
	["a sum less the total", { op: "-", args: [m1, total] }, false],
	["a constant over a sum", { op: "/", args: [two, m1] }, false],
	["the size of a sum, which loses the signs", { op: "abs", args: [m1] }, false],
	["a calc over an average", { op: "*", args: [{ ref: "m3" }, two] }, false],
	["a calc over a sum the model says not to merge", { op: "+", args: [m1, { ref: "m4" }] }, false],
	["a constant alone", { op: "*", args: [two, total] }, false],
	["a previous value: a group of then may be gone now", { ref: "m1", of: "previous" }, false],
	["a change from the previous period", changeOf("m1"), false],
];

describe("a measure's column", () => {
	it("says it adds up exactly when the model merges it by a sum", () => {
		const columns = resultColumns(model, {
			...query,
			measures: [...query.measures, { id: "m5", measure: "task.p90" }],
		});
		// Sums merged by a sum add up; an average, a sum the model will not merge and a percentile do not.
		expect(columns.map((column) => column.additive)).toEqual([true, true, false, false, false]);
	});
});

describe("a calc's column", () => {
	it.each(CALCS)("says whether it adds up, from its formula: %s", (_what, formula, adds) => {
		expect(calcsOf([formula]).map((column) => column.additive)).toEqual([adds]);
	});

	it("says it of a calc of a calc by what the earlier calc said", () => {
		const columns = calcsOf([
			{ op: "*", args: [m1, two] },
			{ op: "/", args: [{ ref: "c1" }, two] },
			{ op: "/", args: [m1, m2] },
			{ op: "*", args: [{ ref: "c3" }, two] },
			shareOf("c2"),
		]);
		// Hours doubled, then halved, each add up; a rate does not, nor does a rate doubled.
		expect(columns.map((column) => column.additive)).toEqual([true, true, false, false, true]);
	});
});

describe("whether a column adds up", () => {
	it("is read in one place: only a column that says so does, never one that does not say", () => {
		expect([{ additive: true }, { additive: false }, {}].map((column) => addsUp(column))).toEqual([
			true,
			false,
			false,
		]);
	});

	it("is said by every measure and calc of an answer", () => {
		const columns = resultColumns(model, { ...query, calc: [{ id: "c1", formula: m1 }] });
		expect(columns.map((column) => [column.id, typeof column.additive])).toEqual(
			["m1", "m2", "m3", "m4", "c1"].map((id) => [id, "boolean"]),
		);
	});
});
