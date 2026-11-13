import { createTable, type DashAdapter, TABLES } from "@derive-to/dashboards-core";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { createTables, SchemaMismatchError, schemaDiff } from "../src/index";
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

/**
 * An adapter that loses a race: another instance makes every table after this one reads the
 * catalog, then this one's first statement fails the way Postgres fails a CREATE that lost.
 */
function racedBy(adapter: DashAdapter) {
	let raced = false;
	const lost = async () => {
		raced = true;
		await createTables(adapter);
		throw Object.assign(new Error("duplicate key value"), { code: "23505" });
	};
	const racing: DashAdapter = {
		...adapter,
		schema: {
			...adapter.schema,
			execute: (statement) => (raced ? adapter.schema.execute(statement) : lost()),
		},
		transaction: (fn) => fn(racing),
	};
	return { racing, raced: () => raced };
}

describe("making the tables beside other instances", { timeout: 30_000 }, () => {
	it("reads the catalog, so a failed read is that failure and never a missing column", async () => {
		const adapter = pgliteAdapter(new PGlite());
		const denied = new Error("permission denied for schema public");
		const broken = {
			...adapter,
			schema: { ...adapter.schema, columns: () => Promise.reject(denied) },
		};
		await expect(createTables(broken)).rejects.toBe(denied);
	});

	it("reads again when another instance made a table first, and finishes", async () => {
		const adapter = pgliteAdapter(new PGlite());
		const { racing, raced } = racedBy(adapter);
		await createTables(racing);
		expect(raced()).toBe(true);
		const diff = await schemaDiff(adapter);
		expect([...diff.tables, ...diff.columns]).toEqual([]);
	});

	it("throws both failures when the second try fails too", async () => {
		const adapter = pgliteAdapter(new PGlite());
		const denied = new Error("permission denied for schema public");
		const failing: DashAdapter = {
			...adapter,
			schema: { ...adapter.schema, execute: () => Promise.reject(denied) },
			transaction: (fn) => fn(failing),
		};
		const made = createTables(failing);
		await expect(made).rejects.toBeInstanceOf(AggregateError);
		await expect(made).rejects.toMatchObject({ errors: [denied, denied] });
	});

	it("finds tables in a later schema of the search path, and makes no copies", async () => {
		const db = new PGlite();
		const adapter = pgliteAdapter(db);
		await createTables(adapter);
		await db.exec("CREATE SCHEMA app; SET search_path = app, public");
		const diff = await schemaDiff(adapter);
		expect([...diff.tables, ...diff.columns]).toEqual([]);
		await createTables(adapter);
		const copies = await db.query("SELECT 1 FROM pg_tables WHERE schemaname = 'app'");
		expect(copies.rows).toEqual([]);
	});

	it("makes a table a newer release adds in the schema the others are in", async () => {
		const db = new PGlite();
		const adapter = pgliteAdapter(db);
		await createTables(adapter);
		await db.exec("DROP TABLE dd_query_log; CREATE SCHEMA app; SET search_path = app, public");
		const { tables } = await schemaDiff(adapter);
		expect(tables).toEqual([
			expect.stringContaining('CREATE TABLE IF NOT EXISTS "public"."dd_query_log"'),
		]);
		await createTables(adapter);
		const made = await db.query<{ schemaname: string }>(
			"SELECT schemaname FROM pg_tables WHERE tablename LIKE 'dd!_%' ESCAPE '!' GROUP BY schemaname",
		);
		expect(made.rows).toEqual([{ schemaname: "public" }]);
	});

	it("adds a column that another instance already added (IF NOT EXISTS)", async () => {
		const db = new PGlite();
		await olderDashboardTable(db, ["default_of"]);
		const { columns } = await schemaDiff(pgliteAdapter(db));
		expect(columns).toEqual([
			'ALTER TABLE "dd_dashboard" ADD COLUMN IF NOT EXISTS "default_of" text',
		]);
		await db.exec(columns.join(";"));
		await db.exec(columns.join(";"));
	});
});
