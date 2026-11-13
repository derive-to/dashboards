import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { createTables, SchemaMismatchError } from "../src/index";
import { pgliteAdapter } from "./pglite-adapter";

describe("making the tables", () => {
	it("refuses, by table, tables an older version made, rather than failing on a write", async () => {
		const db = new PGlite();
		await db.exec('CREATE TABLE "dd_dashboard" ("id" text PRIMARY KEY, "tenant_hash" text)');
		const made = createTables(pgliteAdapter(db));
		await expect(made).rejects.toBeInstanceOf(SchemaMismatchError);
		await expect(made).rejects.toThrow(/dd_dashboard .*drop the dd_ tables/u);
	});

	it("makes them on an empty database, and again changes nothing", async () => {
		const adapter = pgliteAdapter(new PGlite());
		await createTables(adapter);
		await expect(createTables(adapter)).resolves.toBeUndefined();
	});
});
