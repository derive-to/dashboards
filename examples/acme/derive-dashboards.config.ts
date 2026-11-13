// What `pnpm dd <command>` reads: Acme's database for init and check, its store for create-tables,
// and its model for check.
import { defineConfig } from "@derive-dashboards/cli";
import { acmeSource, acmeStore } from "./src/app.ts";
import { openDatabase } from "./src/db.ts";
import { acmeModel } from "./src/model.ts";

const db = await openDatabase();

export default defineConfig({
	source: acmeSource(db),
	database: acmeStore(db),
	model: acmeModel,
	close: () => db.close(),
});
