import type { IntrospectingConnection, ReadSession, RunOptions } from "@derive-dashboards/core";
import { postgres } from "@derive-dashboards/core/engine";
import { HttpError } from "./http";
import { describePostgres, introspectPostgres } from "./introspect";

/** Runs one statement with its parameters and returns its rows as arrays, in select order. */
export type RunSql = (
	text: string,
	params: readonly unknown[],
) => Promise<readonly (readonly unknown[])[]>;

export type PostgresConnectionOptions = {
	/** Defaults to "main". */
	id?: string;
	/**
	 * Runs a statement on any connection. Without `transaction`, a statement past the request's
	 * deadline is answered with QUERY_TIMEOUT on time, but keeps running in the database until
	 * it ends: only `transaction` sets a statement timeout that stops it there.
	 */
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

/** Postgres could not read a value as its column's type: a malformed number, uuid or time. */
const BAD_VALUE = new Set(["22P02", "22007", "22008", "22003"]);

function badValue(error: unknown): string | undefined {
	if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
	if (typeof error.code !== "string" || !BAD_VALUE.has(error.code)) return undefined;
	return "message" in error && typeof error.message === "string" ? error.message : error.code;
}

const pastDeadline = () => new HttpError(504, "QUERY_TIMEOUT", "The query ran past its deadline.");

/** A statement's rows, or QUERY_TIMEOUT at the deadline and the abort's reason on abort. */
async function bounded<T>(work: Promise<T>, options: RunOptions): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let onAbort: (() => void) | undefined;
	const stop = new Promise<never>((_, reject) => {
		timer = setTimeout(
			() => {
				reject(pastDeadline());
			},
			Math.max(0, options.deadline - Date.now()),
		);
		onAbort = () => {
			const reason: unknown = options.signal.reason;
			reject(reason instanceof Error ? reason : new Error("The request was aborted."));
		};
		options.signal.addEventListener("abort", onAbort, { once: true });
	});
	try {
		return await Promise.race([work, stop]);
	} finally {
		clearTimeout(timer);
		if (onAbort !== undefined) options.signal.removeEventListener("abort", onAbort);
	}
}

/** The engine reads columns by position; rows as objects mean `rowMode: "array"` was left out. */
function arrayRows<R>(rows: readonly R[]): readonly R[] {
	if (rows.length > 0 && !Array.isArray(rows[0]))
		throw new Error(
			'postgresConnection\'s run must return rows as arrays, in select order (node-postgres: rowMode: "array").',
		);
	return rows;
}

/**
 * Each statement checks the request is still wanted and inside its deadline before it runs,
 * and is answered no later than the deadline, whether or not the database stops it.
 */
function sessionOf(run: RunSql, options: RunOptions): ReadSession {
	return {
		run: async (sql) => {
			options.signal.throwIfAborted();
			if (Date.now() >= options.deadline) throw pastDeadline();
			try {
				return { rows: arrayRows(await bounded(run(sql.text, sql.params), options)) };
			} catch (error) {
				if (timedOut(error)) throw pastDeadline();
				const bad = badValue(error);
				// Fails closed with a reason, never as a server error: most often the viewer's
				// tenant value does not fit the tenant column's type (an id "acme" on an integer column).
				if (bad !== undefined)
					throw new HttpError(
						400,
						"QUERY_INVALID",
						`A value does not fit its column's type in the database: ${bad}. Check the viewer's tenant values against the tenant columns, and the query's filter values.`,
					);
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
		describe: (query, columns) => describePostgres(options.run, query, columns),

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
