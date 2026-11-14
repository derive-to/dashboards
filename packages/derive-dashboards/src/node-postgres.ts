import type { IntrospectingConnection } from "@derive-to/dashboards-core";
import { postgresConnection, type RunSql } from "./postgres-connection";
import { postgresStore, type RunRows } from "./postgres-store";

/** What `nodePostgres` uses of a node-postgres client: its `query` with a config object. */
export type PgQueryable = {
	query(config: { text: string; values?: unknown[]; rowMode?: "array" }): Promise<{
		rows: unknown[];
	}>;
};

/** A pooled client: node-postgres gives its backend's `processID`, which a cancel names. */
type PgClient = PgQueryable & { release(destroy?: boolean | Error): void; processID?: number };

/** What `nodePostgres` uses of a node-postgres `Pool`: `query`, and `connect` for a transaction. */
export type PgPool = PgQueryable & { connect(): Promise<PgClient> };

/**
 * Cancels the client's running statement from another connection when the request aborts, so
 * a statement nobody waits for stops in the database and gives its connection back.
 */
async function cancelling<T>(
	pool: PgPool,
	client: PgQueryable,
	signal: AbortSignal | undefined,
	work: Promise<T>,
): Promise<T> {
	const pid =
		"processID" in client && typeof client.processID === "number" ? client.processID : undefined;
	if (signal === undefined || pid === undefined) return work;
	const cancel = () => {
		void pool.query({ text: "SELECT pg_cancel_backend($1)", values: [pid] }).catch(() => null);
	};
	signal.addEventListener("abort", cancel, { once: true });
	try {
		return await work;
	} finally {
		signal.removeEventListener("abort", cancel);
	}
}

/** Rows as arrays in select order, for queries; as objects by column, for the store. */
const arrays =
	(client: PgQueryable, pool?: PgPool): RunSql =>
	async (text, params, options) => {
		const work = client.query({ text, values: [...params], rowMode: "array" });
		const done =
			pool === undefined ? await work : await cancelling(pool, client, options?.signal, work);
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- rowMode "array" returns arrays
		return done.rows as unknown[][];
	};
const objects =
	(client: PgQueryable): RunRows =>
	async (text, params) =>
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- without rowMode, rows are objects
		(await client.query({ text, values: [...params] })).rows as Record<string, unknown>[];

/**
 * One client of the pool for `fn`, inside a transaction `begin` starts: committed when `fn`
 * resolves, rolled back when it throws, and the client always given back (dropped from the pool
 * when even the rollback failed).
 */
async function inTransaction<T>(
	pool: PgPool,
	begin: string,
	fn: (client: PgClient) => Promise<T>,
): Promise<T> {
	const client = await pool.connect();
	let broken = false;
	try {
		await client.query({ text: begin });
		const value = await fn(client);
		await client.query({ text: "COMMIT" });
		return value;
	} catch (error) {
		await client.query({ text: "ROLLBACK" }).catch(() => {
			broken = true;
		});
		throw error;
	} finally {
		client.release(broken);
	}
}

/**
 * The query connection and the store for a node-postgres `Pool`, set up the safe way: each
 * request's queries read one snapshot on one pooled client, begun in one round trip with the
 * request's statement timeout (so a slow query stops in the database), and every store write
 * is one transaction. Works the same behind PgBouncer in transaction mode.
 *
 *     const { connection, store } = nodePostgres(pool);
 *     deriveDashboards({ ..., connections: { main: connection }, database: store });
 */
export function nodePostgres(
	pool: PgPool,
	options: { id?: string } = {},
): { connection: IntrospectingConnection; store: ReturnType<typeof postgresStore> } {
	return {
		connection: postgresConnection({
			...(options.id === undefined ? {} : { id: options.id }),
			run: arrays(pool),
			sendsBegin: true,
			transaction: (fn, begin) => inTransaction(pool, begin, (client) => fn(arrays(client, pool))),
		}),
		store: postgresStore({
			run: objects(pool),
			transaction: (fn) => inTransaction(pool, "BEGIN", (client) => fn(objects(client))),
		}),
	};
}
