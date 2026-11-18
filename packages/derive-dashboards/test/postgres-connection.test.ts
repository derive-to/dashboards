import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { postgresConnection } from "../src/index";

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

	it("begins a transaction Postgres keeps open, read-only, at repeatable read, with the timeout", async () => {
		const db = new PGlite();
		// Postgres takes seconds to start on a busy machine: the deadline below starts once it is up.
		await db.waitReady;
		const source = postgresConnection({
			run: () => Promise.reject(new Error("not used with a transaction")),
			sendsBegin: true,
			transaction: async (fn, begin) => {
				await db.exec(begin);
				const value = await fn(
					async (text) => (await db.query<unknown[]>(text, [], { rowMode: "array" })).rows,
				);
				await db.exec("COMMIT");
				return value;
			},
		});
		const show = {
			text: "SELECT current_setting('transaction_isolation'), current_setting('transaction_read_only'), current_setting('statement_timeout') <> '0'",
			params: [],
		};
		const out = await source.session(options(Date.now() + 5000), (s) => s.run(show));
		expect(out.value.rows).toEqual([["repeatable read", "on", true]]);
		await db.close();
	}, 30_000);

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
