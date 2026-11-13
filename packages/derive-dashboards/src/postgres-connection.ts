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
	 * reads one snapshot; without it, each statement reads its own.
	 */
	transaction?: <T>(fn: (run: RunSql) => Promise<T>) => Promise<T>;
};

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
 *     postgresConnection({
 *       run: async (text, params) => (await pool.query({ text, values: [...params], rowMode: "array" })).rows,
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
			const value = await transaction(async (run) => {
				await run("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY", []);
				const ms = Math.max(1, Math.ceil(runOptions.deadline - Date.now()));
				await run(`SET LOCAL statement_timeout = ${ms}`, []);
				return fn(sessionOf(run, runOptions));
			});
			return { value, consistency: "snapshot" };
		},
	};
}
