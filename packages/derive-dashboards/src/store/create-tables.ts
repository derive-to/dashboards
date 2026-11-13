import { type DashAdapter, schemaChecks, schemaStatements } from "@derive-dashboards/core";
import { inTransaction } from "./rows";

/** Thrown when a `dd_` table was made by an older schema: before the first release, there are no migrations. */
export class SchemaMismatchError extends Error {
	constructor(table: string, cause: unknown) {
		super(
			`The table ${table} was made by an older version of derive-dashboards and lacks columns this one needs. There are no migrations before the first release: drop the dd_ tables (they hold only dashboards) and run createTables again.`,
			{ cause },
		);
		this.name = "SchemaMismatchError";
	}
}

/**
 * Makes the library's `dd_` tables, keys and indexes in one transaction, skipping any that are
 * there, then reads every column of each table, so tables an older version made are refused
 * here, by name, rather than failing on the first write. There is one schema and no migration
 * history before the first release: for a host with its own schema tool, `generate` writes
 * the same tables instead.
 */
export async function createTables(adapter: DashAdapter): Promise<void> {
	try {
		await inTransaction(adapter, async (tx) => {
			for (const statement of schemaStatements(tx.schema.dialect)) {
				// oxlint-disable-next-line no-await-in-loop -- DDL runs in order, one statement at a time
				await tx.schema.execute(statement);
			}
		});
	} catch (error) {
		// An index on a column an old table lacks fails first; name the table, not the index.
		await checkColumns(adapter);
		throw error;
	}
	await checkColumns(adapter);
}

async function checkColumns(adapter: DashAdapter): Promise<void> {
	for (const check of schemaChecks()) {
		try {
			// oxlint-disable-next-line no-await-in-loop -- one table at a time, to name the one that is wrong
			await adapter.schema.execute(check.statement);
		} catch (error) {
			throw new SchemaMismatchError(check.table, error);
		}
	}
}
