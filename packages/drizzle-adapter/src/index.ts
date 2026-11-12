import type { DashAdapter, Row } from "@derive-dashboards/core";
import { asTemplate, type SqlRunner, sqlAdapter } from "derive-dashboards/adapter";
import { sql } from "drizzle-orm";

/** The key of the one advisory lock migrations hold, so two deploys never migrate at once. */
const MIGRATION_LOCK = 4_206_947_141;

/** What every Drizzle Postgres database has: `execute` and `transaction`. */
export type DrizzlePostgres = {
	execute(query: ReturnType<typeof sql>): Promise<unknown>;
	transaction<T>(fn: (tx: DrizzlePostgres) => Promise<T>): Promise<T>;
};

const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null;

/** Rows and the affected count from any Drizzle Postgres driver's result. */
function resultOf(result: unknown): { rows: Row[]; affected: number } {
	if (Array.isArray(result)) {
		const rows = result.filter((r) => isRow(r));
		const count =
			"count" in result && typeof result.count === "number" ? result.count : rows.length;
		return { rows, affected: count };
	}
	const r = isRow(result) ? result : {};
	const rows = Array.isArray(r["rows"]) ? r["rows"].filter((x) => isRow(x)) : [];
	const affected = [r["rowCount"], r["affectedRows"]].find((n) => typeof n === "number");
	return { rows, affected: typeof affected === "number" ? affected : 0 };
}

function runner(db: DrizzlePostgres): SqlRunner {
	return {
		dialect: "postgres",
		run: async (statement) => resultOf(await db.execute(sql(...asTemplate(statement)))),
		transaction: (fn) => db.transaction((tx) => fn(runner(tx))),
		async execute(ddl) {
			await db.execute(sql.raw(ddl));
		},
		/**
		 * Held for the whole run: a transaction-level advisory lock. The migrations run inside that
		 * transaction, each unit in a savepoint of its own.
		 */
		lock: (fn) =>
			db.transaction(async (tx) => {
				await tx.execute(sql`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK})`);
				return fn(runner(tx));
			}),
	};
}

/**
 * Stores dashboards through the host's Drizzle database, on Postgres (node-postgres,
 * postgres.js, PGlite or Neon). No schema file is needed: the library's tables are created by
 * `migrate`, and `generate` writes Drizzle definitions only for typing.
 *
 *     deriveDashboards({ database: drizzleAdapter(db), ... })
 */
export function drizzleAdapter(db: DrizzlePostgres): DashAdapter {
	return sqlAdapter("drizzle", runner(db));
}
