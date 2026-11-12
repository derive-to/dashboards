import type { QuerySource, ReadSession } from "@derive-dashboards/core";
import { postgres } from "@derive-dashboards/core/engine";

/** Runs one statement with its parameters and returns its rows as arrays, in select order. */
export type RunSql = (
	text: string,
	params: readonly unknown[],
) => Promise<readonly (readonly unknown[])[]>;

export type PostgresSourceOptions = {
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

function sessionOf(run: RunSql): ReadSession {
	return { run: async (sql) => ({ rows: await run(sql.text, sql.params) }) };
}

/**
 * A Postgres connection for the engine, from two small functions the host writes for its
 * driver. With node-postgres:
 *
 *     postgresSource({
 *       run: async (text, params) => (await pool.query({ text, values: [...params], rowMode: "array" })).rows,
 *     })
 */
export function postgresSource(options: PostgresSourceOptions): QuerySource {
	return {
		id: options.id ?? "main",
		dialect: postgres,
		async session(_run, fn) {
			const { transaction } = options;
			if (transaction === undefined) {
				return { value: await fn(sessionOf(options.run)), consistency: "statement" };
			}
			const value = await transaction(async (run) => {
				await run("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY", []);
				return fn(sessionOf(run));
			});
			return { value, consistency: "snapshot" };
		},
	};
}
