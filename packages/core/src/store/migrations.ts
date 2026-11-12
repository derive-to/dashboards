import { createTable, type StoreDialect } from "./ddl";
import { LEDGER, TABLES } from "./schema";

/**
 * One step of the library's schema. Units are applied in order, once, each recorded in the
 * ledger with a checksum of its statements; a changed unit that was already applied is refused,
 * never re-run. New steps are new units; an applied unit is never edited.
 */
export type MigrationUnit = { unit: string; statements: (dialect: StoreDialect) => string[] };

export const MIGRATIONS: readonly MigrationUnit[] = [
	{
		unit: "core/0001-tables",
		statements: (dialect) =>
			Object.entries(TABLES)
				.filter(([name]) => name !== LEDGER)
				.flatMap(([name, def]) => createTable(dialect, name, def)),
	},
];

/** The ledger itself, created if it is not there yet, before it is read. */
export function ledgerStatements(dialect: StoreDialect): string[] {
	return createTable(dialect, LEDGER, TABLES[LEDGER], true);
}
