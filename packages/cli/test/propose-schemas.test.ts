import type { DbSchema } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { proposeModel } from "../src/index";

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
	])("%s", (_case, others, schema, joins) => {
		const { model } = proposeModel({ tables: [...others, orders({ schema })] }, {});
		expect(model.sources.orders?.joins).toEqual(joins);
	});

	it("is joined by name alone when the connection names no schema", () => {
		const { model } = proposeModel({ tables: [users("public"), orders({})] }, {});
		expect(model.sources.orders?.joins).toEqual(JOIN);
	});
});
