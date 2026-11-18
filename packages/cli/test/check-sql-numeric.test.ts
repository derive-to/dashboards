import { PGlite } from "@electric-sql/pglite";
import { postgresConnection } from "derive-dashboards";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { run } from "../src/index";

/**
 * A source of its own sql is described by its result's types, which carry no precision or
 * scale: `CAST(amount AS numeric(18, 2))` reads as numeric. An exact measure over it takes its
 * scale on the author's word, as the source's key is; a float column is still refused.
 */
const db = new PGlite();
const connection = postgresConnection({
	run: async (text, params) =>
		(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
});
beforeAll(async () => {
	await db.exec("CREATE TABLE payment (id text PRIMARY KEY, amount double precision NOT NULL)");
});
afterAll(() => db.close());

const modelOf = (sql: string) => ({
	version: 1 as const,
	sources: {
		paid: {
			in: "main",
			sql,
			key: ["id"],
			measures: {
				total: {
					kind: "sum" as const,
					of: "amount",
					numeric: { scale: 2, stored: "decimal" as const },
					merge: "sum" as const,
				},
			},
			dimensions: {},
		},
	},
});

const lines = () => {
	const all: string[] = [];
	return { all, io: { cwd: "", out: (l: string) => all.push(l), err: (l: string) => all.push(l) } };
};

describe("check and an exact measure over a source's own sql", () => {
	it("takes the scale of a numeric cast on the author's word", async () => {
		const ok = lines();
		const model = modelOf("SELECT id, CAST(amount AS numeric(18, 2)) AS amount FROM payment");
		expect(await run(["check"], ok.io, { connection, model })).toBe(0);
	});

	it("still refuses a float column for an exact measure", async () => {
		const bad = lines();
		const model = modelOf("SELECT id, amount FROM payment");
		expect(await run(["check"], bad.io, { connection, model })).toBe(1);
		expect(bad.all.join("\n")).toContain("COLUMN_TYPE_MISMATCH  sources.paid.measures.total");
	});
});
