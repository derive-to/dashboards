import { PGlite, type QueryOptions, type Transaction } from "@electric-sql/pglite";
import { createTables } from "derive-dashboards";
import { foldFunctionSql } from "derive-dashboards/core/engine";
import {
	type OpeningHost,
	openingSuite,
	type StatementLog,
	statementLog,
} from "derive-dashboards/testing";
import { acmeDashboards, acmeStore } from "../src/app.ts";
import { seed } from "../src/seed.ts";

// Acme's own server, held to the rule every host is: a dashboard of thirty tiles asks what one
// tile asks, and each chart's data is read once. Grace may read only her team's projects.

/** The same database, heard: the library reads charts' rows as arrays, and all else as objects. */
function heard(db: PGlite, log: StatementLog): PGlite {
	const through = (at: Pick<PGlite, "query">): Pick<PGlite, "query"> => ({
		query: <T>(text: string, params: unknown[] = [], options?: QueryOptions) => {
			const by = options?.rowMode === "array" ? log.charts : log.asks;
			return by((sql, values) => at.query<T>(sql, [...values], options))(text, params);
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

const by = (measure: string, member: string): Query => ({
	kind: "aggregate",
	source: measure.split(".")[0] ?? "",
	measures: [{ id: "n", measure }],
	dimensions: [{ id: "by", member }],
});

openingSuite("Acme", async () => {
	const db = new PGlite();
	await db.exec(foldFunctionSql());
	await seed(db, Date.UTC(2026, 10, 11, 12));
	await createTables(acmeStore(db));
	const log = statementLog();
	return {
		url: "https://acme.test/api/dashboards",
		handler: acmeDashboards(heard(db, log), () => new Date(Date.UTC(2026, 10, 11, 12))).handler,
		headers: { cookie: "acme_person=ada" },
		queries: [by("task.open", "task.status"), by("invoice.revenue", "invoice.plan")],
		log,
		close: () => db.close(),
	};
});
