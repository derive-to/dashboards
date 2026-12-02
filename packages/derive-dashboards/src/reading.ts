import type { CustomSource, DashOptions, QueryConnection } from "@derive-to/dashboards-core";
import { customReader, type Reader, sqlReader } from "@derive-to/dashboards-core/engine";
import { boundedSource, isCustomSource } from "./custom-source";
import type { SharedReads } from "./shared-reads";

/** Whether a value is a connection the engine can read through. */
function isConnection(handle: unknown): handle is QueryConnection {
	return (
		typeof handle === "object" && handle !== null && "session" in handle && "dialect" in handle
	);
}

/** Whether a value is anything `connections` may hold: a database or a host's data layer. */
export const isSource = (handle: unknown): handle is QueryConnection | CustomSource =>
	isConnection(handle) || isCustomSource(handle);

/** What one read needs from its request: the options, the request, the source and the cap. */
export type ReadAt = {
	options: DashOptions;
	request: Request;
	source: string;
	maxRows: number;
	sharedReads?: SharedReads;
};

/** The connection a source reads from; per request where the host gives a function. */
function connectionOf(at: ReadAt): QueryConnection | CustomSource {
	const connection = at.options.model.sources[at.source]?.in ?? "";
	const entry = at.options.connections[connection];
	const handle: unknown = typeof entry === "function" ? entry(at.request) : entry;
	if (!isSource(handle))
		throw new Error(
			`\`connections.${connection}\` gave no connection for this request. It must return postgresConnection({ run, transaction }) or customSource({ answer }).`,
		);
	return handle;
}

/** Whether a source's connection serves the rows behind an answer: a database does, a host's data layer when it gives `records`. */
export function servesRecords(at: Omit<ReadAt, "maxRows">): boolean {
	const handle = connectionOf({ ...at, maxRows: 0 });
	return !isCustomSource(handle) || handle.records !== undefined;
}

export type Reading<T> = {
	value: T;
	consistency: "snapshot" | "statement";
	/** Whether the host's own data layer answered, not the library's SQL. */
	custom: boolean;
};

/** Only a configured static custom connection can share reads. */
function sourceForRead(at: ReadAt, source: CustomSource): CustomSource {
	if (at.sharedReads === undefined) return source;
	const name = at.options.model.sources[at.source]?.in;
	if (name === undefined || at.options.connections[name] !== source) return source;
	return at.options.query?.shareReads?.includes(name) === true
		? at.sharedReads.forSource(source, at.maxRows)
		: source;
}

/**
 * Runs `fn` with a reader for the source's connection, under the request's deadline and abort:
 * in one read-only session of a database, or through the host's custom source, each of its
 * calls bounded by the same deadline.
 */
export async function withReader<T>(
	at: ReadAt,
	fn: (reader: Reader) => Promise<T>,
): Promise<Reading<T>> {
	const source = connectionOf(at);
	const deadline = Date.now() + (at.options.query?.deadlineMs ?? 15_000);
	const run = { signal: at.request.signal, deadline, maxRows: at.maxRows };
	if (isCustomSource(source)) {
		const value = await fn(customReader(boundedSource(sourceForRead(at, source)), run));
		return { value, consistency: "statement", custom: true };
	}
	const { value, consistency } = await source.session(run, (s) => fn(sqlReader(s, source.dialect)));
	return { value, consistency, custom: false };
}
