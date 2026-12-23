import {
	CATALOG,
	type DashAdapter,
	type Row,
	type StoreDialect,
	type TableName,
} from "@derive-to/dashboards-core";
import {
	count,
	decodeRow,
	insert,
	insertAll,
	remove,
	type Statement,
	select,
	update,
} from "./statement";

/** What a database store supplies: how to run a statement, a transaction and DDL. */
export type SqlRunner = {
	readonly dialect: StoreDialect;
	/** Rows as objects keyed by column name. */
	run(statement: Statement): Promise<Row[]>;
	/** Runs `fn` in one transaction with rollback, on a connection nothing else uses meanwhile. */
	transaction<T>(fn: (runner: SqlRunner) => Promise<T>): Promise<T>;
	execute(ddl: string): Promise<void>;
	/** A statement as the database writes it, with its own placeholders. */
	raw(text: string, params: readonly unknown[]): Promise<readonly Row[]>;
};

/** Postgres's codes for a unique violation and a failed serializable or deadlocked transaction. */
const UNIQUE = new Set(["23505", "SQLITE_CONSTRAINT_UNIQUE", "SQLITE_CONSTRAINT_PRIMARYKEY"]);
const SERIALIZATION = new Set(["40001", "40P01", "SQLITE_BUSY"]);

/** A catalog name, which a driver returns as text. */
const text = (value: unknown): string => (typeof value === "string" ? value : "");

function codeOf(error: unknown): string | undefined {
	if (typeof error !== "object" || error === null) return undefined;
	if ("code" in error && typeof error.code === "string") return error.code;
	return "cause" in error ? codeOf(error.cause) : undefined;
}

/**
 * The store adapter over any SQL database: the library's reads and writes on its own tables as
 * parameterized statements. A database's store only says how to run a statement, a transaction,
 * and DDL.
 */
export function sqlAdapter(id: string, runner: SqlRunner): DashAdapter {
	return adapterOver(id, runner);
}

function adapterOver(id: string, runner: SqlRunner): DashAdapter {
	const { dialect } = runner;
	const rows = async (table: TableName, statement: Statement) =>
		(await runner.run(statement)).map((row) => decodeRow(table, row));
	return {
		id,
		async createMany({ table, rows: data }) {
			if (data.length > 0) await runner.run(insertAll(dialect, table, data));
		},
		async create({ table, data }) {
			await runner.run(insert(dialect, table, data));
		},
		async findOne({ table, where }) {
			const [first] = await rows(table, select(dialect, { table, where, limit: 1 }));
			return first ?? null;
		},
		findMany: (a) => rows(a.table, select(dialect, a)),
		async updateMany({ table, where, set }) {
			return (await runner.run(update(dialect, table, where, set))).length;
		},
		async deleteMany({ table, where }) {
			return (await runner.run(remove(dialect, table, where))).length;
		},
		async count({ table, where }) {
			const [row] = await runner.run(count(dialect, table, where ?? []));
			return Number(row?.n ?? 0);
		},
		transaction: (fn) => runner.transaction((tx) => fn(adapterOver(id, tx))),
		run: (statement, params) => runner.raw(statement, params),
		classifyError(error) {
			const code = codeOf(error) ?? "";
			if (UNIQUE.has(code)) return "unique";
			return SERIALIZATION.has(code) ? "serialization" : "other";
		},
		schema: {
			dialect,
			execute: (ddl) => runner.execute(ddl),
			columns: async () =>
				(await runner.run({ strings: [CATALOG[dialect]], values: [] })).map((row) => ({
					table: text(row.table),
					column: text(row.column),
					...(row.schema === undefined ? {} : { schema: text(row.schema) }),
				})),
		},
	};
}
