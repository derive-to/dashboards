import { proposeModel } from "@derive-to/dashboards-cli";
import { checkCatalog, validateModel } from "@derive-to/dashboards-core";
import { foldFunctionSql } from "@derive-to/dashboards-core/engine";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { acmeConnection } from "../src/app.ts";
import { acmeModel } from "../src/model.ts";
import { seed } from "../src/seed.ts";

/**
 * The M1 exit check for the CLI: `init --tenant org=org_id` on Acme's own schema proposes a
 * model that ties every table to its workspace as Acme's hand-written model does, and both pass
 * `check` against the database.
 */
const db = new PGlite();
const source = acmeConnection(db);

beforeAll(async () => {
	await db.exec(foldFunctionSql());
	await seed(db, Date.UTC(2026, 10, 11, 12));
});
afterAll(() => db.close());

describe("init and check on Acme's schema", () => {
	it("proposes each table tied to its workspace, by column or through its project", async () => {
		const { model } = proposeModel(await source.introspect(), { org: "org_id" });
		const tenancy = Object.fromEntries(
			Object.entries(model.sources).map(([name, s]) => [name, s.tenant]),
		);
		expect(tenancy).toEqual({
			person: { columns: { org: "org_id" } },
			project: { columns: { org: "org_id" } },
			task: { via: "project" },
			invoice: { columns: { org: "org_id" } },
		});
		expect(model.sources["task"]?.joins).toEqual(acmeModel.sources.task.joins);
		expect(model.sources["invoice"]?.measures["amount"]).toMatchObject({
			of: "amount_cents",
			numeric: { scale: 2, stored: "minor_units" },
		});
		expect(model.sources["task"]?.measures["hours"]).toMatchObject({
			numeric: { scale: 2, stored: "decimal" },
		});
	});

	it("passes check: the proposal and the hand-written model both match the database", async () => {
		const schema = await source.introspect();
		const { model } = proposeModel(schema, { org: "org_id" });
		expect([...validateModel(model), ...checkCatalog(model, schema)]).toEqual([]);
		expect(checkCatalog(acmeModel, schema)).toEqual([]);
	});
});
