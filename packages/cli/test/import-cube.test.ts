import { existsSync } from "node:fs";
import { cp, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Model } from "@derive-to/dashboards-core";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildModel, catalogOf, readImport } from "../src/import/index";
import { run } from "../src/index";
import { fixture, output, shop } from "./fixtures/shop";

let db: PGlite;
let connection: Awaited<ReturnType<typeof shop>>["connection"];
/** The fixture's model folder, copied with a JavaScript model beside the YAML. */
let folder: string;
beforeAll(async () => {
	({ db, connection } = await shop());
	folder = await mkdtemp(join(tmpdir(), "dd-cube-model-"));
	await cp(fixture("cube/model"), folder, { recursive: true });
	await writeFile(
		join(folder, "cubes", "legacy.js"),
		'cube("refunds", { sql_table: "analytics.refunds" });\n',
	);
});
afterAll(() => db.close());

const money = { scale: 2, stored: "decimal" } as const;

/** The fixture's two cubes as a model: one reads a table, the other its own sql. */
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
				customers: {
					to: "customers",
					on: [["customer_id", "customer_id"]],
					relationship: "many_to_one",
				},
			},
			measures: {
				count: { kind: "count", merge: "sum" },
				total_amount: { kind: "sum", of: "amount", numeric: money, merge: "sum", label: "Revenue" },
				average_amount: { kind: "avg", of: "amount", numeric: money, merge: "none" },
				buyers: { kind: "count", distinct: "customer_id", merge: "none" },
			},
			dimensions: {
				id: { kind: "string", column: "order_id", collation: "binary" },
				status: { kind: "string", column: "status", collation: "binary" },
				ordered_at: { kind: "time", column: "ordered_at", storage: "date" },
				is_first_order: { kind: "boolean", column: "is_first_order" },
			},
			tenant: { columns: { org: "org_id" } },
			policy: "all",
		},
		customers: {
			sql: "SELECT customer_id, org_id, region, signed_up_at, lifetime_value FROM analytics.customers WHERE deleted_at IS NULL",
			in: "main",
			key: ["customer_id"],
			time: "signed_up_at",
			measures: {
				count: { kind: "count", merge: "sum" },
				// A query's result carries no numeric precision, so the import cannot call it exact.
				lifetime_value: { kind: "sum", of: "lifetime_value", numeric: "float", merge: "sum" },
			},
			dimensions: {
				id: { kind: "string", column: "customer_id", collation: "binary" },
				region: { kind: "string", column: "region", collation: "binary" },
				signed_up_at: { kind: "time", column: "signed_up_at", storage: "timestamptz" },
			},
			tenant: { columns: { org: "org_id" } },
			policy: "all",
		},
	},
};

const NOT_IMPORTED = [
	"Not imported: cubes/legacy.js, a JavaScript model; convert it to YAML, or add its cubes by hand.",
	"Not imported: the view revenue_overview; a dashboard reads sources and their joins directly.",
	"Not imported: orders.size, a case dimension; add it as an expression.",
	"Not imported: the measure orders.completed_count, a measure with filters; add it with a where filter.",
	"Not imported: the measure orders.amount_per_buyer, a calculated measure (type number); add it as a formula on a tile.",
	"Not imported: the segment orders.completed; add it under segments as a filter.",
	"Not imported: the pre-aggregation orders.daily_revenue; the result cache and your indexes serve its reads.",
	"Not imported: customers.location, a geo dimension, which the model does not have.",
];

describe("init --from cube", () => {
	it("imports both cubes and their join with exact storage, names what it left out, and the model checks", async () => {
		const imported = await readImport("cube", folder, "");
		const schema = await catalogOf(connection, imported, ["org_id"]);
		const { model, notes } = buildModel(imported, schema, { org: "org_id" });
		expect(model).toEqual(EXPECTED);
		expect(notes).toEqual([
			...NOT_IMPORTED,
			'customers.lifetime_value is numeric with no declared precision, so it is read as a float. Confirm, or cast it in the source\'s sql (::numeric(p, s)) and set numeric: { scale, stored: "decimal" } for exact sums.',
			"orders: every viewer in the tenant reads every row. Confirm, or give it a policy.",
			"customers: every viewer in the tenant reads every row. Confirm, or give it a policy.",
		]);

		const cwd = await mkdtemp(join(tmpdir(), "dd-cube-"));
		const { io, out, err } = output();
		const argv = ["init", "--from", "cube", folder, "--tenant", "org=org_id"];
		expect(await run(argv, { ...io, cwd }, { connection })).toBe(0);
		expect(err).toEqual([]);
		expect(out).toContain("Imported 2 sources: orders, customers.");
		expect(out.at(-1)).toBe("The model matches the database.");
	});

	it("reads one file without a connection, and asks to confirm the storage it could not see", async () => {
		const imported = await readImport("cube", fixture("cube/model/cubes/shop.yml"), "");
		const { model, notes } = buildModel(imported, undefined, {});
		expect(model.sources["orders"]?.measures["total_amount"]).toMatchObject({ numeric: "float" });
		expect(notes).not.toContain(NOT_IMPORTED[0]);
		expect(notes).toContain(
			"customers: with no connection in the config the import cannot see how its columns are stored, so lifetime_value is read as a float, signed_up_at is read as timestamptz. Confirm, or run init with a connection for exact storage.",
		);
	});

	it("names a join it cannot express and refuses to write a model that is not valid", async () => {
		const cwd = await mkdtemp(join(tmpdir(), "dd-cube-"));
		await writeFile(
			join(cwd, "bad.yml"),
			`cubes:
  - name: line-items
    sql_table: line_items
    joins:
      - name: orders
        sql: "{CUBE}.order_id = {orders}.id"
        relationship: one_to_many
    dimensions:
      - name: id
        sql: id
        type: number
        primary_key: true
`,
		);
		const { io, out, err } = output();
		expect(await run(["init", "--from", "cube", "bad.yml"], { ...io, cwd }, {})).toBe(1);
		expect(out).toContain(
			"  confirm: Not imported: the join line-items.orders, a one_to_many join (the model joins to one row).",
		);
		expect(err).toEqual([
			'  NAME_INVALID  sources.line-items: "line-items" is not a valid name.',
			"The imported model is not valid, so nothing is written.",
		]);
		expect(existsSync(join(cwd, "dashboards.model.ts"))).toBe(false);
	});
});
