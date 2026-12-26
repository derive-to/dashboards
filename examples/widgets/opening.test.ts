import { PGlite, type Transaction } from "@electric-sql/pglite";
import { createTables } from "derive-dashboards";
import {
	type OpeningHost,
	openingSuite,
	type StatementLog,
	statementLog,
} from "derive-dashboards/testing";
import { billingApp } from "./billing/app.ts";
import { goalApp } from "./goal/app.ts";
import { storeOf } from "./host.ts";
import { newsApp } from "./news/app.ts";
import { wardApp } from "./ward/app.ts";

// Each sample's server, held to the rule every host is: a dashboard of thirty tiles asks what one
// tile asks, and each chart's data is read once.

/** The same database, heard: the library reads charts' rows as arrays, and all else as objects. */
function heard(db: PGlite, log: StatementLog): PGlite {
	const through = (at: Pick<PGlite, "query">): Pick<PGlite, "query"> => ({
		query: (text, params = [], options) => {
			const by = options?.rowMode === "array" ? log.charts : log.asks;
			return by((sql, values) => at.query(sql, [...values], options))(text, params);
		},
	});
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the two methods a sample's host calls
	return {
		...through(db),
		transaction: (run: (tx: Transaction) => Promise<unknown>) =>
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the one method the host calls of it
			db.transaction((tx) => run(through(tx) as Transaction)),
	} as unknown as PGlite;
}

type Query = OpeningHost["queries"][number];

const count = (measure: string, by?: string): Query => ({
	kind: "aggregate",
	source: measure.split(".")[0] ?? "",
	measures: [{ id: "n", measure }],
	...(by === undefined ? {} : { dimensions: [{ id: "by", member: by }] }),
});

const APPS = {
	ward: { app: wardApp, query: count("bed.free", "bed.ward") },
	goal: { app: goalApp, query: count("sale.thisSeason") },
	news: { app: newsApp, query: count("visit.count") },
	billing: { app: billingApp, query: count("invoice.billed", "invoice.plan") },
};

for (const [name, { app, query }] of Object.entries(APPS))
	openingSuite(`the ${name} sample`, async () => {
		const db = new PGlite();
		await createTables(storeOf(db));
		const log = statementLog();
		return {
			url: `http://127.0.0.1:47330/api/${name}`,
			handler: app(heard(db, log)).handler,
			queries: [query],
			log,
			close: () => db.close(),
		};
	});
