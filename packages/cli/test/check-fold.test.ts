import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { postgresConnection } from "derive-dashboards";
import { afterAll, describe, expect, it } from "vitest";
import { run } from "../src/index";

/**
 * A dimension that compares without case needs the fold function in the database. Without it,
 * check used to pass and every query on the source failed; now check says so and how to fix it.
 */
const db = new PGlite();
const connection = postgresConnection({
	run: async (text, params) =>
		(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
});
afterAll(() => db.close());

const model = {
	version: 1 as const,
	sources: {
		person: {
			in: "main",
			key: ["id"],
			measures: { count: { kind: "count" as const, merge: "sum" as const } },
			dimensions: { email: { kind: "string" as const, column: "email", collation: "ci" as const } },
		},
	},
};

const io = (lines: string[]) => ({
	cwd: "",
	out: (l: string) => lines.push(l),
	err: (l: string) => lines.push(l),
});

describe("check and a dimension that compares without case", () => {
	it("names the missing fold function, then passes once it is there", async () => {
		await db.exec("CREATE TABLE person (id text PRIMARY KEY, email text)");
		const before: string[] = [];
		expect(await run(["check"], io(before), { connection, model })).toBe(1);
		expect(before.join("\n")).toContain("FOLD_FUNCTION_MISSING  sources.person.dimensions.email");
		await db.exec(foldFunctionSql());
		const after: string[] = [];
		expect(await run(["check"], io(after), { connection, model })).toBe(0);
	});
});
