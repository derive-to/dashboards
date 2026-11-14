import { PGlite } from "@electric-sql/pglite";
import { postgresConnection } from "derive-dashboards";
import { afterAll, describe, expect, it } from "vitest";
import { proposeModel, run } from "../src/index";

const db = new PGlite();
const source = postgresConnection({
	run: async (text, params) =>
		(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
});
afterAll(() => db.close());

/** A value the test expects to be there. */
function must<T>(value: T | undefined): T {
	if (value === undefined) throw new Error("Expected a value.");
	return value;
}

describe("check", () => {
	it("prints each source's Items columns, and whether the model or the default chose them", async () => {
		await db.exec(
			"CREATE TABLE ticket (id text PRIMARY KEY, title text NOT NULL, status text, opened_at timestamptz NOT NULL, secret text);",
		);
		const { model } = proposeModel(await source.introspect(), {});
		const ticket = must(model.sources["ticket"]);
		const out: string[] = [];
		const io = { cwd: "", out: (l: string) => out.push(l), err: (l: string) => out.push(l) };
		expect(await run(["check"], io, { connection: source, model })).toBe(0);
		expect(out).toContain("Items columns:");
		expect(out.find((l) => l.startsWith("  ticket: "))).toMatch(/\(default\)$/u);
		const records = { columns: ["title"], order: [["openedAt", "desc"] as const] };
		const listed = { ...model, sources: { ticket: { ...ticket, records } } };
		out.length = 0;
		expect(await run(["check"], io, { connection: source, model: listed })).toBe(0);
		expect(out).toContain("  ticket: title (records.columns)");
	});
});
