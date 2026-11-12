import type { DashAdapter, Row, StoreDialect, TableName } from "@derive-dashboards/core";
import { count, decodeRow, insert, remove, type Statement, select, update } from "./statement";

/** What an ORM adapter supplies: how to run a statement, a transaction, DDL, and the migration lock. */
export type SqlRunner = {
	readonly dialect: StoreDialect;
	run(statement: Statement): Promise<{ rows: Row[]; affected: number }>;
	/** Runs `fn` in one transaction with rollback, on a connection nothing else uses meanwhile. */
	transaction<T>(fn: (runner: SqlRunner) => Promise<T>): Promise<T>;
	execute(ddl: string): Promise<void>;
	/** Runs `fn` holding the migration lock, with a runner on the session that holds it. */
	lock<T>(fn: (locked: SqlRunner) => Promise<T>): Promise<T>;
};

/** Postgres's codes for a unique violation and a failed serializable or deadlocked transaction. */
const UNIQUE = new Set(["23505", "SQLITE_CONSTRAINT_UNIQUE", "SQLITE_CONSTRAINT_PRIMARYKEY"]);
const SERIALIZATION = new Set(["40001", "40P01", "SQLITE_BUSY"]);

function codeOf(error: unknown): string | undefined {
	if (typeof error !== "object" || error === null) return undefined;
	if ("code" in error && typeof error.code === "string") return error.code;
	return "cause" in error ? codeOf(error.cause) : undefined;
}

/**
 * The store adapter every SQL ORM adapter is: the library's reads and writes on its own tables
 * as parameterized statements, run by the ORM. Kysely, Drizzle and any other builder only say
 * how to run a statement and a transaction.
 */
export function sqlAdapter(id: string, runner: SqlRunner): DashAdapter {
	return adapterOver(id, runner, mutex());
}

/** One at a time in this process, whatever the database's lock does for its own sessions. */
function mutex(): <T>(fn: () => Promise<T>) => Promise<T> {
	let tail: Promise<unknown> = Promise.resolve();
	return (fn) => {
		const run = tail.then(fn, fn);
		tail = run.catch(() => null);
		return run;
	};
}

function adapterOver(
	id: string,
	runner: SqlRunner,
	exclusive: <T>(fn: () => Promise<T>) => Promise<T>,
): DashAdapter {
	const { dialect } = runner;
	const rows = async (table: TableName, statement: Statement) =>
		(await runner.run(statement)).rows.map((row) => decodeRow(table, row));
	return {
		id,
		async create({ table, data }) {
			await runner.run(insert(dialect, table, data));
		},
		async findOne({ table, where }) {
			const [first] = await rows(table, select(dialect, { table, where, limit: 1 }));
			return first ?? null;
		},
		findMany: (a) => rows(a.table, select(dialect, a)),
		async updateMany({ table, where, set }) {
			return (await runner.run(update(dialect, table, where, set))).affected;
		},
		async deleteMany({ table, where }) {
			return (await runner.run(remove(dialect, table, where))).affected;
		},
		async count({ table, where }) {
			const [row] = (await runner.run(count(dialect, table, where ?? []))).rows;
			return Number(row?.["n"] ?? 0);
		},
		transaction: (fn) => runner.transaction((tx) => fn(adapterOver(id, tx, exclusive))),
		classifyError(error) {
			const code = codeOf(error) ?? "";
			if (UNIQUE.has(code)) return "unique";
			return SERIALIZATION.has(code) ? "serialization" : "other";
		},
		migration: {
			dialect,
			execute: (ddl) => runner.execute(ddl),
			lock: (fn) =>
				exclusive(() => runner.lock((locked) => fn(adapterOver(id, locked, exclusive)))),
		},
	};
}
