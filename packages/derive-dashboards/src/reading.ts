import type {
	Connection,
	CustomSource,
	DashOptions,
	Model,
	QueryConnection,
} from "@derive-to/dashboards-core";
import {
	customReader,
	type EngineInput,
	provideQuery,
	provideRecords,
	type Ran,
	type RecordPage,
	type RecordShape,
	readQuery,
	readRecords,
	sqlReader,
} from "@derive-to/dashboards-core/engine";
import { boundedSource, isCustomSource } from "./custom-source";
import { answersOf, onceEach } from "./once";
import { boundedProvider, isQueryProvider } from "./query-provider";
import { batches, type ReadBatch } from "./read-batch";
import { forHost, scopeOf } from "./scope";
import type { SharedReads } from "./shared-reads";

/** Whether a value is a connection the engine can read through. */
function isConnection(handle: unknown): handle is QueryConnection {
	return (
		typeof handle === "object" && handle !== null && "session" in handle && "dialect" in handle
	);
}

/** Whether a value is anything `connections` may hold: a database, a host's data layer or its query engine. */
export const isSource = (handle: unknown): handle is Connection =>
	isConnection(handle) || isCustomSource(handle) || isQueryProvider(handle);

/** What one read needs from its request: the options, the request, the source and the cap. */
export type ReadAt = {
	options: DashOptions;
	request: Request;
	source: string;
	maxRows: number;
	/** When to stop, where the read does not start its own time (`deadlineOf`). */
	deadline?: number;
	sharedReads?: SharedReads;
	/** The request's read batch, for a tile stream or a batch of queries. */
	batch?: ReadBatch;
};

/** When a read that starts now must stop: `query.deadlineMs` from now. */
export const deadlineOf = (options: DashOptions): number =>
	Date.now() + (options.query?.deadlineMs ?? 15_000);

/** The name of the connection a source reads from. */
const connectionName = (at: Pick<ReadAt, "options" | "source">) =>
	at.options.model.sources[at.source]?.in ?? "";

/** Each connection a host gives for a request, given once: its reads share it, and take turns on it. */
const given = onceEach<unknown>();

/** The connection a source reads from; per request where the host gives a function. */
function connectionOf(at: ReadAt): Connection {
	const connection = connectionName(at);
	const entry = at.options.connections[connection];
	const handle: unknown =
		typeof entry === "function"
			? given(answersOf(at.request), connection, () =>
					entry(at.request, { context: forHost(scopeOf(at.request).context) }),
				)
			: entry;
	if (!isSource(handle))
		throw new Error(
			`\`connections.${connection}\` gave no connection for this request. It must return duckdbConnection(instance), postgresConnection({ run, transaction }), customSource({ answer }) or queryProvider({ answer }).`,
		);
	return handle;
}

/**
 * What a source's host takes of a slice a client answers tiles from: whether it gives Other, and
 * the most groups one of its reads takes. Only a query provider limits either.
 */
export function sliceRules(at: Omit<ReadAt, "maxRows">): { other: boolean; groups?: number } {
	const handle = connectionOf({ ...at, maxRows: 0 });
	if (!isQueryProvider(handle)) return { other: true };
	return {
		other: handle.other !== false,
		...(handle.groups === undefined ? {} : { groups: handle.groups }),
	};
}

/**
 * Whether a source's connection serves the rows behind an answer: a database does, a host's
 * data layer or query engine when it gives `records`.
 */
export function servesRecords(at: Omit<ReadAt, "maxRows">): boolean {
	const handle = connectionOf({ ...at, maxRows: 0 });
	if (isQueryProvider(handle) || isCustomSource(handle)) return handle.records !== undefined;
	return true;
}

/** A page of the rows behind a query, as `readRecords` takes it. */
type RecordsPage = { limit: number; after?: string; shape?: RecordShape };

/** What answers one request's reads: the library's engine through a reader, or a host's provider. */
export type Engine = {
	query(input: EngineInput): Promise<Ran>;
	records(input: EngineInput, page: RecordsPage): Promise<RecordPage>;
};

export type Reading<T> = {
	value: T;
	consistency: "snapshot" | "statement";
	/** Who answered: the library's SQL, a host's data layer, or a host's query engine. */
	by: "builtin" | "custom" | "provider";
};

/** The engine over a reader: every query composed of the reader's levels. */
const reading = (reader: Parameters<typeof readQuery>[1]): Engine => ({
	query: (input) => readQuery(input, reader),
	records: (input, page) => readRecords(input, page, reader),
});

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
 * Runs `fn` with what answers the source's connection, under the request's deadline and
 * abort: the engine in one read-only session of a database, the engine through the host's
 * custom source, or the host's provider, each call bounded by the same deadline.
 */
export async function withEngine<T>(
	at: ReadAt,
	fn: (engine: Engine) => Promise<T>,
): Promise<Reading<T>> {
	const source = connectionOf(at);
	const deadline = at.deadline ?? deadlineOf(at.options);
	// What the host's code reads with: when to stop, and the request and its context.
	const run = {
		signal: at.batch?.signal ?? at.request.signal,
		deadline,
		maxRows: at.maxRows,
		request: at.request,
		context: scopeOf(at.request).context,
	};
	if (isQueryProvider(source)) {
		const { batch } = at;
		// A provider that batches queues its reads in the request's batch, each checked later with
		// the model its read was made with (a label read's is the drill model).
		const provider = (model: Model) =>
			boundedProvider(
				batch !== undefined && batches(source)
					? batch.provider(connectionName(at), source, model)
					: source,
			);
		const value = await fn({
			query: (input) => provideQuery(input, provider(input.model), run),
			records: (input, page) => provideRecords(input, page, provider(input.model), run),
		});
		return { value, consistency: "statement", by: "provider" };
	}
	if (isCustomSource(source)) {
		const value = await fn(reading(customReader(boundedSource(sourceForRead(at, source)), run)));
		return { value, consistency: "statement", by: "custom" };
	}
	const { value, consistency } = await source.session(run, (s) =>
		fn(reading(sqlReader(s, source.dialect))),
	);
	return { value, consistency, by: "builtin" };
}
