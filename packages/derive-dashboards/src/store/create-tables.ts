import { type DashAdapter, schemaChecks } from "@derive-to/dashboards-core";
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

/** What it takes to bring a database to this schema, in the order to run it. */
export type SchemaDiff = { tables: string[]; columns: string[]; indexes: string[] };

/**
 * The columns each `dd_` table has, read from the database's catalog, and the schema they are
 * all in, if they share one: a table a newer release adds is made beside them, so a host's grants
 * and backups on that schema cover it.
 */
async function present(
	adapter: DashAdapter,
): Promise<{ have: Map<string, Set<string>>; home?: string }> {
	const have = new Map<string, Set<string>>();
	const schemas = new Set<string | undefined>();
	for (const { table, column, schema } of await adapter.schema.columns()) {
		const columns = have.get(table) ?? new Set<string>();
		columns.add(column);
		have.set(table, columns);
		schemas.add(schema);
	}
	const [home] = schemas;
	return schemas.size === 1 && home !== undefined ? { have, home } : { have };
}

/**
 * The difference between a database and this schema, read from its catalog: the tables it
 * lacks, the columns an older table lacks (nullable, or with a default, so rows there are kept),
 * and every key and index (made only if missing). It only reads. `createTables` runs it;
 * `generate --diff` writes it for a host's own migration tool.
 */
export async function schemaDiff(adapter: DashAdapter): Promise<SchemaDiff> {
	const { have, home } = await present(adapter);
	const diff: SchemaDiff = { tables: [], columns: [], indexes: [] };
	for (const check of schemaChecks(adapter.schema.dialect, home)) {
		const [table = "", ...keys] = check.create;
		diff.indexes.push(...keys);
		const columns = have.get(check.table);
		if (columns === undefined) {
			diff.tables.push(table);
			continue;
		}
		for (const column of check.columns) {
			if (columns.has(column.name)) continue;
			if (column.add === undefined) throw new SchemaMismatchError(check.table, column.name);
			diff.columns.push(column.add);
		}
	}
	return diff;
}

/** Runs a diff: new tables in one transaction, columns one by one, then keys and indexes. */
async function apply(adapter: DashAdapter, diff: SchemaDiff): Promise<void> {
	const run = async (db: DashAdapter, statements: readonly string[]) => {
		for (const statement of statements) {
			// oxlint-disable-next-line no-await-in-loop -- DDL runs in order, one statement at a time
			await db.schema.execute(statement);
		}
	};
	await inTransaction({ db: adapter }, ({ db }) => run(db, diff.tables));
	await run(adapter, diff.columns);
	await inTransaction({ db: adapter }, ({ db }) => run(db, diff.indexes));
}

/**
 * Makes the library's `dd_` tables, keys and indexes, and brings older ones up to this
 * schema: there is one schema, no migration history. Tables that are missing are made; a
 * table an older release made gets the columns this release added (a release only adds
 * columns that are nullable or have a default, so rows are kept), then any keys and indexes
 * it lacks. Safe to run on every start, from every instance: when another instance makes the
 * same thing first, the database is read again and only what is still missing is run. For a
 * host with its own schema tool, `generate` writes the same tables, and `generate --diff` only
 * what a database lacks.
 */
export async function createTables(adapter: DashAdapter): Promise<void> {
	const diff = await schemaDiff(adapter);
	try {
		await apply(adapter, diff);
	} catch (first) {
		// Another instance may have made a table or index between the read and the write; read
		// again. A failure that is not that one fails again here, and is thrown with the first.
		try {
			await apply(adapter, await schemaDiff(adapter));
		} catch (second) {
			throw new AggregateError(
				[first, second],
				`createTables failed, and again after reading the database once more: ${second instanceof Error ? second.message : String(second)}`,
				{ cause: second },
			);
		}
	}
}
