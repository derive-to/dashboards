import { PGlite } from "@electric-sql/pglite";
import { adapterSuite } from "derive-dashboards/testing";
import { drizzle } from "drizzle-orm/pglite";
import { drizzleAdapter } from "../src/index";

adapterSuite("Drizzle on Postgres (PGlite)", () => {
	const pg = new PGlite();
	return Promise.resolve({ adapter: drizzleAdapter(drizzle(pg)), close: () => pg.close() });
});
