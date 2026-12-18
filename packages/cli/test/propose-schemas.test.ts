import type { DbSchema } from "@derive-to/dashboards-core";
import { PGlite } from "@electric-sql/pglite";
import { postgresConnection } from "derive-dashboards";
import { describe, expect, it } from "vitest";
import { proposeModel, run } from "../src/index";

type Table = DbSchema["tables"][number];

const id = { name: "id", type: "integer", nullable: false } as const;
const users = (schema: string): Table => ({
	schema,
	name: "users",
	kind: "table",
	columns: [id],
	keys: [{ primary: true, columns: ["id"] }],
	foreignKeys: [],
	checks: [],
});
/** A `users` that cannot be a source: a view, which holds no key. */
const keyless = (schema: string): Table => ({ ...users(schema), kind: "view", keys: [] });
/** Orders in `public`, whose `user_id` points at a `users`: in the schema given, or in none said. */
const orders = (into: { schema?: string }): Table => ({
	schema: "public",
	name: "orders",
	kind: "table",
	columns: [id, { name: "user_id", type: "integer", nullable: false }],
	keys: [{ primary: true, columns: ["id"] }],
	foreignKeys: [{ columns: ["user_id"], references: { ...into, table: "users", columns: ["id"] } }],
	checks: [],
});
const JOIN = { user: { to: "users", on: [["user_id", "id"]], relationship: "many_to_one" } };

describe("a foreign key that names its schema", () => {
	it.each([
		[
			"joins the table of that name in the schema it points into",
			[users("public")],
			"public",
			JOIN,
		],
		[
			"joins a table of that name in another schema when it is the only one",
			[users("auth")],
			"auth",
			JOIN,
		],
		[
			"does not join the other schema's table of the same name",
			[users("auth"), users("public")],
			"auth",
			undefined,
		],
		["does not join a table it does not point at", [users("public")], "auth", undefined],
		[
			"joins the keyed table it points at, whatever keyless one shares its name",
			[users("public"), keyless("staging")],
			"public",
			JOIN,
		],
		[
			"joins the table the source reads, where two keyed ones share its name",
			[users("public"), users("z")],
			"z",
			JOIN,
		],
	])("%s", (_case, others, schema, joins) => {
		const { model } = proposeModel({ tables: [...others, orders({ schema })] }, {});
		expect(model.sources.orders?.joins).toEqual(joins);
	});

	it("is joined by name alone when the connection names no schema", () => {
		const { model } = proposeModel({ tables: [users("public"), orders({})] }, {});
		expect(model.sources.orders?.joins).toEqual(JOIN);
	});
});

describe("a name two schemas hold", () => {
	it.each([
		["the last keyed table of the name", [users("public"), users("z")], "z"],
		["the keyed one, not a keyless one after it", [users("public"), keyless("staging")], "public"],
		["the keyed one, not a keyless one before it", [keyless("archive"), users("public")], "public"],
	])("is read from the schema of %s, and the source says so", (_case, tables, schema) => {
		const { model, notes } = proposeModel({ tables }, {});
		expect(model.sources.users).toMatchObject({ table: "users", schema });
		expect(notes).toContain(
			`users is in more than one schema (${tables.map((t) => t.schema).join(", ")}). The source reads ${schema}.users. Confirm, or change its schema.`,
		);
	});

	it("names the schema of the one left out for having no key", () => {
		const { notes } = proposeModel({ tables: [users("public"), keyless("staging")] }, {});
		expect(notes).toContain(
			"staging.users has no unique key, so it is left out. Add a primary key to read it.",
		);
	});

	it("is not said to be read where the tenant rule leaves the source out", () => {
		const org = { name: "org_id", type: "integer", nullable: false } as const;
		const tied = { ...users("auth"), columns: [id, org] };
		const { model, notes } = proposeModel({ tables: [tied, users("public")] }, { org: "org_id" });
		expect(model.sources).toEqual({});
		expect(notes.filter((note) => note.includes("The source reads"))).toEqual([]);
		expect(notes).toContain(
			"public.users has no org_id and no foreign key to a table that does, so it is left out.",
		);
	});

	it("is said once of a source the tenant rule keeps", () => {
		const org = { name: "org_id", type: "integer", nullable: false } as const;
		const tied = { ...users("z"), columns: [id, org] };
		const { model, notes } = proposeModel({ tables: [users("public"), tied] }, { org: "org_id" });
		expect(model.sources.users).toMatchObject({ table: "users", schema: "z" });
		expect(notes.filter((note) => note.includes("The source reads"))).toEqual([
			"users is in more than one schema (public, z). The source reads z.users. Confirm, or change its schema.",
		]);
	});

	it("is not said of a name one schema holds: the source is as it was", () => {
		const { model, notes } = proposeModel(
			{ tables: [users("auth"), orders({ schema: "auth" })] },
			{},
		);
		expect(model.sources.users).not.toHaveProperty("schema");
		expect(model.sources.orders).not.toHaveProperty("schema");
		expect(notes.filter((note) => note.includes("more than one schema"))).toEqual([]);
	});

	it("gives a model whose join reads the table the key points at, on a real database", async () => {
		const db = new PGlite();
		const source = postgresConnection({
			run: async (text, params) =>
				(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
		});
		await db.exec(`CREATE SCHEMA z;
			CREATE TABLE public.accounts (id integer PRIMARY KEY);
			CREATE TABLE z.accounts (id integer PRIMARY KEY);
			CREATE TABLE public.events (id integer PRIMARY KEY, account_id integer NOT NULL REFERENCES z.accounts (id));`);
		const { model } = proposeModel(await source.introspect(), {});
		expect(model.sources.accounts).toMatchObject({ table: "accounts", schema: "z" });
		expect(model.sources.events?.joins).toEqual({
			account: { to: "accounts", on: [["account_id", "id"]], relationship: "many_to_one" },
		});
		const err: string[] = [];
		const io = { cwd: "", out: () => {}, err: (line: string) => err.push(line) };
		expect(await run(["check"], io, { connection: source, model })).toBe(0);
		expect(err).toEqual([]);
		await db.close();
	});
});
