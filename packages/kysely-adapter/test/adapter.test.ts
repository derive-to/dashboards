import { PGlite } from "@electric-sql/pglite";
import { adapterSuite } from "derive-dashboards/testing";
import { Kysely } from "kysely";
import { kyselyAdapter } from "../src/index";
import { pgliteDialect } from "./pglite-dialect";

adapterSuite("Kysely on Postgres (PGlite)", () => {
	const pg = new PGlite();
	const db = new Kysely<Record<string, never>>({ dialect: pgliteDialect(pg) });
	return Promise.resolve({
		adapter: kyselyAdapter(db),
		close: async () => {
			await db.destroy();
			await pg.close();
		},
	});
});
