import { describe, expect, it } from "vitest";
import { QueryReferenceError, type StoredQuery, toWire } from "../src/index";

const stored: StoredQuery = {
	kind: "aggregate",
	source: "job",
	measures: [
		{ id: "jobs", measure: "job.count" },
		{
			id: "failed",
			measure: "job.count",
			filter: { id: "f1", member: "job.status", op: "equals", values: ["failed"] },
			label: "Failed",
		},
	],
	dimensions: [{ id: "byKind", member: "job.kind" }],
	calc: [
		{
			id: "rate",
			formula: { op: "/", args: [{ ref: "failed" }, { ref: "jobs" }] },
			format: "percent",
		},
		{ id: "double", formula: { op: "*", args: [{ ref: "rate" }, { lit: 2 }] } },
	],
	order: [{ id: "o1", by: "rate", dir: "desc" }],
	limit: 5,
	other: true,
};

describe("toWire", () => {
	it("assigns aliases in stored order and rewrites every reference", () => {
		const { wire, aliasToId } = toWire(stored);
		expect(wire).toEqual({
			kind: "aggregate",
			source: "job",
			measures: [
				{ as: "m1", measure: "job.count" },
				{
					as: "m2",
					measure: "job.count",
					filter: { member: "job.status", op: "equals", values: ["failed"] },
					label: "Failed",
				},
			],
			dimensions: [{ as: "d1", member: "job.kind" }],
			calc: [
				{
					as: "c1",
					formula: { op: "/", args: [{ ref: "m2" }, { ref: "m1" }] },
					format: "percent",
				},
				{ as: "c2", formula: { op: "*", args: [{ ref: "c1" }, { lit: 2 }] } },
			],
			order: [{ by: "c1", dir: "desc" }],
			limit: 5,
			other: true,
		});
		expect(aliasToId).toEqual({
			m1: "jobs",
			m2: "failed",
			d1: "byKind",
			c1: "rate",
			c2: "double",
		});
	});

	it("gives the same wire query when every editing id is renamed", () => {
		const renamed = JSON.parse(
			JSON.stringify(stored)
				.replaceAll('"jobs"', '"a1"')
				.replaceAll('"failed"', '"a2"')
				.replaceAll('"byKind"', '"a3"')
				.replaceAll('"rate"', '"a4"')
				.replaceAll('"double"', '"a5"')
				.replaceAll('"f1"', '"a6"'),
		) as StoredQuery;
		// The filter value "failed" was renamed too; put it back so only ids differ.
		const withValue: StoredQuery = {
			...renamed,
			measures: renamed.measures.map((m) =>
				m.filter ? { ...m, filter: { ...m.filter, values: ["failed"] } as typeof m.filter } : m,
			),
		};
		expect(toWire(withValue).wire).toEqual(toWire(stored).wire);
	});

	it("refuses a reference to an entry that does not exist", () => {
		const bad: StoredQuery = { ...stored, order: [{ id: "o1", by: "missing", dir: "asc" }] };
		expect(() => toWire(bad)).toThrow(QueryReferenceError);
	});

	it("refuses a calc that refers to itself, a later calc or a dimension", () => {
		const self: StoredQuery = { ...stored, calc: [{ id: "x", formula: { ref: "x" } }], order: [] };
		expect(() => toWire(self)).toThrow(QueryReferenceError);
		const later: StoredQuery = {
			...stored,
			calc: [
				{ id: "x", formula: { ref: "y" } },
				{ id: "y", formula: { ref: "jobs" } },
			],
			order: [],
		};
		expect(() => toWire(later)).toThrow(QueryReferenceError);
		const dim: StoredQuery = {
			...stored,
			calc: [{ id: "x", formula: { ref: "byKind" } }],
			order: [],
		};
		expect(() => toWire(dim)).toThrow(QueryReferenceError);
	});

	it("refuses two entries with one id", () => {
		const dup: StoredQuery = {
			...stored,
			dimensions: [{ id: "jobs", member: "job.kind" }],
			calc: [],
			order: [],
		};
		expect(() => toWire(dup)).toThrow(QueryReferenceError);
	});
});
