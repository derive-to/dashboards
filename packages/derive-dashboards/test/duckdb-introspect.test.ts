import type { Sql } from "@derive-to/dashboards-core";
import { DuckDBInstance } from "@duckdb/node-api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { catalog } from "../src/duckdb/catalog";
import { query } from "../src/duckdb/driver";
import { duckdbConnection } from "../src/index";

/**
 * Two tables join to the same dotted text (`ops."eu.runs"` and `"ops.eu".runs`), one name is
 * everything a quoted identifier may hold, and `recent` is a view of one column.
 */
const SCHEMA = `
CREATE SCHEMA ops;
CREATE SCHEMA "ops.eu";
CREATE TABLE users (id INTEGER PRIMARY KEY, name VARCHAR);
CREATE TABLE orders (
	id INTEGER PRIMARY KEY,
	user_id INTEGER NOT NULL REFERENCES users (id),
	total DECIMAL(10, 2) CHECK (total >= 0)
);
CREATE TABLE ops."eu.runs" (a INTEGER PRIMARY KEY, b VARCHAR);
CREATE TABLE "ops.eu".runs (x INTEGER, y INTEGER, z INTEGER, CHECK (x > 0));
CREATE TABLE "odd ""name"", \\ and {""json"": [1]}" (id INTEGER PRIMARY KEY);
CREATE VIEW recent AS SELECT id FROM orders;`;

const ODD = 'odd "name", \\ and {"json": [1]}';
const RECENT = { schema: "main", name: "recent" };

let db: DuckDBInstance;
let connection: ReturnType<typeof duckdbConnection>;
const opened = { connections: 0 };
beforeAll(async () => {
	db = await DuckDBInstance.create(":memory:");
	const setup = await db.connect();
	try {
		await setup.run(SCHEMA);
	} finally {
		setup.closeSync();
	}
	connection = duckdbConnection({
		connect: () => {
			opened.connections += 1;
			return db.connect();
		},
	});
});
afterAll(() => {
	db.closeSync();
});

const named = (schema: string, name: string) => (t: { schema?: string; name: string }) =>
	t.schema === schema && t.name === name;

describe("introspectTables on DuckDB", () => {
	// The law: reading some tables answers what reading all of them answers for those tables.
	it("answers for the tables asked what introspect answers for them", async () => {
		const whole = await connection.introspect();
		const all = whole.tables.map((t) => ({ schema: String(t.schema), name: t.name }));
		expect(all).toHaveLength(6);
		expect(all).toContainEqual({ schema: "main", name: ODD });
		const pairs = all.flatMap((a, i) => all.slice(i + 1).map((b) => [a, b]));
		const asks = [...all.map((t) => [t]), ...pairs, all, all.toReversed()];
		for (const tables of asks) {
			const want = whole.tables.filter((t) => tables.some((a) => named(a.schema, a.name)(t)));
			// oxlint-disable-next-line no-await-in-loop -- one read at a time, each compared alone
			expect(await connection.introspectTables(tables)).toEqual({ ...whole, tables: want });
		}
	});

	it("leaves out a table that is not there or cannot be named, and reads one asked for twice once", async () => {
		const { tables } = await connection.introspectTables([
			RECENT,
			{ schema: "main", name: "nope" },
			{ schema: "nope", name: "recent" },
			{ schema: "main", name: "rec\0ent" },
			{ schema: "ma\uD800in", name: "recent" },
			RECENT,
		]);
		expect(tables.map((t) => [t.schema, t.name, t.kind])).toEqual([["main", "recent", "view"]]);
	});

	it("fetches the asked tables' rows of the catalog only", async () => {
		const client = await db.connect();
		const fetched: number[] = [];
		const session = {
			run: async (statement: Sql) => {
				const out = await query(client, statement);
				fetched.push(out.rows.length);
				return out;
			},
		};
		try {
			const { tables } = await catalog(session, "main", [RECENT]);
			expect(tables.map((t) => t.name)).toEqual(["recent"]);
			// The view, its one column, and no constraint: two rows, of a catalog of six tables.
			expect(fetched).toEqual([1, 1, 0]);
		} finally {
			client.closeSync();
		}
	});

	it("opens no connection when asked for no table that could be there", async () => {
		const before = opened.connections;
		expect(await connection.introspectTables([])).toEqual({ defaultSchema: "main", tables: [] });
		expect(await connection.introspectTables([{ schema: "main", name: "\0" }])).toEqual({
			defaultSchema: "main",
			tables: [],
		});
		expect(opened.connections).toBe(before);
	});

	it.each([
		["one table and not a list", RECENT],
		["a name and not a table", ["recent"]],
		["a table with no schema", [{ name: "recent" }]],
		["nothing", undefined],
		["null", null],
	])("refuses %s, saying what to pass, and opens no connection", async (_case, tables) => {
		const before = opened.connections;
		// A caller without types: the wrong shape is the case.
		const asked = tables as never;
		await expect(connection.introspectTables(asked)).rejects.toMatchObject({
			name: "StartError",
			code: "OPTIONS_INVALID",
			issues: [{ path: ["tables"] }],
		});
		expect(opened.connections).toBe(before);
	});
});
