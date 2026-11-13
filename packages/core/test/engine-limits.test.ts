import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureDatabase, session } from "../conformance/pglite";
import { runQuery } from "../src/engine/index";
import { defineModel, type ReadSession, type WireQuery } from "../src/index";
import type { DataRow } from "../src/oracle/index";

/** Ten teams, team k with k tasks of k hours each, so every measure ranks the same way. */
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
				hours: {
					kind: "sum",
					of: "hours",
					numeric: { scale: 0, stored: "minor_units" },
					merge: "sum",
				},
				avgHours: {
					kind: "avg",
					of: "hours",
					numeric: { scale: 0, stored: "minor_units" },
					merge: "none",
				},
			},
			dimensions: {
				team: { kind: "string", column: "team", collation: "binary" },
				at: { kind: "time", column: "at", storage: "timestamptz" },
			},
		},
	},
});

const teams = Array.from({ length: 10 }, (_, i) => `t${String(i + 1).padStart(2, "0")}`);
const rows: DataRow[] = teams.flatMap((team, i) =>
	Array.from({ length: i + 1 }, (_, j) => ({
		id: `${team}-${j}`,
		org_id: "o1",
		team,
		hours: i + 1,
		at: `2026-11-0${(j % 5) + 1}T12:00:00Z`,
	})),
);

let db: PGlite;
beforeAll(async () => {
	db = await fixtureDatabase(model, { task: rows });
});
afterAll(() => db.close());

/** A session that records how many rows each statement returned. */
function counting(): { session: ReadSession; returned: number[] } {
	const returned: number[] = [];
	const inner = session(db);
	return {
		returned,
		session: {
			async run(statement) {
				const result = await inner.run(statement);
				returned.push(result.rows.length);
				return result;
			},
		},
	};
}

const principal = { channel: "user" as const, viewer: { id: "u1", tenant: { org: "o1" } } };
const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
const byTeam = (measure: string, more: Partial<WireQuery> = {}): WireQuery => ({
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure }],
	dimensions: [{ id: "d1", member: "task.team" }],
	...more,
});
const run = async (query: WireQuery, maxRows?: number, s: ReadSession = session(db)) =>
	(
		await runQuery(
			{
				model,
				query,
				principal,
				now: new Date("2026-11-11T00:00:00Z"),
				calendar,
				...(maxRows === undefined ? {} : { maxRows }),
			},
			s,
		)
	).answer;
const teamsOf = (answer: { rows: unknown[][] }) => answer.rows.map((r) => r[0]);

describe("ranking in the database", () => {
	it("returns only the top groups and one more from the database", async () => {
		const { session: s, returned } = counting();
		const answer = await run(byTeam("task.hours", { limit: 3, other: true }), undefined, s);
		expect(teamsOf(answer)).toEqual(["t10", "t09", "t08"]);
		expect(answer.other).toEqual([[{ t: "int", v: "140" }]]);
		expect(returned[0]).toBe(4);
	});

	it("takes Other of measures that add up from the total, with no statement for the rest", async () => {
		const { session: s, returned } = counting();
		const answer = await run(
			byTeam("task.hours", { limit: 3, other: true, total: true }),
			undefined,
			s,
		);
		expect(answer.other).toEqual([[{ t: "int", v: "140" }]]);
		expect(answer.totals).toEqual([[{ t: "int", v: "385" }]]);
		// One statement: the top groups, each row with the total over every group beside it
		// (windows, before the LIMIT); Other is their difference.
		expect(returned).toEqual([4]);
	});

	it("ranks by an average in the shape step, from every group", async () => {
		const { session: s, returned } = counting();
		const answer = await run(byTeam("task.avgHours", { limit: 2 }), undefined, s);
		expect(teamsOf(answer)).toEqual(["t10", "t09"]);
		expect(returned[0]).toBe(10);
	});
});

describe("the row cap", () => {
	it("cuts a ranked answer in rank order and says it is truncated", async () => {
		const answer = await run(byTeam("task.count", { order: [{ by: "m1", dir: "desc" }] }), 3);
		expect(teamsOf(answer)).toEqual(["t10", "t09", "t08"]);
		expect(answer.truncated).toBe(true);
	});

	it("keeps a limit within the cap whole", async () => {
		const answer = await run(byTeam("task.count", { limit: 3 }), 3);
		expect(teamsOf(answer)).toEqual(["t10", "t09", "t08"]);
		expect(answer.truncated).toBeUndefined();
	});

	it("cuts a limit past the cap to the cap", async () => {
		const answer = await run(byTeam("task.count", { limit: 5 }), 3);
		expect(teamsOf(answer)).toEqual(["t10", "t09", "t08"]);
		expect(answer.truncated).toBe(true);
	});

	it("returns no rows, truncated, when ranking needs more groups than the cap", async () => {
		const answer = await run(byTeam("task.avgHours", { limit: 2 }), 5);
		expect(answer).toEqual({ rows: [], truncated: true });
	});

	it("cuts rows split by time at the cap", async () => {
		const query = byTeam("task.count", {
			limit: 2,
			time: {
				dimension: "task.at",
				grain: "day",
				range: { from: "2026-11-01T00:00:00Z", to: "2026-11-06T00:00:00Z" },
			},
		});
		expect((await run(query)).rows).toHaveLength(10);
		const capped = await run(query, 4);
		expect(capped.rows).toHaveLength(4);
		expect(capped.truncated).toBe(true);
	});
});
