import { type DashAdapter, schemaChecks, type TableCheck } from "@derive-dashboards/core";
import { inTransaction } from "./rows";

/** Thrown when a `dd_` table lacks a required column with no default: rows there would have no value. */
export class SchemaMismatchError extends Error {
	constructor(table: string, column: string, cause?: unknown) {
		super(
			`The table ${table} lacks the required column ${column}, which has no default to give rows already there. It was made by an early pre-release: drop the dd_ tables (they hold only dashboards) and run createTables again.`,
			{ cause },
		);
		this.name = "SchemaMismatchError";
	}
}

/** Whether a statement runs: here, whether a table or column exists. */
async function runs(adapter: DashAdapter, statement: string): Promise<boolean> {
	try {
		await adapter.schema.execute(statement);
		return true;
	} catch {
		return false;
	}
}

/** The columns an older table lacks, as the statements that add them; a required one with no default is refused. */
async function missingColumns(adapter: DashAdapter, check: TableCheck): Promise<string[]> {
	if (await runs(adapter, check.statement)) return [];
	const added: string[] = [];
	for (const column of check.columns) {
		// oxlint-disable-next-line no-await-in-loop -- one column at a time, to name the one that is missing
		if (await runs(adapter, column.read)) continue;
		if (column.add === undefined) throw new SchemaMismatchError(check.table, column.name);
		added.push(column.add);
	}
	return added;
}

/** What it takes to bring a database to this schema, in the order to run it. */
export type SchemaDiff = { tables: string[]; columns: string[]; indexes: string[] };

/**
 * The difference between a database and this schema: the tables it lacks, the columns an older
 * table lacks (nullable, or with a default, so rows there are kept), and every key and index
 * (made only if missing). It only reads. `createTables` runs it; `generate --diff` writes it
 * for a host's own migration tool.
 */
export async function schemaDiff(adapter: DashAdapter): Promise<SchemaDiff> {
	const { dialect } = adapter.schema;
	const diff: SchemaDiff = { tables: [], columns: [], indexes: [] };
	for (const check of schemaChecks(dialect)) {
		const [table, ...keys] = check.create;
		diff.indexes.push(...keys);
		// oxlint-disable-next-line no-await-in-loop -- one table at a time
		if (await runs(adapter, check.exists))
			// oxlint-disable-next-line no-await-in-loop -- one table at a time
			diff.columns.push(...(await missingColumns(adapter, check)));
		else diff.tables.push(table ?? "");
	}
	return diff;
}

/**
 * Makes the library's `dd_` tables, keys and indexes, and brings older ones up to this
 * schema: there is one schema, no migration history. Tables that are missing are made; a
 * table an older release made gets the columns this release added (a release only adds
 * columns that are nullable or have a default, so rows are kept), then any keys and indexes
 * it lacks. Safe to run on every start, from every instance. For a host with its own schema
 * tool, `generate` writes the same tables, and `generate --diff` only what a database lacks.
 */
export async function createTables(adapter: DashAdapter): Promise<void> {
	const diff = await schemaDiff(adapter);
	await inTransaction(adapter, async (tx) => {
		for (const statement of diff.tables) {
			// oxlint-disable-next-line no-await-in-loop -- DDL runs in order, one statement at a time
			await tx.schema.execute(statement);
		}
	});
	for (const statement of diff.columns) {
		// oxlint-disable-next-line no-await-in-loop -- in order
		await adapter.schema.execute(statement);
	}
	await inTransaction(adapter, async (tx) => {
		for (const statement of diff.indexes) {
			// oxlint-disable-next-line no-await-in-loop -- DDL runs in order, one statement at a time
			await tx.schema.execute(statement);
		}
	});
}
