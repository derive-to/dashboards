import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Model } from "@derive-to/dashboards-core";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildModel, readImport } from "../src/import/index";
import { renderModel, run } from "../src/index";
import { fixture, output, shop } from "./fixtures/shop";

let db: PGlite;
let connection: Awaited<ReturnType<typeof shop>>["connection"];
beforeAll(async () => {
	({ db, connection } = await shop());
});
afterAll(() => db.close());

const money = { scale: 2, stored: "decimal" } as const;

/** The fixture's semantic layer as a model, with exact storage read from the database. */
const EXPECTED: Model = {
	version: 1,
	tenant: { keys: ["org"] },
	sources: {
		orders: {
			table: "orders",
			schema: "analytics",
			in: "main",
			key: ["order_id"],
			time: "ordered_at",
			joins: {
				customer: {
					to: "customers",
					on: [["customer_id", "customer_id"]],
					relationship: "many_to_one",
				},
			},
			measures: {
				revenue: {
					kind: "sum",
					of: "amount",
					numeric: money,
					merge: "sum",
					label: "Revenue",
					description: "Revenue from every order.",
				},
				orders: { kind: "count", merge: "sum", label: "Orders" },
				ordering_customers: {
					kind: "count",
					distinct: "customer_id",
					merge: "none",
					label: "Ordering customers",
				},
				median_order: { kind: "percentile", of: "amount", p: 50, merge: "none" },
				largest_order: { kind: "max", of: "amount", numeric: money, merge: "max" },
				average_order_value: {
					kind: "ratio",
					numerator: "revenue",
					denominator: "orders",
					merge: "none",
					label: "Average order value",
					description: "Revenue per order.",
				},
			},
			dimensions: {
				ordered_at: { kind: "time", column: "ordered_at", storage: "date", label: "Ordered at" },
				status: {
					kind: "string",
					column: "status",
					collation: "binary",
					description: "placed, shipped, completed or returned",
				},
				is_first_order: { kind: "boolean", column: "is_first_order" },
			},
			tenant: { columns: { org: "org_id" } },
			policy: "all",
		},
		customers: {
			table: "customers",
			schema: "analytics",
			in: "main",
			key: ["customer_id"],
			time: "signed_up_at",
			measures: {
				customers: { kind: "count", merge: "sum", label: "Customers" },
				lifetime_value: { kind: "sum", of: "lifetime_value", numeric: money, merge: "sum" },
			},
			dimensions: {
				region: { kind: "string", column: "region", collation: "binary" },
				signed_up_at: { kind: "time", column: "signed_up_at", storage: "timestamptz" },
			},
			tenant: { columns: { org: "org_id" } },
			policy: "all",
		},
		order_items: {
			table: "order_items",
			schema: "analytics",
			in: "main",
			key: ["item_id"],
			joins: {
				order: { to: "orders", on: [["order_id", "order_id"]], relationship: "many_to_one" },
			},
			measures: {
				units: {
					kind: "sum",
					of: "quantity",
					numeric: { scale: 0, stored: "minor_units" },
					merge: "sum",
				},
				p90_unit_price: { kind: "percentile", of: "unit_price", p: 90, merge: "none" },
			},
			dimensions: { product: { kind: "string", column: "product", collation: "binary" } },
			tenant: { via: "order" },
			policy: { via: "order" },
		},
	},
};

/** Everything the import could not express, each named. */
const NOT_IMPORTED = [
	"Not imported: the measure orders.open_balance, a semi-additive measure (non_additive_dimension), which the model cannot express.",
	"Not imported: the measure order_items.item_revenue, a SQL expression (quantity * unit_price); add it as a column of the source's sql.",
	"Not imported: the metric completed_revenue, a metric with a filter; add it as a measure with a where filter.",
	"Not imported: the metric orders_per_customer, a ratio across semantic models (orders, customers); add it as a formula on a tile.",
	"Not imported: the metric revenue_growth, a derived metric; add it as a formula on a tile.",
	"Not imported: the metric cumulative_revenue, a cumulative metric; add it as a running total on a tile.",
	"Not imported: orders.order_size, a SQL expression (case when amount > 100 then 'large' else 'small' end); add it by hand.",
	"Not imported: the saved query weekly_revenue; build it as a dashboard tile.",
];

describe("init --from dbt", () => {
	it("imports the semantic manifest with exact storage, names what it left out, and the model checks", async () => {
		const imported = await readImport("dbt", fixture("dbt"), "");
		const { model, notes } = buildModel(imported, await connection.introspect(), { org: "org_id" });
		expect(model).toEqual(EXPECTED);
		expect(notes).toEqual([
			...NOT_IMPORTED,
			"orders: every viewer in the tenant reads every row. Confirm, or give it a policy.",
			"customers: every viewer in the tenant reads every row. Confirm, or give it a policy.",
		]);

		const cwd = await mkdtemp(join(tmpdir(), "dd-dbt-"));
		const run1 = output();
		const argv = ["init", "--from", "dbt", fixture("dbt"), "--tenant", "org=org_id"];
		expect(await run(argv, { ...run1.io, cwd }, { connection })).toBe(0);
		expect(run1.err).toEqual([]);
		expect(run1.out.at(-1)).toBe("The model matches the database.");
		expect(run1.out).toContain("Imported 3 sources: orders, customers, order_items.");
		const written = await readFile(join(cwd, "dashboards.model.ts"), "utf8");
		expect(written).toBe(
			renderModel(
				model,
				notes,
				`Imported by \`derive-dashboards init --from dbt\` from ${fixture("dbt")}.`,
			),
		);
	});

	it("without a connection, reads numbers as float and times as timestamptz, and asks to confirm", async () => {
		const cwd = await mkdtemp(join(tmpdir(), "dd-dbt-"));
		const { io, out } = output();
		const path = fixture("dbt/target/semantic_manifest.json");
		expect(await run(["init", "--from", "dbt", path], { ...io, cwd }, {})).toBe(0);
		const { model, notes } = buildModel(await readImport("dbt", path, ""), undefined, {});
		expect(model.tenant).toBeUndefined();
		expect(model.sources["orders"]?.measures["revenue"]).toMatchObject({ numeric: "float" });
		expect(model.sources["orders"]?.dimensions["is_first_order"]).toMatchObject({ kind: "string" });
		expect(notes).toContain(
			"orders: with no connection in the config the import cannot see how its columns are stored, so amount is read as a float, ordered_at is read as timestamptz. Confirm, or run init with a connection for exact storage.",
		);
		expect(out).toContain(
			"  confirm: No --tenant given: an app of one tenant, where every viewer reads every row of every table. For many tenants, pass --tenant key=column (for example --tenant org=org_id).",
		);
	});

	it("refuses dbt YAML and a folder with no manifest, naming the file to pass", async () => {
		const yaml = output();
		expect(
			await run(["init", "--from", "dbt", fixture("cube/model/cubes/shop.yml")], yaml.io, {}),
		).toBe(2);
		expect(yaml.err[0]).toMatch(
			/is dbt YAML\. Run `dbt parse` and pass target\/semantic_manifest\.json/u,
		);
		const none = output();
		expect(await run(["init", "--from", "dbt", fixture("cube")], none.io, {})).toBe(2);
		expect(none.err[0]).toMatch(/has no target\/semantic_manifest\.json/u);
		const other = output();
		expect(await run(["init", "--from", "looker", fixture("dbt")], other.io, {})).toBe(2);
		expect(other.err).toEqual(['--from is dbt or cube, not "looker".']);
	});

	it("reads a manifest that leaves out every filter, and names the path of what it cannot read", async () => {
		const dir = await mkdtemp(join(tmpdir(), "dd-dbt-nofilter-"));
		const full = JSON.parse(
			await readFile(fixture("dbt/target/semantic_manifest.json"), "utf8"),
		) as { metrics: Record<string, unknown>[] };
		const bare = { ...full, metrics: full.metrics.map(({ filter: _f, ...m }) => m) };
		const path = join(dir, "semantic_manifest.json");
		await writeFile(path, JSON.stringify(bare));
		expect((await readImport("dbt", path, "")).sources.length).toBeGreaterThan(0);
		const broken = join(dir, "broken.json");
		await writeFile(broken, JSON.stringify({ ...full, metrics: [{ name: 1 }] }));
		await expect(readImport("dbt", broken, "")).rejects.toThrow(/metrics\.0\.name/u);
	});
});
