import {
	type DashAdapter,
	schemaChecks,
	schemaStatements,
	type TableCheck,
} from "@derive-dashboards/core";
import { inTransaction } from "./rows";

/** Thrown when a `dd_` table lacks a required column: it cannot be added to rows already there. */
export class SchemaMismatchError extends Error {
	constructor(table: string, column: string, cause?: unknown) {
		super(
			`The table ${table} lacks the required column ${column}, which cannot be added to rows already there. It was made by an early pre-release: drop the dd_ tables (they hold only dashboards) and run createTables again.`,
			{ cause },
		);
		this.name = "SchemaMismatchError";
	}
}

/** Whether a statement runs: here, whether a column exists. */
async function runs(adapter: DashAdapter, statement: string): Promise<boolean> {
	try {
		await adapter.schema.execute(statement);
		return true;
	} catch {
		return false;
	}
}

/** Adds the nullable columns an older table lacks; a missing required one is refused by name. */
async function bringUp(adapter: DashAdapter, check: TableCheck): Promise<void> {
	if (await runs(adapter, check.statement)) return;
	for (const column of check.columns) {
		// oxlint-disable-next-line no-await-in-loop -- one column at a time, to name the one that is missing
		if (await runs(adapter, column.read)) continue;
		if (column.add === undefined) throw new SchemaMismatchError(check.table, column.name);
		// oxlint-disable-next-line no-await-in-loop -- in order
		await adapter.schema.execute(column.add);
	}
}

/**
 * Makes the library's `dd_` tables, keys and indexes, and brings older ones up to this
 * schema: there is one schema, no migration history. Tables that are missing are made; a
 * table an older release made gets the nullable columns this release added (a release only
 * ever adds tables and nullable columns), then any keys and indexes it lacks. Safe to run on
 * every start, from every instance. For a host with its own schema tool, `generate` writes
 * the same tables.
 */
export async function createTables(adapter: DashAdapter): Promise<void> {
	const statements = schemaStatements(adapter.schema.dialect);
	const tables = statements.filter((s) => s.startsWith("CREATE TABLE"));
	const indexes = statements.filter((s) => !s.startsWith("CREATE TABLE"));
	await inTransaction(adapter, async (tx) => {
		for (const statement of tables) {
			// oxlint-disable-next-line no-await-in-loop -- DDL runs in order, one statement at a time
			await tx.schema.execute(statement);
		}
	});
	for (const check of schemaChecks(adapter.schema.dialect)) {
		// oxlint-disable-next-line no-await-in-loop -- one table at a time
		await bringUp(adapter, check);
	}
	await inTransaction(adapter, async (tx) => {
		for (const statement of indexes) {
			// oxlint-disable-next-line no-await-in-loop -- DDL runs in order, one statement at a time
			await tx.schema.execute(statement);
		}
	});
}
