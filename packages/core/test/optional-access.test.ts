import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { session } from "../conformance/pglite";
import { memorySource } from "../src/conformance/index";
import { customReader, foldFunctionSql, readQuery, runQuery } from "../src/engine/index";
import { defineModel, ModelError, type Principal, type WireQuery } from "../src/index";
import { type DataRow, evaluate } from "../src/oracle/index";

/**
 * Tenancy and row policy are opt-in: a model of one tenant leaves out `tenant`, a source that
 * shows every row leaves out `policy`, and a viewer of such a model carries no tenant.
 */
const model = defineModel({
	version: 1,
	sources: {
		task: {
			in: "main",
			key: ["id"],
			measures: { count: { kind: "count", merge: "sum" } },
			dimensions: { status: { kind: "string", column: "status", collation: "binary" } },
		},
	},
});

const rows: DataRow[] = [
	{ id: "a", status: "open" },
	{ id: "b", status: "open" },
	{ id: "c", status: "done" },
];

const query: WireQuery = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "m1", measure: "task.count" }],
	dimensions: [{ id: "d1", member: "task.status" }],
	order: [{ by: "d1", dir: "asc" }],
};

const calendar = { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 } as const;
const NOW = new Date("2026-11-13T00:00:00Z");
const viewer: Principal = { channel: "user", viewer: { id: "u1" } };

let db: PGlite;
beforeAll(async () => {
	db = new PGlite();
	await db.exec(foldFunctionSql());
	await db.exec(`CREATE TABLE task (id text PRIMARY KEY, status text);
		INSERT INTO task VALUES ('a', 'open'), ('b', 'open'), ('c', 'done');`);
});
afterAll(() => db.close());

describe("a model with no tenant and no row policy", () => {
	it("answers a viewer with no tenant from every row, in Postgres and a custom source alike", async () => {
		const input = { model, query, principal: viewer, now: NOW, calendar };
		const { columns: _columns, ...expected } = evaluate({ ...input, data: { task: rows } });
		expect(expected.rows).toEqual([
			["done", { t: "int", v: "1" }],
			["open", { t: "int", v: "2" }],
		]);
		expect((await runQuery(input, session(db))).answer).toEqual(expected);
		const context = { signal: new AbortController().signal, deadline: Number.POSITIVE_INFINITY };
		const custom = customReader(memorySource({ task: rows }), context);
		expect((await readQuery(input, custom)).answer).toEqual(expected);
	});

	it('shows a public link nothing, as "all" does: a link is opened by a rule of its own', async () => {
		const principal: Principal = { channel: "public_link", linkId: "l1" };
		const input = { model, query, principal, now: NOW, calendar };
		expect((await runQuery(input, session(db))).answer.rows).toEqual([]);
	});

	it("still needs each source tied to the tenant once the model has tenant keys", () => {
		expect(() => defineModel({ ...model, tenant: { keys: ["org"] } })).toThrow(ModelError);
	});
});
