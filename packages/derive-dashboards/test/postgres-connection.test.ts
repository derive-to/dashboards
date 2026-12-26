import { setTimeout } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { postgresConnection, type RunSql } from "../src/index";

/** Answers all but `SELECT slow` at once, and says what it was sent. */
const slowly =
	(slow: Promise<unknown[][]>, sent: string[]): RunSql =>
	(text) => {
		sent.push(text.split(" ").slice(0, 2).join(" "));
		return text === "SELECT slow" ? slow : Promise.resolve([["0"]]);
	};

const statement = { text: "SELECT 1", params: [] };
const options = (deadline: number, signal = new AbortController().signal) => ({
	signal,
	deadline,
	maxRows: 10,
});

describe("postgresConnection", () => {
	it("reads one snapshot with the deadline as the statement timeout", async () => {
		const ran: string[] = [];
		const source = postgresConnection({
			run: () => Promise.reject(new Error("not used with a transaction")),
			transaction: (fn) =>
				fn((text) => {
					ran.push(text);
					return Promise.resolve([[1]]);
				}),
		});
		const out = await source.session(options(Date.now() + 5000), (s) => s.run(statement));
		expect(out).toEqual({ value: { rows: [[1]] }, consistency: "snapshot" });
		expect(ran[0]).toBe("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
		expect(ran[1]).toMatch(/^SET LOCAL statement_timeout = \d+$/u);
		expect(ran[2]).toBe("SELECT 1");
	});

	it("hands the transaction its begin, snapshot and timeout in one statement to send", async () => {
		const ran: string[] = [];
		const source = postgresConnection({
			run: () => Promise.reject(new Error("not used with a transaction")),
			sendsBegin: true,
			transaction: (fn, begin) => {
				ran.push(begin);
				return fn((text) => {
					ran.push(text);
					return Promise.resolve([[1]]);
				});
			},
		});
		const out = await source.session(options(Date.now() + 5000), (s) => s.run(statement));
		expect(out).toEqual({ value: { rows: [[1]] }, consistency: "snapshot" });
		expect(ran).toHaveLength(2);
		expect(ran[0]).toMatch(
			/^BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY; SET LOCAL statement_timeout = \d+$/u,
		);
		expect(ran[1]).toBe("SELECT 1");
	});

	it("answers QUERY_TIMEOUT at the deadline without a transaction, however long the statement runs", async () => {
		const never = postgresConnection({ run: () => new Promise<never>(() => {}) });
		const started = Date.now();
		await expect(
			never.session(options(Date.now() + 50), (s) => s.run(statement)),
		).rejects.toMatchObject({ status: 504, code: "QUERY_TIMEOUT" });
		expect(Date.now() - started).toBeLessThan(1000);
	});

	it("stops waiting on a statement when the request is aborted", async () => {
		const abort = new AbortController();
		const never = postgresConnection({ run: () => new Promise<never>(() => {}) });
		const waiting = never.session(options(Date.now() + 60_000, abort.signal), (s) =>
			s.run(statement),
		);
		abort.abort(new Error("gone"));
		await expect(waiting).rejects.toThrow("gone");
	});

	it("refuses a statement past the deadline, and maps Postgres's cancel to the same code", async () => {
		const late = postgresConnection({ run: () => Promise.resolve([]) });
		await expect(
			late.session(options(Date.now() - 1), (s) => s.run(statement)),
		).rejects.toMatchObject({
			status: 504,
			code: "QUERY_TIMEOUT",
		});
		const cancelled = postgresConnection({
			run: () => Promise.reject(Object.assign(new Error("canceling statement"), { code: "57014" })),
		});
		await expect(
			cancelled.session(options(Date.now() + 5000), (s) => s.run(statement)),
		).rejects.toMatchObject({ code: "QUERY_TIMEOUT" });
	});

	it("runs nothing once the request is aborted", async () => {
		let calls = 0;
		const source = postgresConnection({
			run: () => {
				calls++;
				return Promise.resolve([]);
			},
		});
		const controller = new AbortController();
		controller.abort();
		await expect(
			source.session(options(Date.now() + 5000, controller.signal), (s) => s.run(statement)),
		).rejects.toThrow("This operation was aborted");
		expect(calls).toBe(0);
	});
});

describe("inside a transaction the host holds", () => {
	/** A client of its own inside one transaction that reads as `ann`, and what was sent on it. */
	async function held() {
		const db = new PGlite();
		await db.exec(
			"CREATE TABLE note (n int); INSERT INTO note VALUES (1), (2); BEGIN; SET LOCAL app.reader = 'ann'; SET LOCAL statement_timeout = '7s'",
		);
		const sent: string[] = [];
		const run: RunSql = async (text, params) => {
			sent.push(text.split(" ").slice(0, 2).join(" "));
			return (await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows;
		};
		const source = postgresConnection({ run, inTransaction: true });
		const read = (text: string) =>
			source.session(options(Date.now() + 5000), (s) => s.run({ text, params: [] }));
		return { db, sent, read };
	}

	it("gives each read its own, so one that fails leaves the host's as it was", async () => {
		const { db, sent, read } = await held();
		const [good, bad, after] = await Promise.allSettled([
			read("SELECT count(*)::int, current_setting('app.reader') FROM note"),
			read("SELECT 1 / 0"),
			read("SELECT count(*)::int, current_setting('statement_timeout') FROM note"),
		]);
		expect(good).toMatchObject({
			value: { value: { rows: [[2, "ann"]] }, consistency: "statement" },
		});
		expect(bad).toMatchObject({ status: "rejected", reason: { message: "division by zero" } });
		expect(after).toMatchObject({ value: { value: { rows: [[2, expect.any(String)]] } } });
		// The reads took turns: each savepoint is released before the next begins.
		expect(sent.filter((text) => /SAVEPOINT|ROLLBACK/u.test(text))).toEqual([
			"SAVEPOINT dd_read",
			"RELEASE SAVEPOINT",
			"SAVEPOINT dd_read",
			"ROLLBACK TO",
			"RELEASE SAVEPOINT",
			"SAVEPOINT dd_read",
			"RELEASE SAVEPOINT",
		]);
		// The host's own transaction goes on: its reader, its timeout, and no savepoint left.
		const own = "SELECT current_setting('app.reader'), current_setting('statement_timeout')";
		expect((await db.query(own, [], { rowMode: "array" })).rows).toEqual([["ann", "7s"]]);
		await expect(db.query("RELEASE SAVEPOINT dd_read")).rejects.toThrow(/does not exist/u);
		await db.close();
	});

	it("gives the client to the next read only once a statement given up on has ended", async () => {
		const sent: string[] = [];
		const slow = Promise.withResolvers<unknown[][]>();
		const source = postgresConnection({ run: slowly(slow.promise, sent), inTransaction: true });
		const left = new AbortController();
		const read = (text: string, signal?: AbortSignal) =>
			source.session(options(Date.now() + 5000, signal), (s) => s.run({ text, params: [] }));
		const given = read("SELECT slow", left.signal);
		const next = read("SELECT next");
		await expect.poll(() => sent.at(-1)).toBe("SELECT slow");
		left.abort(new Error("gone"));
		// Its person has left, and the client still runs it: nothing else is sent on it.
		await setTimeout(20);
		expect(sent.at(-1)).toBe("SELECT slow");
		slow.reject(new Error("canceling statement"));
		await expect(given).rejects.toThrow("gone");
		await expect(next).resolves.toMatchObject({ value: { rows: [["0"]] } });
		const after = sent.slice(sent.indexOf("SELECT slow") + 1);
		expect(after.slice(0, 3)).toEqual(["ROLLBACK TO", "RELEASE SAVEPOINT", "SAVEPOINT dd_read"]);
	});

	it("is refused with a `transaction` beside it, naming the option", () => {
		const both = () =>
			postgresConnection({
				run: () => Promise.resolve([]),
				transaction: (fn) => fn(() => Promise.resolve([])),
				inTransaction: true,
			});
		expect(both).toThrow(/`inTransaction: true` when `run` is already inside yours/u);
	});
});

describe("a value the column's type cannot read", () => {
	it("is refused with a reason that points at the tenant values, not as a server error", async () => {
		const db = new PGlite();
		const source = postgresConnection({
			run: async (text, params) =>
				(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
		});
		const bad = { text: "SELECT 1 WHERE 1 = $1::int", params: ["acme"] };
		await expect(
			source.session(options(Date.now() + 5000), (s) => s.run(bad)),
		).rejects.toMatchObject({ status: 400, code: "QUERY_INVALID" });
		await db.close();
	});
});

describe("a driver set up the wrong way", () => {
	it("is named when rows come back as objects, not arrays", async () => {
		const source = postgresConnection({
			// pg's rows are `any[]`, so this compiles for a host too.
			run: () => Promise.resolve([{ n: 1 }] as never),
		});
		await expect(
			source.session(options(Date.now() + 5000), (s) => s.run(statement)),
		).rejects.toThrow(/rowMode: "array"/u);
	});
});

describe("describing a source's own sql", () => {
	it("names each column's type without reading a row, and fails with Postgres's message on a missing one", async () => {
		const db = new PGlite();
		await db.exec(
			"CREATE TABLE job (id text, org_id integer, cost numeric(12,2), at timestamptz); INSERT INTO job VALUES ('a', 1, 2.5, now())",
		);
		const source = postgresConnection({
			run: async (text, params) =>
				(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
		});
		const columns = await source.describe?.("SELECT id, org_id, cost, at FROM job;", [
			"id",
			"org_id",
			"cost",
			"at",
		]);
		expect(columns?.map((c) => [c.name, c.type])).toEqual([
			["id", "text"],
			["org_id", "integer"],
			["cost", "numeric"],
			["at", "timestamptz"],
		]);
		await expect(source.describe?.("SELECT id FROM job", ["missing"])).rejects.toThrow(/missing/u);
		await db.close();
	});
});
