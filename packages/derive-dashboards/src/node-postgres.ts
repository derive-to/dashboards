import type { IntrospectingConnection } from "@derive-to/dashboards-core";
import { postgresConnection, type RunSql } from "./postgres-connection";
import { postgresStore, type RunRows } from "./postgres-store";

/** What `nodePostgres` uses of a node-postgres client: its `query` with a config object. */
export type PgQueryable = {
	query(config: { text: string; values?: unknown[]; rowMode?: "array" }): Promise<{
		rows: unknown[];
	}>;
};

/** What `nodePostgres` uses of a node-postgres `Pool`: `query`, and `connect` for a transaction. */
export type PgPool = PgQueryable & {
	connect(): Promise<PgQueryable & { release(destroy?: boolean | Error): void }>;
};

/** Rows as arrays in select order, for queries; as objects by column, for the store. */
const arrays =
	(client: PgQueryable): RunSql =>
	async (text, params) =>
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- rowMode "array" returns arrays
		(await client.query({ text, values: [...params], rowMode: "array" })).rows as unknown[][];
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
	fn: (client: PgQueryable) => Promise<T>,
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
			transaction: (fn, begin) => inTransaction(pool, begin, (client) => fn(arrays(client))),
		}),
		store: postgresStore({
			run: objects(pool),
			transaction: (fn) => inTransaction(pool, "BEGIN", (client) => fn(objects(client))),
		}),
	};
}
