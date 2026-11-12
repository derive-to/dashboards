import { by, type ConformanceCase, int, q } from "./helpers";

const status = (op: "equals" | "notIn", values: string[]) => ({
	filters: { member: "job.status", op, values },
});

/** Filters, nulls, joins and ordering. */
export const FILTER_CASES: readonly ConformanceCase[] = [
	{
		name: "notIn",
		query: q("job", ["job.count"], status("notIn", ["failed"])),
		expect: { rows: [[int(3)]] },
	},
	// j2 (Derive) and j6 (no agent: null, and a negative operator on null is true).
	{
		name: "a negative operator matches null",
		query: q("job", ["job.count"], {
			filters: { member: "job.agent.name", op: "notEquals", values: ["Builder"] },
		}),
		expect: { rows: [[int(2)]] },
	},
	{
		name: "notSet finds missing values",
		query: q("job", ["job.count"], {
			filters: { member: "job.finishedAt", op: "notSet", values: [] },
		}),
		expect: { rows: [[int(2)]] },
	},
	{
		name: "not of a positive is the negative",
		query: q("job", ["job.count"], {
			filters: { not: { member: "job.agent.name", op: "equals", values: ["Builder"] } },
		}),
		expect: { rows: [[int(2)]] },
	},
	{
		name: "any",
		query: q("job", ["job.count"], {
			filters: {
				any: [
					{ member: "job.kind", op: "equals", values: ["ask"] },
					{ member: "job.status", op: "equals", values: ["failed"] },
				],
			},
		}),
		expect: { rows: [[int(2)]] },
	},
	{
		name: "all of nothing keeps every row",
		query: q("job", ["job.count"], { filters: { all: [] } }),
		expect: { rows: [[int(4)]] },
	},
	{
		name: "any of nothing keeps no row",
		query: q("job", ["job.count"], { filters: { any: [] } }),
		expect: { rows: [[int(0)]] },
	},
	// v1 and v2 belong to a1, a page; v3 to a2, a deck.
	{
		name: "a filter through a join",
		query: q("version", ["version.count"], {
			filters: { member: "version.artifact.kind", op: "equals", values: ["page"] },
		}),
		expect: { rows: [[int(2)]] },
	},
	{
		name: "group by a joined dimension",
		query: q("version", ["version.count"], by("version.artifact.kind")),
		expect: {
			rows: [
				["deck", int(1)],
				["page", int(2)],
			],
		},
	},
	{
		name: "a filter on a line narrows only that line",
		query: {
			...q("job", []),
			measures: [
				{ as: "m1", measure: "job.count" },
				{
					as: "m2",
					measure: "job.count",
					filter: { member: "job.kind", op: "equals", values: ["ask"] },
				},
			],
		},
		expect: { rows: [[int(4), int(1)]] },
	},
	// done 3, failed 1. Ascending puts failed first.
	{
		name: "ascending with a limit",
		query: q("job", ["job.count"], {
			...by("job.status"),
			order: [{ by: "m1", dir: "asc" }],
			limit: 1,
			other: true,
		}),
		expect: { rows: [["failed", int(1)]], other: [[int(3)]] },
	},
	{
		name: "a limit of zero puts everything in Other",
		query: q("job", ["job.count"], { ...by("job.status"), limit: 0, other: true }),
		expect: { rows: [], other: [[int(4)]] },
	},
	// Medians: Builder (j1 30 s, j4 none) 30 s; Derive (j2) 60 s; no agent (j6, none) null. Descending, null last.
	{
		name: "null measures sort last, descending too",
		query: q("job", ["job.durationP50"], {
			...by("job.agent.name"),
			order: [{ by: "m1", dir: "desc" }],
		}),
		expect: {
			rows: [
				["Derive", 60_000_000],
				["Builder", 30_000_000],
				[null, null],
			],
		},
	},
	{
		name: "null measures sort last, ascending too",
		query: q("job", ["job.durationP50"], {
			...by("job.agent.name"),
			order: [{ by: "m1", dir: "asc" }],
		}),
		expect: {
			rows: [
				["Builder", 30_000_000],
				["Derive", 60_000_000],
				[null, null],
			],
		},
	},
	{
		name: "two dimensions",
		query: q("job", ["job.count"], by("job.kind", "job.status")),
		expect: {
			rows: [
				["ask", "done", int(1)],
				["run", "done", int(2)],
				["run", "failed", int(1)],
			],
		},
	},
];
