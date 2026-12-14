import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixtureDatabase, session } from "../conformance/pglite";
import { EngineError, provideQuery, runQuery } from "../src/engine/index";
import { shareOf, type WireQuery } from "../src/index";
import { evaluate } from "../src/oracle/index";
import {
	AT,
	byStatus,
	byTeam,
	calendar,
	DAYS,
	events,
	model,
	NOW,
	principal,
	q,
	rows,
	single,
	statements,
} from "./fixtures/statements";

/**
 * How many statements a query runs, and how often each reads the fact: what the engine's
 * shapes save. Answers are checked against the oracle by the laws; these pin the shapes.
 */
let db: PGlite;
beforeAll(async () => {
	db = await fixtureDatabase(model, { line: rows });
});
afterAll(() => db.close());

describe("the statements a query runs", () => {
	it("counts NaN in the statement that reads the rows, not one of its own", async () => {
		const { answer, reads } = await statements(db, q(["line.amount"]));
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
		const refused = statements(db, query, "o2");
		await expect(refused).rejects.toThrow(EngineError);
		await expect(refused).rejects.toMatchObject({ code: "NUMERIC_STORAGE" });
	});

	it("groups a key without case in one read of the fact, when every measure merges", async () => {
		const { answer, reads } = await statements(db, q(["line.count", "line.avgScore"], byTeam));
		expect(answer.rows).toEqual([
			["Blue", { t: "int", v: "1" }, 4],
			["Red", { t: "int", v: "2" }, 1.5],
		]);
		expect(reads).toEqual([1]);
	});

	it("keeps the fold join for a distinct count, which does not merge", async () => {
		const { reads } = await statements(db, q(["line.people"], byTeam));
		expect(reads).toEqual([2]);
	});

	it("ranks two dimensions with their own limits in one statement", async () => {
		const query = q(["line.count"], {
			dimensions: [
				{ id: "d1", member: "line.team", limit: 1, other: true },
				{ id: "d2", member: "line.status", limit: 1, rankBy: { by: "m1", dir: "asc" } },
			],
		});
		const { answer, reads } = await statements(db, query);
		const input = { model, data: { line: rows }, query, principal, now: NOW, calendar };
		const { columns: _columns, ...expected } = evaluate(input);
		expect(answer).toEqual(expected);
		// Both rankings, then the kept rows and the rows Other folds, in one read of the fact.
		expect(reads).toEqual([1, 1]);
	});

	it("keeps an empty first minute through comparison, ranking and zero fill", async () => {
		const query = q(["line.count"], {
			dimensions: [{ id: "d1", member: "line.status", limit: 1 }],
			time: {
				dimension: "line.at",
				range: { last: 1, unit: "day", includeCurrent: true },
				grain: "day",
				whole: true,
				compare: "previous_period",
			},
			fill: "zero",
		});
		const input = { model, data: { line: rows }, query, principal, now: NOW, calendar };
		const { answer } = await statements(db, query);
		expect(answer.rows).toEqual([]);
		expect(answer.compare?.rows).toEqual([]);
		const { columns: _columns, ...expected } = evaluate(input);
		expect(answer).toEqual(expected);
	});

	it("gives a provider the same empty period with and without a grain", async () => {
		const query = q(["line.count"], {
			...byStatus,
			time: {
				dimension: "line.at",
				range: { last: 1, unit: "day", includeCurrent: true },
				grain: "day",
				whole: true,
				compare: "previous_period",
			},
		});
		const input = { model, query, principal, now: NOW, calendar };
		const { answer } = await provideQuery(
			input,
			{
				kind: "provider",
				answer: (read) => {
					expect(read.range?.from).toBe("2026-11-11T00:00:00.000000Z");
					expect(read.range?.from).toEqual(read.range?.to);
					expect(read.compare?.from).toBe("2026-11-10T00:00:00.000000Z");
					expect(read.compare?.to).toEqual(read.compare?.from);
					return Promise.resolve({ rows: [], compare: { rows: [] } });
				},
			},
			{ signal: new AbortController().signal, deadline: Number.POSITIVE_INFINITY },
		);
		const { columns: _columns, ...expected } = evaluate({ ...input, data: { line: rows } });
		expect(answer).toEqual(expected);
	});

	it("ranks and splits a cut that compares periods in one statement per period", async () => {
		const query = q(["line.count"], {
			dimensions: [
				{ id: "d1", member: "line.status", limit: 1 },
				{ id: "d2", member: "line.team", limit: 1, other: true },
			],
			time: { ...AT, compare: "previous_period" },
		});
		const { answer, reads } = await statements(db, query);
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
		const { answer, texts } = await statements(db, query);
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
		// The rows by hour with their groups: the text parsed once, in a lateral subquery whose
		// value the range and every clock-change arm read. Then the count of texts that do not
		// read, over the rows without the range: parsed once there too.
		expect(texts.map((t) => t.split('"f"."at" ~').length - 1)).toEqual([1, 1]);
	});

	it("counts the time values that do not read in one statement, and none for a typed column", async () => {
		const text = await statements(db, q(["line.count"], { time: { ...AT, grain: "day" } }));
		expect(text.unread).toBe(1);
		const untimed = await statements(db, q(["line.count"]));
		expect(untimed.unread).toBe(0);
	});

	it("runs a statement once when two levels are the same statement", async () => {
		// With no dimension, the totals by day and the rows by day are one statement.
		const time = { ...AT, grain: "day" as const };
		const { answer, reads } = await statements(db, q(["line.count"], { time, total: true }));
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

	it.each([
		[
			"a time series with dimensions: its groups with its rows",
			q(["line.count"], { ...byTeam, time: DAYS }),
			[1],
		],
		[
			"a time series' top N: ranked by a window in the same statement",
			q(["line.count"], { ...byTeam, time: DAYS, limit: 1 }),
			[1],
		],
		[
			"a top N bar and Other: the total as windows on the ranked groups",
			q(["line.amount"], { ...byStatus, limit: 1, other: true }),
			[1],
		],
		[
			"a weekly top N and Other: the kept groups' rows, then Other's",
			q(["line.count"], { ...byStatus, time: { ...AT, grain: "week" }, limit: 1, other: true }),
			[1, 1],
		],
		[
			"a time series with a per-dimension top N and Other: the ranking, then both in one",
			q(["line.count"], {
				dimensions: [{ id: "d1", member: "line.status", limit: 1, other: true }],
				time: DAYS,
			}),
			[1, 1],
		],
	])("reads %s", async (_name, query, expected) => {
		const { answer, reads } = await statements(db, query);
		const input = { model, data: { line: rows }, query, principal, now: NOW, calendar };
		const { columns: _columns, ...oracle } = evaluate(input);
		expect(answer).toEqual(oracle);
		expect(reads).toEqual(expected);
	});

	it("reads a single-tenant model's time series without the instant where no bucket is read", async () => {
		const own = await fixtureDatabase(single, { event: events });
		const query: WireQuery = {
			kind: "aggregate",
			source: "event",
			measures: [{ id: "m1", measure: "event.count" }],
			dimensions: [{ id: "d1", member: "event.kind" }],
			calc: [{ id: "c1", formula: shareOf("m1") }],
			time: { dimension: "event.at", range: AT.range, grain: "day" },
		};
		const texts: string[] = [];
		const inner = session(own);
		const viewer = { channel: "user" as const, viewer: { id: "u1" } };
		const input = { model: single, query, principal: viewer, now: NOW, calendar };
		const { answer } = await runQuery(input, {
			run: (statement) => {
				texts.push(statement.text);
				return inner.run(statement);
			},
		});
		await own.close();
		const { columns: _columns, ...expected } = evaluate({ ...input, data: { event: events } });
		expect(answer).toEqual(expected);
		// The totals by day, the total of the range, then the rows by day with their groups: only
		// the levels that read the bucket compute the instant, no tenant test in any.
		expect(texts.map((t) => t.includes("LATERAL"))).toEqual([true, false, true]);
		expect(texts.some((t) => t.includes("org"))).toBe(false);
	});

	it("reads a share's total beside the groups", async () => {
		const query = q(["line.count"], {
			...byTeam,
			calc: [{ id: "c1", formula: shareOf("m1") }],
			total: true,
		});
		const { answer, reads } = await statements(db, query);
		expect(answer.totals).toEqual([[{ t: "int", v: "3" }, expect.anything()]]);
		expect(reads).toEqual([1]);
	});
});
