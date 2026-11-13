import type { IntrospectingConnection, ReadSession, RunOptions } from "@derive-dashboards/core";
import { postgres } from "@derive-dashboards/core/engine";
import { HttpError } from "./http";
import { introspectPostgres } from "./introspect";

/** Runs one statement with its parameters and returns its rows as arrays, in select order. */
export type RunSql = (
	text: string,
	params: readonly unknown[],
) => Promise<readonly (readonly unknown[])[]>;

export type PostgresConnectionOptions = {
	/** Defaults to "main". */
	id?: string;
	/** Runs a statement on any connection. */
	run: RunSql;
	/**
	 * Runs `fn` inside one transaction on one connection. With it, every statement of a request
	 * reads one snapshot; without it, each statement reads its own. `begin` starts that
	 * transaction in one round trip: BEGIN with a read-only REPEATABLE READ snapshot, then the
	 * request's statement timeout, two statements without parameters.
	 */
	transaction?: <T>(fn: (run: RunSql) => Promise<T>, begin: string) => Promise<T>;
	/**
	 * True when `transaction` sends the `begin` it is given in place of its own BEGIN
	 * (node-postgres: `await client.query(begin)`). Otherwise it begins its own way (PGlite's
	 * `db.transaction`) and the snapshot and the timeout are set after, one round trip each.
	 */
	sendsBegin?: boolean;
};

const SNAPSHOT = "ISOLATION LEVEL REPEATABLE READ, READ ONLY";

/** The statements that make a transaction a request's: its snapshot, then its timeout. */
function settings(deadline: number) {
	const timeout = `SET LOCAL statement_timeout = ${Math.max(1, Math.ceil(deadline - Date.now()))}`;
	return {
		begin: `BEGIN ${SNAPSHOT}; ${timeout}`,
		snapshot: `SET TRANSACTION ${SNAPSHOT}`,
		timeout,
	};
}

/** Postgres cancelled the statement: its statement_timeout passed. */
const QUERY_CANCELED = "57014";

function timedOut(error: unknown): boolean {
	return (
		typeof error === "object" && error !== null && "code" in error && error.code === QUERY_CANCELED
	);
}

/** Each statement checks the request is still wanted and inside its deadline before it runs. */
function sessionOf(run: RunSql, options: RunOptions): ReadSession {
	return {
		run: async (sql) => {
			options.signal.throwIfAborted();
			if (Date.now() >= options.deadline)
				throw new HttpError(504, "QUERY_TIMEOUT", "The query ran past its deadline.");
			try {
				return { rows: await run(sql.text, sql.params) };
			} catch (error) {
				if (timedOut(error))
					throw new HttpError(504, "QUERY_TIMEOUT", "The query ran past its deadline.");
				throw error;
			}
		},
	};
}

/**
 * A Postgres connection for the engine, from two small functions the host writes for its
 * driver. With node-postgres:
 *
 *     const rows = (client: pg.ClientBase | pg.Pool) => async (text: string, params: readonly unknown[]) =>
 *       (await client.query({ text, values: [...params], rowMode: "array" })).rows;
 *     postgresConnection({
 *       run: rows(pool),
 *       // One snapshot per request, begun in one round trip:
 *       sendsBegin: true,
 *       transaction: async (fn, begin) => {
 *         const client = await pool.connect();
 *         try {
 *           await client.query(begin);
 *           const value = await fn(rows(client));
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
 */
export function postgresConnection(options: PostgresConnectionOptions): IntrospectingConnection {
	return {
		id: options.id ?? "main",
		dialect: postgres,
		introspect: () => introspectPostgres(options.run),

		async session(runOptions, fn) {
			const { transaction } = options;
			if (transaction === undefined) {
				return { value: await fn(sessionOf(options.run, runOptions)), consistency: "statement" };
			}
			const { begin, snapshot, timeout } = settings(runOptions.deadline);
			const value = await transaction(async (run) => {
				if (options.sendsBegin !== true) {
					await run(snapshot, []);
					await run(timeout, []);
				}
				return fn(sessionOf(run, runOptions));
			}, begin);
			return { value, consistency: "snapshot" };
		},
	};
}
