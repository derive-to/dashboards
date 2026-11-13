import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureDatabase, session } from "../conformance/pglite";
import { EngineError, runQuery } from "../src/engine/index";
import { defineModel, type ReadSession, shareOf, type WireQuery } from "../src/index";
import { type DataRow, evaluate } from "../src/oracle/index";

/**
 * How many statements a query runs, and how often each reads the fact: what the engine's
 * shapes save. Answers are checked against the oracle by the laws; these pin the shapes.
 */
const model = defineModel({
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		line: {
			table: "line",
			in: "main",
			key: ["id"],
			tenant: { columns: { org: "org_id" } },
			policy: "all",
			measures: {
				count: { kind: "count", merge: "sum" },
				amount: {
					kind: "sum",
					of: "amount",
					numeric: { scale: 2, stored: "decimal" },
					merge: "sum",
				},
				avgScore: { kind: "avg", of: "score", numeric: "float", merge: "none" },
				people: { kind: "count", distinct: "person", merge: "none" },
			},
			dimensions: {
				team: { kind: "string", column: "team", collation: "ci" },
				status: { kind: "string", column: "status", collation: "binary" },
				at: { kind: "time", column: "at", storage: "text_parseable" },
			},
		},
	},
});

// [id, org, team, status, amount, score, person, at]: a text time, one of them not a time.
const rows: DataRow[] = (
	[
		["a", "o1", "Red", "open", "1.50", 1, "u1", "2026-11-01T03:30:00Z"],
		["b", "o1", "red", "done", "2.00", 2, "u2", "2026-11-01T06:30:00Z"],
		["c", "o1", "Blue", "open", "4.25", 4, "u1", "2026-11-03T12:00:00+01:00"],
		["d", "o2", "Blue", "open", "NaN", 8, "u3", "2026-11-02T00:00:00Z"],
		["e", "o2", "Blue", "done", "1.00", 8, "u3", "nonsense"],
		["f", "o2", "Blue", "late", "2.00", 8, "u3", "2026-11-04T00:00:00Z"],
	] as const
).map(([id, org_id, team, status, amount, score, person, at]) => ({
	id,
	org_id,
	team,
	status,
	amount,
	score,
	person,
	at,
}));

let db: PGlite;
beforeAll(async () => {
	db = await fixtureDatabase(model, { line: rows });
});
afterAll(() => db.close());

const principal = { channel: "user" as const, viewer: { id: "u1", tenant: { org: "o1" } } };
const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
const NOW = new Date("2026-11-11T00:00:00Z");

async function statements(query: WireQuery, org = "o1") {
	const texts: string[] = [];
	const inner = session(db);
	const s: ReadSession = {
		run: (statement) => {
			texts.push(statement.text);
			return inner.run(statement);
		},
	};
	const input = {
		model,
		query,
		principal: { ...principal, viewer: { ...principal.viewer, tenant: { org } } },
		now: NOW,
		calendar,
	};
	const answer = (await runQuery(input, s)).answer;
	// Each statement's reads of the fact's relation, past its definition in WITH.
	const reads = texts.map((t) => t.split('FROM "v_line"').length - 1);
	return { answer, reads, texts };
}

const q = (measures: string[], more: Partial<WireQuery> = {}): WireQuery => ({
	kind: "aggregate",
	source: "line",
	measures: measures.map((measure, i) => ({ id: `m${i + 1}` as const, measure })),
	...more,
});
const byTeam = { dimensions: [{ id: "d1" as const, member: "line.team" }] };
const AT = {
	dimension: "line.at",
	range: { from: "2026-10-31T00:00:00Z", to: "2026-11-05T00:00:00Z" },
};

describe("the statements a query runs", () => {
	it("counts NaN in the statement that reads the rows, not one of its own", async () => {
		const { answer, reads } = await statements(q(["line.amount"]));
		expect(answer.rows).toEqual([[{ t: "decimal", v: "7.75" }]]);
		expect(reads).toEqual([1]);
	});

	it("still refuses a NaN in a group the limit leaves out", async () => {
		const query = q(["line.amount"], {
			dimensions: [{ id: "d1", member: "line.status" }],
			limit: 1,
			order: [{ by: "d1", dir: "asc" }],
		});
		// The database returns done and late (the limit and one more); open, with the NaN, is
		// left out by the LIMIT but counted by the window.
		const refused = statements(query, "o2");
		await expect(refused).rejects.toThrow(EngineError);
		await expect(refused).rejects.toMatchObject({ code: "NUMERIC_STORAGE" });
	});

	it("groups a key without case in one read of the fact, when every measure merges", async () => {
		const { answer, reads } = await statements(q(["line.count", "line.avgScore"], byTeam));
		expect(answer.rows).toEqual([
			["Blue", { t: "int", v: "1" }, 4],
			["Red", { t: "int", v: "2" }, 1.5],
		]);
		expect(reads).toEqual([1]);
	});

	it("keeps the fold join for a distinct count, which does not merge", async () => {
		const { reads } = await statements(q(["line.people"], byTeam));
		expect(reads).toEqual([2]);
	});

	it("ranks two dimensions with their own limits in one statement", async () => {
		const query = q(["line.count"], {
			dimensions: [
				{ id: "d1", member: "line.team", limit: 1, other: true },
				{ id: "d2", member: "line.status", limit: 1, rankBy: { by: "m1", dir: "asc" } },
			],
		});
		const { answer, reads } = await statements(query);
		const input = { model, data: { line: rows }, query, principal, now: NOW, calendar };
		const { columns: _columns, ...expected } = evaluate(input);
		expect(answer).toEqual(expected);
		// Both rankings, then the kept rows and the rows Other folds, in one read of the fact.
		expect(reads).toEqual([1, 1]);
	});

	it("ranks and splits a cut that compares periods in one statement per period", async () => {
		const query = q(["line.count"], {
			dimensions: [
				{ id: "d1", member: "line.status", limit: 1 },
				{ id: "d2", member: "line.team", limit: 1, other: true },
			],
			time: { ...AT, compare: "previous_period" },
		});
		const { answer, reads } = await statements(query);
		const input = { model, data: { line: rows }, query, principal, now: NOW, calendar };
		const { columns: _columns, ...expected } = evaluate(input);
		expect(answer).toEqual(expected);
		// Both rankings (the period asked only), then the kept rows and Other's in each period.
		expect(reads).toEqual([1, 1, 1]);
	});

	it("reads only the groups of the period asked in the comparison period", async () => {
		const query = q(["line.count"], {
			dimensions: [{ id: "d1", member: "line.status" }],
			// Open in November 3 and 4; open and done the two days before.
			time: {
				dimension: "line.at",
				range: { from: "2026-11-03T00:00:00Z", to: "2026-11-05T00:00:00Z" },
				compare: "previous_period",
			},
		});
		const { answer, texts } = await statements(query);
		const input = { model, data: { line: rows }, query, principal, now: NOW, calendar };
		const { columns: _columns, ...expected } = evaluate(input);
		expect(answer).toEqual(expected);
		expect(answer.compare?.rows).toEqual([["open", { t: "int", v: "1" }]]);
		// The groups, then the earlier period's rows of those groups alone.
		expect(texts.map((t) => t.includes("AS kept("))).toEqual([false, true]);
	});

	it("reads a text time once per row for its range and its buckets", async () => {
		const query = q(["line.count"], { ...byTeam, time: { ...AT, grain: "hour" } });
		const texts: string[] = [];
		const inner = session(db);
		const zoned = { ...calendar, timezone: "America/New_York" };
		const input = { model, query, principal, now: NOW, calendar: zoned };
		const { answer } = await runQuery(input, {
			run: (statement) => {
				texts.push(statement.text);
				return inner.run(statement);
			},
		});
		const { columns: _columns, ...expected } = evaluate({ ...input, data: { line: rows } });
		expect(answer).toEqual(expected);
		// The groups, then their rows by hour: each parses the text once, in a lateral subquery
		// whose value the range and every clock-change arm read.
		expect(texts.map((t) => t.split('"f"."at" ~').length - 1)).toEqual([1, 1]);
	});

	it("runs a statement once when two levels are the same statement", async () => {
		// With no dimension, the totals by day and the rows by day are one statement.
		const time = { ...AT, grain: "day" as const };
		const { answer, reads } = await statements(q(["line.count"], { time, total: true }));
		expect(answer.totals).toEqual(answer.rows);
		expect(reads).toEqual([1]);
	});

	it("compares a member without case by an expression an index can hold", async () => {
		await db.exec("CREATE INDEX line_team_fold ON line (derive_dashboards_fold(team))");
		const filters = { member: "line.team", op: "in" as const, values: ["RED", "blue"] };
		const texts: { text: string; params: readonly unknown[] }[] = [];
		const input = { model, query: q(["line.count"], { filters }), principal, now: NOW, calendar };
		const inner = session(db);
		const { answer } = await runQuery(input, {
			run: (statement) => {
				texts.push(statement);
				return inner.run(statement);
			},
		});
		expect(answer.rows).toEqual([[{ t: "int", v: "3" }]]);
		await db.exec("SET enable_seqscan = off");
		const plans = await Promise.all(
			texts.map((s) => db.query<{ "QUERY PLAN": string }>(`EXPLAIN ${s.text}`, [...s.params])),
		);
		await db.exec("RESET enable_seqscan; DROP INDEX line_team_fold");
		const plan = plans.flatMap((p) => p.rows.map((r) => r["QUERY PLAN"])).join("\n");
		expect(plan).toContain("line_team_fold");
	});

	it("reads a share's total beside the groups", async () => {
		const query = q(["line.count"], {
			...byTeam,
			calc: [{ id: "c1", formula: shareOf("m1") }],
			total: true,
		});
		const { answer, reads } = await statements(query);
		expect(answer.totals).toEqual([[{ t: "int", v: "3" }, expect.anything()]]);
		expect(reads).toEqual([1]);
	});
});
