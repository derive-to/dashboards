import {
	type DashAdapter,
	emptyDoc,
	type Row,
	TABLES,
	type TableName,
} from "@derive-to/dashboards-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTables } from "../store/create-tables";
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

/** The schema: every table made, and making it again changes nothing. */
function schemaCases(get: Get): void {
	it("makes every table, and is safe to run twice at once", async () => {
		await Promise.all([createTables(get()), createTables(get())]);
		// The table names are the keys of TABLES.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		const names = Object.keys(TABLES) as (keyof typeof TABLES)[];
		const counts = await Promise.all(names.map((table) => get().count({ table })));
		expect(counts.every((n) => n === 0)).toBe(true);
	});

	it("reads every column of the dd_ tables from the catalog", async () => {
		const read = await get().schema.columns();
		const want = Object.entries(TABLES).flatMap(([table, def]) =>
			Object.keys(def.fields).map((column) => `${table}.${column}`),
		);
		expect(read.map((c) => `${c.table}.${c.column}`).toSorted()).toEqual(want.toSorted());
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
/** An adapter's createMany, or create row by row where it has none: either writes the same rows. */
const createAll =
	(adapter: DashAdapter) =>
	async (a: { table: TableName; rows: readonly Row[] }): Promise<void> => {
		if (adapter.createMany !== undefined) return adapter.createMany(a);
		// oxlint-disable-next-line no-await-in-loop -- one row at a time, as create writes
		for (const data of a.rows) await adapter.create({ table: a.table, data });
	};

function batchCases(get: Get): void {
	it("writes many rows in one call, when it can, each as create would", async () => {
		const rows = [1, 2, 3].map((n) => ({
			draft_id: "dr",
			command_id: `c${String(n)}`,
			digest: "x",
			body: { type: "meta.set", title: `T${String(n)}` },
			revision: 1,
			seq: n,
			created_at: NOW,
		}));
		const adapter = get();
		await createAll(adapter)({ table: "dd_dashboard_draft_command", rows });
		const read = await adapter.findMany({
			table: "dd_dashboard_draft_command",
			where: [{ field: "draft_id", value: "dr" }],
			orderBy: [{ field: "seq", direction: "asc" }],
		});
		expect(read.map((r) => [r["command_id"], r["body"], r["seq"]])).toEqual(
			rows.map((r) => [r.command_id, r.body, r.seq]),
		);
	});
}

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
		expect(await reader.get({ tenant: ACME, ref: { key: "ops" } })).toMatchObject({
			id: "d1",
			title: "Ops",
			currentVersion: 1,
		});
		expect(await reader.get({ tenant: GLOBEX, ref: { id: "d1" } })).toBeNull();
		expect(await reader.get({ tenant: GLOBEX, ref: { key: "ops" } })).toMatchObject({ id: "g1" });
		const page = await reader.list({ tenant: ACME, limit: 1 });
		expect(page.items.map((d) => d.id)).toEqual(["d1"]);
		expect(page.next).toBe("1");
		expect(await reader.getVersion({ tenant: ACME, id: "d1", version: 1 })).toMatchObject({
			version: 1,
			doc: { meta: { title: "Title d1" } },
		});
		expect(await reader.getVersion({ tenant: GLOBEX, id: "d1", version: 1 })).toBeNull();
	});

	it("keeps every row when the tables are made again", async () => {
		const before = await get().count({ table: "dd_dashboard" });
		await createTables(get());
		expect(await get().count({ table: "dd_dashboard" })).toBe(before);
	});
}

/**
 * The contract every store adapter must meet, run against a real database: the schema made
 * from one definition, typed reads and writes, atomic transactions, error classes, and the dashboard read
 * path with tenant isolation. A new adapter calls this from its own tests.
 */
export function adapterSuite(name: string, open: OpenAdapter): void {
	// DDL on an embedded database is slow on a shared CI runner.
	describe(`store adapter: ${name}`, { timeout: 30_000 }, () => {
		let adapter: DashAdapter;
		let close: () => Promise<void>;
		beforeAll(async () => {
			({ adapter, close } = await open());
		}, 30_000);
		afterAll(() => close());
		const get = () => adapter;
		schemaCases(get);
		rowCases(get);
		batchCases(get);
		transactionCases(get);
		readerCases(get);
	});
}
