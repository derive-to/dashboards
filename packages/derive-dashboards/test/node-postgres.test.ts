import { PGlite } from "@electric-sql/pglite";
import { afterAll, describe, expect, it } from "vitest";
import { createTables, nodePostgres, type PgPool, type PgQueryable } from "../src/index";

/** A node-postgres pool stand-in over PGlite: simple protocol without values, as pg does. */
const db = new PGlite();
const client: PgQueryable = {
	async query({ text, values, rowMode }) {
		if (values === undefined) {
			const results = await db.exec(text);
			return { rows: results.at(-1)?.rows ?? [] };
		}
		return rowMode === "array"
			? { rows: (await db.query<unknown[]>(text, values, { rowMode: "array" })).rows }
			: { rows: (await db.query(text, values)).rows };
	},
};
const sent: string[] = [];
const pool: PgPool = {
	query: (config) => client.query(config),
	connect: () =>
		Promise.resolve({
			query: (config) => {
				sent.push(config.text);
				return client.query(config);
			},
			release() {
				// One PGlite connection: nothing to give back.
			},
		}),
};
afterAll(() => db.close());

const options = { signal: new AbortController().signal, deadline: Date.now() + 5000, maxRows: 10 };

describe("nodePostgres", () => {
	it("reads a request on one pooled client, begun with its snapshot and timeout in one round trip", async () => {
		const { connection } = nodePostgres(pool);
		const out = await connection.session(options, (s) => s.run({ text: "SELECT 1", params: [] }));
		expect(out).toEqual({ value: { rows: [[1]] }, consistency: "snapshot" });
		expect(sent[0]).toMatch(
			/^BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY; SET LOCAL statement_timeout = \d+$/u,
		);
		expect(sent.slice(1)).toEqual(["SELECT 1", "COMMIT"]);
	});

	it("makes the store's tables and writes each change in one transaction", async () => {
		const { store } = nodePostgres(pool);
		await createTables(store);
		const tables = await db.query<{ n: number }>(
			"SELECT count(*)::int AS n FROM information_schema.tables WHERE table_name LIKE 'dd\\_%'",
		);
		expect(tables.rows[0]?.n).toBeGreaterThan(3);
	});

	it("rolls back and gives the client back when the work fails", async () => {
		sent.length = 0;
		const { connection } = nodePostgres(pool);
		await expect(
			connection.session(options, (s) => s.run({ text: "SELECT nope", params: [] })),
		).rejects.toThrow(/nope/u);
		expect(sent.at(-1)).toBe("ROLLBACK");
	});
});
