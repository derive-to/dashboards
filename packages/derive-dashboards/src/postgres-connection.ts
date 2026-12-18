import type {
	ReadSession,
	RunOptions,
	TableIntrospectingConnection,
} from "@derive-to/dashboards-core";
import { postgres } from "@derive-to/dashboards-core/engine";
import { bounded, pastDeadline } from "./bounded";
import { HttpError } from "./http";
import { describePostgres, introspectPostgres, introspectPostgresTables } from "./introspect";
import { readAdmission } from "./read-admission";

/**
 * Runs one statement with its parameters and returns its rows as arrays, in select order.
 * `signal` aborts when the request no longer wants the answer (the person moved on): a driver
 * that can should cancel the statement in the database then (`nodePostgres` does).
 */
export type RunSql = (
	text: string,
	params: readonly unknown[],
	options?: { signal?: AbortSignal },
) => Promise<readonly (readonly unknown[])[]>;

export type PostgresConnectionOptions = {
	/** Optional per-instance transaction limit, or statement limit without transactions. */
	concurrency?: number;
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

/**
 * Postgres could not read a given value as its column's type: invalid text for a number or a
 * uuid (22P02), or for a time (22007). The engine's own arithmetic raises neither.
 */
const BAD_VALUE = new Set(["22P02", "22007"]);

const badValue = (error: unknown): boolean =>
	typeof error === "object" &&
	error !== null &&
	"code" in error &&
	typeof error.code === "string" &&
	BAD_VALUE.has(error.code);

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
function sessionOf(run: RunSql, options: RunOptions, concurrent: boolean): ReadSession {
	return {
		...(concurrent ? { concurrent: true } : {}),
		run: async (sql) => {
			options.signal.throwIfAborted();
			if (Date.now() >= options.deadline) throw pastDeadline();
			try {
				const rows = run(sql.text, sql.params, { signal: options.signal });
				return { rows: arrayRows(await bounded(rows, options)) };
			} catch (error) {
				if (timedOut(error)) throw pastDeadline();
				// Fails closed with a reason, never as a server error: most often the viewer's tenant
				// value does not fit the tenant column's type (an id "acme" on an integer column).
				// Postgres's own message can echo stored values, so it goes to the host only.
				if (badValue(error))
					throw new HttpError(
						400,
						"QUERY_INVALID",
						"A value does not fit its column's type in the database. Check the viewer's tenant values against the tenant columns, and the query's filter values.",
						{ cause: error },
					);
				throw error;
			}
		},
	};
}

/**
 * A Postgres connection for the engine, from two small functions the host writes for its
 * driver: one that runs a statement (rows as arrays, in select order), and one that runs a
 * function inside a transaction on one client, sending `begin` as its BEGIN (`sendsBegin`).
 * With node-postgres, `nodePostgres(pool)` writes both, and the store's, the safe way.
 */
export function postgresConnection(
	options: PostgresConnectionOptions,
): TableIntrospectingConnection {
	const admit = readAdmission(options.concurrency);
	return {
		id: options.id ?? "main",
		dialect: postgres,
		introspect: () => introspectPostgres(options.run),
		introspectTables: (tables) => introspectPostgresTables(options.run, tables),
		describe: (query, columns) => describePostgres(options.run, query, columns),

		async session(runOptions, fn) {
			const { transaction } = options;
			if (transaction === undefined) {
				// No transaction: every statement is its own, so a tile's independent ones go out at once.
				return {
					value: await fn(
						sessionOf(
							admit === undefined
								? options.run
								: (sql, args, opts) => admit(runOptions, () => options.run(sql, args, opts)),
							runOptions,
							true,
						),
					),
					consistency: "statement",
				};
			}
			const read = () => {
				const { begin, snapshot } = settings(runOptions.deadline);
				return transaction(async (run) => {
					runOptions.signal.throwIfAborted();
					if (Date.now() >= runOptions.deadline) throw pastDeadline();
					if (options.sendsBegin !== true) await run(snapshot, []);
					if (admit !== undefined || options.sendsBegin !== true) {
						const { timeout } = settings(runOptions.deadline);
						await run(timeout, []);
					}
					return fn(sessionOf(run, runOptions, false));
				}, begin);
			};
			const value = await (admit === undefined ? read() : admit(runOptions, read));
			return { value, consistency: "snapshot" };
		},
	};
}
