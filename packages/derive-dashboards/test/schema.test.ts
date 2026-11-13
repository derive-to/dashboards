import { createTable, TABLES } from "@derive-dashboards/core";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { createTables, SchemaMismatchError } from "../src/index";
import { pgliteAdapter } from "./pglite-adapter";

/** A dd_dashboard made by an older release: everything but the given nullable columns. */
async function olderDashboardTable(db: PGlite, without: readonly string[]) {
	const fields = Object.fromEntries(
		Object.entries(TABLES.dd_dashboard.fields).filter(([name]) => !without.includes(name)),
	);
	const [table] = createTable("postgres", "dd_dashboard", {
		...TABLES.dd_dashboard,
		fields,
		unique: [],
		indexes: [],
	});
	await db.exec(table ?? "");
	await db.exec(`INSERT INTO dd_dashboard (id, tenant, tenant_hash, title, owner_id, owner_kind, created_at, updated_at)
		VALUES ('d1', '{"org":"a"}', 'h', 'Kept', 'u1', 'user', now(), now())`);
}

// Each case starts its own embedded database, slow on a busy machine.
describe("making the tables", { timeout: 30_000 }, () => {
	it("brings a table an older release made up to this schema, keeping its rows", async () => {
		const db = new PGlite();
		await olderDashboardTable(db, ["request_id", "default_of"]);
		await createTables(pgliteAdapter(db));
		const rows = await db.query<{ title: string; request_id: string | null }>(
			"SELECT title, request_id FROM dd_dashboard",
		);
		expect(rows.rows).toEqual([{ title: "Kept", request_id: null }]);
		const index = await db.query(
			"SELECT 1 FROM pg_indexes WHERE indexname = 'dd_dashboard_request'",
		);
		expect(index.rows).toHaveLength(1);
	});

	it("refuses, by table and column, a required column an older table lacks", async () => {
		const db = new PGlite();
		await db.exec('CREATE TABLE "dd_dashboard" ("id" text PRIMARY KEY, "tenant_hash" text)');
		const made = createTables(pgliteAdapter(db));
		await expect(made).rejects.toBeInstanceOf(SchemaMismatchError);
		await expect(made).rejects.toThrow(/dd_dashboard lacks the required column tenant,/u);
	});

	it("makes them on an empty database, and again changes nothing", async () => {
		const adapter = pgliteAdapter(new PGlite());
		await createTables(adapter);
		await expect(createTables(adapter)).resolves.toBeUndefined();
	});
});

describe("a column with a default", () => {
	const def = {
		fields: {
			id: { type: "string" },
			kind: { type: "string", default: "user" },
			on: { type: "boolean", default: false },
		},
		primaryKey: ["id"],
	} as const;

	it("is written NOT NULL DEFAULT, in each dialect's literals", () => {
		const [pg] = createTable("postgres", "t", def);
		const [lite] = createTable("sqlite", "t", def);
		expect(pg).toContain(`"kind" text NOT NULL DEFAULT 'user'`);
		expect(pg).toMatch(/"on" boolean NOT NULL DEFAULT false/u);
		expect(lite).toMatch(/"on" integer NOT NULL DEFAULT 0/u);
	});

	it("gives rows already there its value", { timeout: 30_000 }, async () => {
		const db = new PGlite();
		await db.exec('CREATE TABLE "t" ("id" text PRIMARY KEY); INSERT INTO "t" VALUES (\'a\')');
		const kind = /"kind"[^,)]*/u.exec(String(createTable("postgres", "t", def)[0]));
		await db.exec(`ALTER TABLE "t" ADD COLUMN ${String(kind)}`);
		expect((await db.query("SELECT kind FROM t")).rows).toEqual([{ kind: "user" }]);
		await db.close();
	});
});
