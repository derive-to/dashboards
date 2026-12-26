import {
	type ReadSession,
	type RunOptions,
	StartError,
	type TableIntrospectingConnection,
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
	/**
	 * True when `run` already runs inside a transaction the host holds on one client, such as one
	 * that says who is reading for row security. The library then begins none: a request's reads
	 * take turns on the client, each in a savepoint, so one that fails leaves the transaction and
	 * the reads after it as they were, and each leaves the statement timeout as it found it.
	 * `run` must send each statement as it is given. Give the connection per request
	 * (`connections: { main: (request) => … }`), never with `transaction`.
	 */
	inTransaction?: boolean;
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

/**
 * A read inside the host's own transaction, with the request's timeout, in a savepoint of its
 * own. It always ends released: a read that failed is rolled back first, which takes its
 * timeout back too, and one that answered puts the host's back. A read given up while its
 * statement runs (past its deadline, or its person left) ends once the database has stopped it:
 * the client is the host's, and the next to use it must find it free.
 */
async function inSavepoint<T>(
	run: RunSql,
	deadline: number,
	read: (run: RunSql) => Promise<T>,
): Promise<T> {
	const sent = new Set<Promise<unknown>>();
	const watched: RunSql = (...statement) => {
		const rows = run(...statement);
		sent.add(rows);
		return rows;
	};
	await run("SAVEPOINT dd_read", []);
	try {
		const timeout = String(Math.max(1, Math.ceil(deadline - Date.now())));
		const [before] = arrayRows(
			await run(
				"SELECT current_setting('statement_timeout'), set_config('statement_timeout', $1, true)",
				[timeout],
			),
		);
		const value = await read(watched);
		await run("SELECT set_config('statement_timeout', $1, true)", [before?.[0]]);
		await run("RELEASE SAVEPOINT dd_read", []);
		return value;
	} catch (error) {
		await Promise.allSettled(sent);
		// What went wrong is what the read says, whether or not the client can still roll back.
		await run("ROLLBACK TO SAVEPOINT dd_read", [])
			.then(() => run("RELEASE SAVEPOINT dd_read", []))
			.catch(() => null);
		throw error;
	}
}

/** The host's transaction or the library's, not both: two answers to who begins it. */
function oneTransaction(options: PostgresConnectionOptions): void {
	if (options.inTransaction === true && options.transaction !== undefined)
		throw new StartError("OPTIONS_INVALID", [
			{
				path: ["inTransaction"],
				message:
					"Give `transaction` for the library to begin one for each read, or `inTransaction: true` when `run` is already inside yours, not both.",
			},
		]);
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
	oneTransaction(options);
	// A client inside a transaction runs one thing at a time.
	const admit = readAdmission(options.inTransaction === true ? 1 : options.concurrency);
	return {
		id: options.id ?? "main",
		dialect: postgres,
		introspect: () => introspectPostgres(options.run),
		introspectTables: (tables) => introspectPostgresTables(options.run, tables),
		describe: (query, columns) => describePostgres(options.run, query, columns),

		async session(runOptions, fn) {
			const { transaction, run: runSql } = options;
			if (options.inTransaction === true && admit !== undefined) {
				const read = (run: RunSql) => fn(sessionOf(run, runOptions, false));
				const value = await admit(runOptions, () => inSavepoint(runSql, runOptions.deadline, read));
				return { value, consistency: "statement" };
			}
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
