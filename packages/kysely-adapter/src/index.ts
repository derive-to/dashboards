import type { DashAdapter, Row } from "@derive-dashboards/core";
import { asTemplate, type SqlRunner, sqlAdapter } from "derive-dashboards/adapter";
import { type Kysely, sql } from "kysely";

/** The key of the one advisory lock migrations hold, so two deploys never migrate at once. */
const MIGRATION_LOCK = 4_206_947_141;

function runner<DB>(db: Kysely<DB>): SqlRunner {
	return {
		dialect: "postgres",
		async run(statement) {
			const result = await sql<Row>(...asTemplate(statement)).execute(db);
			return { rows: [...result.rows], affected: Number(result.numAffectedRows ?? 0n) };
		},
		transaction: (fn) => db.transaction().execute((trx) => fn(runner(trx))),
		async execute(ddl) {
			await sql.raw(ddl).execute(db);
		},
		lock: (fn) =>
			db.connection().execute(async (connection) => {
				await sql`SELECT pg_advisory_lock(${MIGRATION_LOCK})`.execute(connection);
				try {
					return await fn(runner(connection));
				} finally {
					await sql`SELECT pg_advisory_unlock(${MIGRATION_LOCK})`.execute(connection);
				}
			}),
	};
}

/**
 * Stores dashboards through the host's Kysely instance, on Postgres. Give it a pool, not a
 * single connection: each transaction takes its own connection, and the migration lock holds
 * one while migrations run on another.
 *
 *     deriveDashboards({ database: kyselyAdapter(db), ... })
 */
export function kyselyAdapter<DB>(db: Kysely<DB>): DashAdapter {
	return sqlAdapter("kysely", runner(db));
}
