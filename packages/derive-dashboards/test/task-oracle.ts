import type { ProviderAnswer, ProviderRead } from "@derive-to/dashboards-core";
import { evaluate } from "@derive-to/dashboards-core/oracle";
import { fixtureOptions } from "./fixture";

// The fixture's task table as the oracle reads it, the fixture's model with a second count
// (the done tasks), and a provider answer for a read computed by the oracle: the reference the
// read batch's tests compare a batching provider with.

const ROWS = [
	{ id: "t1", org_id: "a", owner: "u1", status: "done", created_at: "2026-11-01T10:00:00Z" },
	{ id: "t2", org_id: "a", owner: "u2", status: "done", created_at: "2026-11-02T10:00:00Z" },
	{ id: "t3", org_id: "a", owner: "u2", status: "open", created_at: "2026-11-03T10:00:00Z" },
	{ id: "t4", org_id: "b", owner: "u9", status: "open", created_at: "2026-11-03T10:00:00Z" },
];

export const base = fixtureOptions().options;
const task = base.model.sources.task;
if (task === undefined) throw new Error("The fixture has no task source.");

/** The fixture's model, with a second count: the done tasks. */
export const model = {
	...base.model,
	sources: {
		...base.model.sources,
		task: {
			...task,
			measures: {
				...task.measures,
				done: {
					kind: "count" as const,
					merge: "sum" as const,
					label: "Done",
					where: { member: "task.status", op: "equals" as const, values: ["done"] },
				},
			},
		},
	},
};

/** Each level of a read as the oracle computes it, with the measures alone. */
export function oracleAnswer(read: ProviderRead): ProviderAnswer {
	const total = read.query.total === true || read.wants.totals;
	const { calc: _calc, ...query } = { ...read.query, total };
	const got = evaluate({
		model,
		data: { task: ROWS },
		query,
		principal: read.principal,
		locks: read.lock,
		required: read.required,
		now: new Date("2026-11-04T00:00:00Z"),
		calendar: read.calendar,
	});
	const n = read.query.measures.length;
	const lead = read.query.dimensions?.length ?? 0;
	const cut = (rows: readonly (readonly unknown[])[] | undefined, from: number) =>
		rows?.map((row) => row.slice(0, from + n));
	const rows = cut(got.rows, lead) ?? [];
	return {
		// The first `maxRows` groups, and `truncated` past them, as the contract says.
		// SAFETY: the oracle's cells are the provider's: numbers and texts.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		rows: rows.slice(0, read.maxRows) as ProviderAnswer["rows"],
		...(rows.length > read.maxRows ? { truncated: true } : {}),
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		...(read.wants.totals ? { totals: cut(got.totals, 0) as ProviderAnswer["rows"] } : {}),
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		...(read.wants.other ? { other: (cut(got.other, 0) ?? []) as ProviderAnswer["rows"] } : {}),
	};
}

/** A read of the task table as the library sends it: by status, the measures given, a row cap. */
export const taskRead = (measures: readonly string[], maxRows = 5000): ProviderRead => ({
	source: "task",
	tenant: { org: "a" },
	principal: { channel: "user", viewer: { id: "u1", tenant: { org: "a" }, roles: ["admin"] } },
	calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
	query: {
		kind: "aggregate",
		source: "task",
		measures: measures.map((measure, i) => ({ id: `m${i + 1}` as const, measure })),
		dimensions: [{ id: "d1", member: "task.status" }],
	},
	lock: [],
	required: [],
	wants: { totals: false, whole: false, other: false },
	maxRows,
});
