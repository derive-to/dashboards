import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { postgresConnection } from "../src/index";

/**
 * Two schemas hold a `users`, two tables join to the same dotted text (`ops."eu.runs"` and
 * `"ops.eu".runs`), and one name is everything a quoted identifier may hold.
 */
const SCHEMA = `
CREATE SCHEMA auth;
CREATE SCHEMA ops;
CREATE SCHEMA "ops.eu";
CREATE TABLE auth.users (id int PRIMARY KEY, email text NOT NULL);
CREATE TABLE public.users (id int PRIMARY KEY, name text);
CREATE TABLE public.orders (
	id int PRIMARY KEY,
	user_id int NOT NULL REFERENCES auth.users (id),
	buyer_id int REFERENCES public.users (id),
	total numeric(10, 2) CHECK (total >= 0)
);
CREATE TABLE ops."eu.runs" (a int PRIMARY KEY, b text);
CREATE TABLE "ops.eu".runs (x int, y int, z int, CHECK (x > 0));
CREATE TABLE public."odd ""name"", \\ and {""json"": [1]}" (id int PRIMARY KEY);
CREATE VIEW public.recent AS SELECT id FROM public.orders;`;

const ODD = 'odd "name", \\ and {"json": [1]}';
const ORDERS = { schema: "public", name: "orders" };

const db = new PGlite();
const sent: { params: readonly unknown[]; rows: number }[] = [];
const source = postgresConnection({
	run: async (text, params) => {
		const { rows } = await db.query<unknown[]>(text, [...params], { rowMode: "array" });
		sent.push({ params, rows: rows.length });
		return rows;
	},
});

beforeAll(async () => {
	await db.exec(SCHEMA);
});
afterAll(() => db.close());

const named = (schema: string, name: string) => (t: { schema?: string; name: string }) =>
	t.schema === schema && t.name === name;

/** A list with a hole before its one table, as a caller without types can make. */
function holed(table: unknown): unknown[] {
	const list: unknown[] = [];
	list[1] = table;
	return list;
}

describe("introspect on Postgres", () => {
	it("gives each table its own parts when two schema and table names join to the same text", async () => {
		const { tables } = await source.introspect();
		expect(tables.find(named("ops", "eu.runs"))).toMatchObject({
			columns: [{ name: "a" }, { name: "b" }],
			keys: [{ primary: true, columns: ["a"] }],
			checks: [],
		});
		const others = tables.filter(named("ops.eu", "runs"));
		expect(others.map((t) => t.columns.map((c) => c.name))).toEqual([["x", "y", "z"]]);
		expect(others.map((t) => [t.keys.length, t.checks.length])).toEqual([[0, 1]]);
	});

	it("says which schema a foreign key points into", async () => {
		const { tables } = await source.introspect();
		const links = tables.filter(named("public", "orders")).flatMap((t) => t.foreignKeys);
		expect(links).toHaveLength(2);
		expect(links).toContainEqual({
			columns: ["user_id"],
			references: { schema: "auth", table: "users", columns: ["id"] },
		});
		expect(links).toContainEqual({
			columns: ["buyer_id"],
			references: { schema: "public", table: "users", columns: ["id"] },
		});
	});
});

describe("introspectTables on Postgres", () => {
	// The law: reading some tables answers what reading all of them answers for those tables.
	it("answers for the tables asked what introspect answers for them", async () => {
		const whole = await source.introspect();
		const all = whole.tables.map((t) => ({ schema: String(t.schema), name: t.name }));
		expect(all).toContainEqual({ schema: "public", name: ODD });
		const pairs = all.flatMap((a, i) => all.slice(i + 1).map((b) => [a, b]));
		const asks = [...all.map((t) => [t]), ...pairs, all, all.toReversed()];
		for (const tables of asks) {
			const want = whole.tables.filter((t) => tables.some((a) => named(a.schema, a.name)(t)));
			// oxlint-disable-next-line no-await-in-loop -- one read at a time, each compared alone
			expect(await source.introspectTables(tables)).toEqual({ tables: want });
		}
	});

	it("leaves out a table that is not there, and one asked for twice is read once", async () => {
		const { tables } = await source.introspectTables([
			ORDERS,
			{ schema: "public", name: "nope" },
			ORDERS,
			{ schema: "nope", name: "orders" },
		]);
		expect(tables.map((t) => [t.schema, t.name, t.columns.length])).toEqual([
			["public", "orders", 4],
		]);
	});

	it("leaves out a name no table can have, where the database would refuse the question", async () => {
		const { tables } = await source.introspectTables([
			{ schema: "public", name: "or\0ders" },
			{ schema: "pub\uD800lic", name: "orders" },
			{ schema: "public", name: "\uDC00" },
			ORDERS,
		]);
		expect(tables.map((t) => [t.schema, t.name])).toEqual([["public", "orders"]]);
		sent.length = 0;
		expect(await source.introspectTables([{ schema: "public", name: "\0" }])).toEqual({
			tables: [],
		});
		expect(sent).toEqual([]);
	});

	it("asks the database for the named tables' rows only", async () => {
		sent.length = 0;
		await source.introspectTables([ORDERS]);
		expect(sent).toHaveLength(5);
		for (const statement of sent)
			expect(statement.params).toEqual(['[{"schema":"public","name":"orders"}]']);
		// One table, four columns, one key, two foreign keys and one check: nine rows, and no more.
		expect(sent.reduce((n, s) => n + s.rows, 0)).toBe(9);
	});

	it("sends nothing when asked for no tables", async () => {
		sent.length = 0;
		expect(await source.introspectTables([])).toEqual({ tables: [] });
		expect(sent).toEqual([]);
	});

	it.each([
		["one table and not a list", ORDERS],
		["a name and not a table", ["orders"]],
		["a table with no schema", [{ name: "orders" }]],
		["a name that is not text", [{ schema: "public", name: 7 }]],
		["a list with a hole in it", holed(ORDERS)],
		["nothing", undefined],
		["null", null],
	])("refuses %s, saying what to pass, and sends nothing", async (_case, tables) => {
		sent.length = 0;
		// A caller without types: the wrong shape is the case.
		const asked = tables as never;
		await expect(source.introspectTables(asked)).rejects.toMatchObject({
			name: "StartError",
			code: "OPTIONS_INVALID",
			issues: [
				{
					path: ["tables"],
					message: "Pass the tables to read as an array of { schema, name }, each a string.",
				},
			],
		});
		expect(sent).toEqual([]);
	});
});
