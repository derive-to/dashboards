import { PGlite } from "@electric-sql/pglite";
import { postgresConnection } from "derive-dashboards";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { proposeModel, run } from "../src/index";

/** Without --tenant, init proposes an app of one tenant: no tenant or policy anywhere. */
const db = new PGlite();
const source = postgresConnection({
	run: async (text, params) =>
		(await db.query<unknown[]>(text, [...params], { rowMode: "array" })).rows,
});

beforeAll(async () => {
	await db.exec(`CREATE TABLE task (id text PRIMARY KEY, status text);
		CREATE TABLE note (body text);`);
});
afterAll(() => db.close());

describe("init without --tenant", () => {
	it("proposes every keyed table with no tenant or policy, and the model checks", async () => {
		const { model, notes } = proposeModel(await source.introspect(), {});
		expect(model.tenant).toBeUndefined();
		expect(Object.keys(model.sources)).toEqual(["task"]);
		expect(model.sources["task"]?.tenant).toBeUndefined();
		expect(model.sources["task"]?.policy).toBeUndefined();
		expect(notes).toEqual([
			"note has no unique key, so it is left out. Add a primary key to read it.",
		]);
		const err: string[] = [];
		const io = { cwd: "", out: () => {}, err: (line: string) => err.push(line) };
		expect(await run(["check"], io, { connection: source, model })).toBe(0);
		expect(err).toEqual([]);
	});
});
