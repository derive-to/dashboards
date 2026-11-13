import { type DashAdapter, schemaStatements } from "@derive-dashboards/core";
import { inTransaction } from "./rows";

/**
 * Makes the library's `dd_` tables, keys and indexes in one transaction, skipping any that are
 * there. There is one schema and no migration history before the first release: for a host
 * with its own migration tool, `generate` writes the same tables instead.
 */
export function createTables(adapter: DashAdapter): Promise<void> {
	return inTransaction(adapter, async (tx) => {
		// oxlint-disable-next-line no-await-in-loop -- DDL runs in order, one statement at a time
		for (const statement of schemaStatements(tx.schema.dialect)) await tx.schema.execute(statement);
	});
}
