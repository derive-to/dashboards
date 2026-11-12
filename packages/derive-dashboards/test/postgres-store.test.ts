import { PGlite } from "@electric-sql/pglite";
import { adapterSuite } from "../src/testing/index";
import { pgliteAdapter } from "./pglite-adapter";

adapterSuite("postgresStore on PGlite", () => {
	const db = new PGlite();
	return Promise.resolve({ adapter: pgliteAdapter(db), close: () => db.close() });
});
