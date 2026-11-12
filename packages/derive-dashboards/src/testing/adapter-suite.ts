import {
	type DashAdapter,
	emptyDoc,
	MIGRATIONS,
	type MigrationUnit,
} from "@derive-dashboards/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../store/migrate";
import { createReader } from "../store/reader";
import { tenantHash } from "../store/tenant";

/** A fresh, empty database behind the adapter under test. */
export type OpenAdapter = () => Promise<{ adapter: DashAdapter; close: () => Promise<void> }>;

const ACME = { org: "acme" };
const GLOBEX = { org: "globex" };
const NOW = "2026-11-12T10:00:00.000Z";

async function seedDashboard(
	adapter: DashAdapter,
	id: string,
	tenant: Record<string, string>,
	extra: Record<string, unknown> = {},
) {
	const hash = await tenantHash(tenant);
	await adapter.create({
		table: "dd_dashboard",
		data: {
			id,
			tenant,
			tenant_hash: hash,
			key: null,
			title: `Title ${id}`,
			description: null,
			owner_id: "u1",
			owner_kind: "user",
			current_version: 1,
			default_of: null,
			archived_at: null,
			created_at: NOW,
			updated_at: NOW,
			...extra,
		},
	});
	await adapter.create({
		table: "dd_dashboard_version",
		data: {
			id: `${id}-v1`,
			dashboard_id: id,
			tenant_hash: hash,
			n: 1,
			spec: emptyDoc(`Title ${id}`),
			spec_version: 1,
			author_id: "u1",
			author_kind: "user",
			request_id: `${id}-r1`,
			message: null,
			created_at: NOW,
		},
	});
}

type Get = () => DashAdapter;

/** Migrations: applied once, recorded, refused when edited, serialized under the lock. */
function migrationCases(get: Get): void {
	it("migrates once, records each unit, and refuses an applied unit that changed", async () => {
		const first = await migrate(get());
		expect(first.applied).toEqual(MIGRATIONS.map((u) => u.unit));
		expect((await migrate(get())).applied).toEqual([]);
		const edited: MigrationUnit[] = [{ unit: "core/0001-tables", statements: () => ["SELECT 1"] }];
		await expect(migrate(get(), { units: edited })).rejects.toThrow(
			/changed after it was applied/u,
		);
		expect(await get().count({ table: "dd_migration" })).toBe(MIGRATIONS.length);
	});

	it("leaves nothing of a unit that fails part way, so the next run applies it whole", async () => {
		const create = 'CREATE TABLE "dd_suite_partial" ("id" text PRIMARY KEY)';
		const broken: MigrationUnit = {
			unit: "test/0004-partial",
			statements: () => [create, "SELECT * FROM dd_no_such_table"],
		};
		await expect(migrate(get(), { units: [broken] })).rejects.toThrow(/dd_no_such_table/u);
		expect(
			await get().count({
				table: "dd_migration",
				where: [{ field: "unit", value: "test/0004-partial" }],
			}),
		).toBe(0);
		const fixed: MigrationUnit = { unit: "test/0004-partial", statements: () => [create] };
		expect((await migrate(get(), { units: [fixed] })).applied).toEqual(["test/0004-partial"]);
	});

	it("serializes concurrent migrations under one lock", async () => {
		const unit: MigrationUnit = {
			unit: "test/0002-extra",
			statements: () => ['CREATE TABLE "dd_suite_extra" ("id" text PRIMARY KEY)'],
		};
		const runs = await Promise.all([
			migrate(get(), { units: [unit] }),
			migrate(get(), { units: [unit] }),
		]);
		expect(runs.map((r) => r.applied.length).toSorted((a, b) => a - b)).toEqual([0, 1]);
	});
}

/** Rows: typed reads and writes, and every operator. */
function rowCases(get: Get): void {
	it("writes and reads rows with their types: integers, JSON, timestamps and nulls", async () => {
		await seedDashboard(get(), "d1", ACME, { key: "ops" });
		const row = await get().findOne({
			table: "dd_dashboard",
			where: [{ field: "id", value: "d1" }],
		});
		expect(row).toMatchObject({
			id: "d1",
			tenant: ACME,
			current_version: 1,
			created_at: NOW,
			archived_at: null,
			key: "ops",
		});
		const changed = await get().updateMany({
			table: "dd_dashboard",
			where: [{ field: "id", value: "d1" }],
			set: { title: "Ops" },
		});
		expect(changed).toBe(1);
		expect(
			await get().count({ table: "dd_dashboard", where: [{ field: "title", value: "Ops" }] }),
		).toBe(1);
	});

	it("orders, limits and filters with every operator", async () => {
		await seedDashboard(get(), "d2", ACME);
		await seedDashboard(get(), "d3", ACME, { archived_at: NOW });
		const ids = await get().findMany({
			table: "dd_dashboard",
			where: [
				{ field: "id", op: "in", value: ["d1", "d2", "d3"] },
				{ field: "archived_at", op: "isNull" },
			],
			orderBy: [{ field: "id", direction: "desc" }],
			limit: 1,
			offset: 1,
		});
		expect(ids.map((r) => r["id"])).toEqual(["d1"]);
		expect(
			await get().count({
				table: "dd_dashboard",
				where: [{ field: "id", op: "in", value: [] }],
			}),
		).toBe(0);
		expect(
			await get().deleteMany({ table: "dd_dashboard", where: [{ field: "id", value: "d3" }] }),
		).toBe(1);
	});
}

/** Transactions roll back whole, and a unique violation is told apart from anything else. */
function transactionCases(get: Get): void {
	it("rolls a transaction back whole and tells a unique violation apart", async () => {
		const failing = get().transaction(async (tx) => {
			await seedDashboard(tx, "d9", ACME);
			throw new Error("stop");
		});
		await expect(failing).rejects.toThrow("stop");
		expect(
			await get().findOne({ table: "dd_dashboard", where: [{ field: "id", value: "d9" }] }),
		).toBeNull();
		const duplicate = await seedDashboard(get(), "d1", ACME).catch((error: unknown) => error);
		expect(get().classifyError(duplicate)).toBe("unique");
		expect(get().classifyError(new Error("other"))).toBe("other");
	});
}

/** The read path: a tenant's dashboards and versions, never another tenant's; then an upgrade of the populated database. */
function readerCases(get: Get): void {
	it("reads a tenant's dashboards and versions, and never another tenant's", async () => {
		await seedDashboard(get(), "g1", GLOBEX, { key: "ops" });
		const reader = createReader(get());
		expect(await reader.get({ tenant: ACME, idOrKey: "ops" })).toMatchObject({
			id: "d1",
			title: "Ops",
			currentVersion: 1,
		});
		expect(await reader.get({ tenant: GLOBEX, idOrKey: "d1" })).toBeNull();
		expect(await reader.get({ tenant: GLOBEX, idOrKey: "ops" })).toMatchObject({ id: "g1" });
		const page = await reader.list({ tenant: ACME, limit: 1 });
		expect(page.items.map((d) => d.id)).toEqual(["d1"]);
		expect(page.next).toBe("1");
		expect(await reader.getVersion({ tenant: ACME, id: "d1", version: 1 })).toMatchObject({
			version: 1,
			doc: { meta: { title: "Title d1" } },
		});
		expect(await reader.getVersion({ tenant: GLOBEX, id: "d1", version: 1 })).toBeNull();
	});

	it("upgrades a populated database with a later unit, keeping every row", async () => {
		const before = await get().count({ table: "dd_dashboard" });
		const later: MigrationUnit = {
			unit: "test/0003-column",
			statements: () => ['ALTER TABLE "dd_dashboard" ADD COLUMN "suite_note" text'],
		};
		const run = await migrate(get(), { units: [...MIGRATIONS, later] });
		expect(run).toEqual({
			applied: ["test/0003-column"],
			current: MIGRATIONS.map((u) => u.unit),
		});
		expect(await get().count({ table: "dd_dashboard" })).toBe(before);
		expect(await createReader(get()).get({ tenant: ACME, idOrKey: "d1" })).toMatchObject({
			title: "Ops",
		});
	});
}

/**
 * The contract every store adapter must meet, run against a real database: migrations with a
 * ledger, typed reads and writes, atomic transactions, error classes, and the dashboard read
 * path with tenant isolation. A new adapter calls this from its own tests.
 */
export function adapterSuite(name: string, open: OpenAdapter): void {
	// Migrations on an embedded database are slow on a shared CI runner.
	describe(`store adapter: ${name}`, { timeout: 30_000 }, () => {
		let adapter: DashAdapter;
		let close: () => Promise<void>;
		beforeAll(async () => {
			({ adapter, close } = await open());
		}, 30_000);
		afterAll(() => close());
		const get = () => adapter;
		migrationCases(get);
		rowCases(get);
		transactionCases(get);
		readerCases(get);
	});
}
