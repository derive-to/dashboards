import {
	type ReadSession,
	type RunOptions,
	StartError,
	type TableIntrospectingConnection,
} from "@derive-to/dashboards-core";
import { duckdb } from "@derive-to/dashboards-core/engine";
import { askedTables } from "../asked-tables";
import { abortReason, atDeadline, boundedCall, pastDeadline } from "../bounded";
import { readAdmission } from "../read-admission";
import { catalog, describe } from "./catalog";
import { type DuckInstance, query } from "./driver";

function active(options: RunOptions): void {
	if (options.signal.aborted) throw abortReason(options.signal);
	if (Date.now() >= options.deadline) throw pastDeadline();
}
async function snapshot<T>(
	instance: DuckInstance,
	schema: string,
	options: RunOptions,
	fn: (s: ReadSession) => Promise<T>,
) {
	const client = await instance.connect();
	const interrupt = () => {
		client.interrupt();
	};
	const cancel = atDeadline(options.deadline, interrupt);
	options.signal.addEventListener("abort", interrupt, { once: true });
	try {
		active(options);
		(await client.run("SET TimeZone='UTC'")).closeSync();
		await query(client, { text: "SET schema = $1", params: [schema] });
		(await client.run("BEGIN TRANSACTION READ ONLY")).closeSync();
		const value = await fn({
			run: (s) => {
				active(options);
				return query(client, s, () => {
					active(options);
				});
			},
		});
		active(options);
		return { value, consistency: "snapshot" as const };
	} catch (error) {
		active(options);
		throw error;
	} finally {
		cancel();
		options.signal.removeEventListener("abort", interrupt);
		// Closing the dedicated connection releases its read-only transaction on every exit.
		client.closeSync();
	}
}

export type DuckDBConnectionOptions = { id?: string; concurrency?: number; schema?: string };

/** Native analytics reads from a host-owned @duckdb/node-api instance. */
export function duckdbConnection(
	instance: DuckInstance,
	options: DuckDBConnectionOptions = {},
): TableIntrospectingConnection {
	if (typeof instance?.connect !== "function")
		throw new StartError("OPTIONS_INVALID", [
			{ path: ["instance"], message: "Pass a DuckDB instance with a connect() method." },
		]);
	const { schema = "main" } = options;
	if (typeof schema !== "string" || schema.trim() === "" || schema.includes("\0"))
		throw new StartError("OPTIONS_INVALID", [
			{ path: ["schema"], message: "Pass a non-empty DuckDB schema name." },
		]);
	const admit = readAdmission(options.concurrency);
	const session: TableIntrospectingConnection["session"] = (run, fn) => {
		const work = () => snapshot(instance, schema, run, fn);
		return boundedCall(run, () => (admit ? admit(run, work) : work()));
	};
	const inspect = async <T>(fn: (s: ReadSession) => Promise<T>) =>
		(
			await session(
				{ signal: new AbortController().signal, deadline: Date.now() + 30_000, maxRows: 0 },
				fn,
			)
		).value;
	return {
		id: options.id ?? "main",
		dialect: duckdb,
		session,
		introspect: () => inspect((s) => catalog(s, schema)),
		// Asked for no table that could be there, there is nothing to open a connection for.
		introspectTables: async (tables) => {
			const asked = askedTables(tables);
			if (asked.length === 0) return { defaultSchema: schema, tables: [] };
			const found = await inspect((s) => catalog(s, schema, asked));
			return found;
		},
		describe: (sql, columns) => inspect((s) => describe(s, sql, columns)),
	};
}
