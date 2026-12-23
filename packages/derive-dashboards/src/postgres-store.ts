import type { DashAdapter, Row } from "@derive-to/dashboards-core";
import { type SqlRunner, sqlAdapter } from "./adapter/sql-adapter";
import type { Statement } from "./adapter/statement";

/** Runs one statement with its parameters and returns its rows as objects keyed by column. */
export type RunRows = (text: string, params: readonly unknown[]) => Promise<readonly Row[]>;

export type PostgresStoreOptions = {
	/** Runs a statement on any connection. */
	run: RunRows;
	/**
	 * Runs `fn` inside one transaction on one connection, committing when it resolves and
	 * rolling back when it throws. Every write of the store is one transaction.
	 */
	transaction: <T>(fn: (run: RunRows) => Promise<T>) => Promise<T>;
};

/** A statement's text with Postgres's numbered placeholders. */
const textOf = (s: Statement) => s.strings.reduce((all, part, i) => `${all}$${i}${part}`);

/** The store reads rows by column name; rows as arrays mean the driver was set up for queries. */
function objectRows(rows: readonly Row[]): Row[] {
	if (rows.length > 0 && Array.isArray(rows[0]))
		throw new Error(
			'postgresStore\'s run must return rows as objects by column name, not arrays: give it a run without rowMode: "array".',
		);
	return [...rows];
}

function runner(options: PostgresStoreOptions, run: RunRows, depth: number): SqlRunner {
	const self: SqlRunner = {
		dialect: "postgres",
		run: async (statement) => objectRows(await run(textOf(statement), statement.values)),
		raw: async (text, params) => objectRows(await run(text, params)),
		async execute(ddl) {
			await run(ddl, []);
		},
		// Outside a transaction, a new one; inside one, a savepoint, so a step can fail alone.
		transaction: async (fn) => {
			if (depth === 0) return options.transaction((tx) => fn(runner(options, tx, 1)));
			const savepoint = `dd_step_${depth}`;
			await run(`SAVEPOINT ${savepoint}`, []);
			try {
				const value = await fn(runner(options, run, depth + 1));
				await run(`RELEASE SAVEPOINT ${savepoint}`, []);
				return value;
			} catch (error) {
				await run(`ROLLBACK TO SAVEPOINT ${savepoint}`, []);
				throw error;
			}
		},
	};
	return self;
}

/**
 * Where dashboards are stored, in the host's own Postgres database, through whatever driver it
 * already uses: give it a function that runs a statement and returns rows as objects, and one
 * that runs a transaction. With node-postgres:
 *
 *     postgresStore({
 *       run: async (text, params) => (await pool.query(text, [...params])).rows,
 *       transaction: async (fn) => {
 *         const client = await pool.connect();
 *         try {
 *           await client.query("BEGIN");
 *           const value = await fn(async (text, params) => (await client.query(text, [...params])).rows);
 *           await client.query("COMMIT");
 *           return value;
 *         } catch (error) {
 *           await client.query("ROLLBACK");
 *           throw error;
 *         } finally {
 *           client.release();
 *         }
 *       },
 *     })
 *
 * Its `dd_` tables come from `generate` in your own schema, or from `createTables`.
 */
export function postgresStore(options: PostgresStoreOptions): DashAdapter {
	// Plain JavaScript (or a cast) can leave either out: say which, before the first write fails oddly.
	for (const name of ["run", "transaction"] as const)
		if (typeof (options as Partial<PostgresStoreOptions>)[name] !== "function")
			throw new TypeError(
				`postgresStore needs ${name === "run" ? "a run (a statement to rows as objects)" : "a transaction (fn) => Promise, so every store write is one transaction"}. See docs/quick-start.md, step 4, or use nodePostgres(pool).`,
			);
	return sqlAdapter("postgres", runner(options, options.run, 0));
}
