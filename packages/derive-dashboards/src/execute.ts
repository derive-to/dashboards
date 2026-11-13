import {
	type BoundFilter,
	type Calendar,
	canonical,
	type DashOptions,
	type Issue,
	isBound,
	type LockEntry,
	markedRows,
	type Principal,
	type QueryConnection,
	type ReadSession,
	type RecordsResponse,
	type Result,
	recordColumns,
	resultColumns,
	type ScopeCoverage,
	type WireFilter,
	type WireQuery,
} from "@derive-dashboards/core";
import {
	EngineError,
	type EngineInput,
	runQuery,
	runRecords,
} from "@derive-dashboards/core/engine";
import { checkSensitive } from "./authorize";
import { type Cache, manifest, sha256 } from "./cache";
import { adapterFor } from "./dashboards";
import { logQuery } from "./store/log";

/** The runtime's state for one handler: its options and its result cache. */
export type Runtime = { options: DashOptions; cache: Cache | undefined };

/** What one query needs to run: the request around it, and the query as composed. */
export type Execution = {
	rt: Runtime;
	request: Request;
	principal: Principal;
	now: Date;
	calendar: Calendar;
	query: WireQuery;
	lock: readonly LockEntry[];
	coverage: ScopeCoverage;
	/** The dashboard the query belongs to; absent for a free query. */
	dashboardId?: string;
};

export type Answered = Result & { unreadable?: true };

const DEFAULT_QUANTUM = 60;

/** Whether a value is a connection the engine can read through. */
export function isConnection(handle: unknown): handle is QueryConnection {
	return (
		typeof handle === "object" && handle !== null && "session" in handle && "dialect" in handle
	);
}

/** The connection a source reads from; per request where the host gives a function. */
function sourceFor(x: Execution): QueryConnection {
	const { options } = x.rt;
	const connection = options.model.sources[x.query.source]?.in ?? "";
	const entry = options.connections[connection];
	const handle: unknown = typeof entry === "function" ? entry(x.request) : entry;
	if (!isConnection(handle))
		throw new Error(
			`\`connections.${connection}\` gave no connection for this request. It must return postgresConnection({ run, transaction }).`,
		);
	return handle;
}

function boundEntries<E extends { filter: WireFilter }>(
	entries: readonly E[],
	what: string,
): (E & { filter: BoundFilter })[] {
	return entries.map((entry) => {
		if (!isBound(entry.filter)) {
			throw new EngineError(
				"FILTER_UNBOUND",
				`A ${what} that uses a viewer value or a variable is not supported yet.`,
			);
		}
		return { ...entry, filter: entry.filter };
	});
}

/** The filters that decided an answer, as the viewer may see them: the query's, each lock's, each required filter's. */
function receiptFilter(bound: Bound): BoundFilter {
	const { query } = bound.input;
	return {
		all: [
			...(query.filters !== undefined && isBound(query.filters) ? [query.filters] : []),
			...bound.lock.map((e) => e.filter),
			...bound.required.map((e) => e.filter),
		],
	};
}

/** The query bound for the engine: no sensitive member, and no viewer value or variable left in the lock or required filters. */
function bind(x: Execution) {
	const { options } = x.rt;
	checkSensitive(options, x.principal, x.query);
	const lock = boundEntries(x.lock, "lock");
	const required = boundEntries(
		options.compose?.required?.({
			principal: x.principal,
			calendar: x.calendar,
			...(x.dashboardId === undefined ? {} : { dashboardId: x.dashboardId }),
		}) ?? [],
		"required filter",
	);
	const maxRows = options.query?.maxRows ?? 5000;
	const input: EngineInput = {
		model: options.model,
		query: x.query,
		principal: x.principal,
		locks: lock,
		required,
		now: x.now,
		calendar: x.calendar,
		maxRows,
		quantumSeconds: options.cache?.quantum ?? DEFAULT_QUANTUM,
	};
	return { input, lock, required, maxRows };
}

type Bound = ReturnType<typeof bind>;

/** Runs `fn` in one read session on the query's connection, under the request's deadline. */
function inSession<T>(
	x: Execution,
	maxRows: number,
	fn: (session: ReadSession, source: QueryConnection) => Promise<T>,
) {
	const source = sourceFor(x);
	const deadline = Date.now() + (x.rt.options.query?.deadlineMs ?? 15_000);
	return source.session({ signal: x.request.signal, deadline, maxRows }, (s) => fn(s, source));
}

/** Runs the engine and shapes its answer as the plan's `Result`, with a receipt of what was read. */
async function compute(x: Execution, bound: Bound): Promise<Answered> {
	const started = performance.now();
	const computedAt = new Date().toISOString();
	const { value, consistency } = await inSession(x, bound.maxRows, (s, source) =>
		runQuery(bound.input, s, source.dialect),
	);
	const { truncated, unreadable, compare, ...levels } = value.answer;
	const warnings: Issue[] =
		truncated === true
			? [{ code: "ROW_CAP", message: `The answer was cut at ${bound.maxRows} rows.`, path: [] }]
			: [];
	return {
		columns: resultColumns(x.rt.options.model, x.query),
		rows: markedRows(x.query, levels),
		...(compare === undefined
			? {}
			: { compare: { rows: markedRows(x.query, compare), range: compare.range } }),
		status: truncated === true ? "truncated" : "complete",
		...(unreadable === true ? { unreadable } : {}),
		receipt: {
			queryHash: await sha256(
				canonical({ query: x.query, lock: bound.lock, required: bound.required }),
			),
			provider: "builtin",
			trust: "builtin",
			sources: value.sources,
			answeredBy: "base",
			cache: "off",
			...(value.range === undefined ? {} : { range: value.range }),
			calendar: x.calendar,
			dataThrough: computedAt,
			computedAt,
			consistency,
			durationMs: Math.round(performance.now() - started),
			rowsReturned: levels.rows.length,
			filter: receiptFilter(bound),
			coverage: x.coverage,
			warnings,
		},
	};
}

/**
 * Runs one composed query under the viewer's access and returns the plan's `Result`: rows
 * described by their columns, `complete` or `truncated`, and a receipt. With a cache, an equal
 * request (same bound query, policies, calendar and source epochs) is answered from it.
 */
export async function execute(x: Execution): Promise<Answered> {
	const answer = await answered(x);
	record(x, answer);
	return answer;
}

/** With `queryLog`, one row per answer, written where the host runs background work; never fails a request. */
function record(x: Execution, answer: Answered): void {
	const { options } = x.rt;
	const adapter = options.queryLog === true ? adapterFor(options, x.request) : undefined;
	if (adapter === undefined) return;
	const task = logQuery(adapter, x.principal, x.query.source, answer).catch(() => null);
	options.advanced?.backgroundTasks?.handler(task);
}

function answered(x: Execution): Promise<Answered> {
	const bound = bind(x);
	const { cache, options } = x.rt;
	if (cache === undefined) return compute(x, bound);
	const quantum = (options.cache?.quantum ?? DEFAULT_QUANTUM) * 1000;
	const on = [...bound.lock, ...bound.required].map((e) => e.on);
	const key = {
		principal: x.principal,
		query: x.query,
		lock: bound.lock,
		required: bound.required,
		calendar: x.calendar,
		maxRows: bound.maxRows,
		now: x.now.getTime() - (x.now.getTime() % quantum),
		sources: manifest(options.model, x.query, on),
	};
	return cache.answer(key, () => compute(x, bound));
}

/** A page of the rows behind a query, under the same access, filters and range as its answer. */
export async function executeRecords(
	x: Execution,
	page: { limit: number; offset: number },
): Promise<RecordsResponse> {
	const bound = bind(x);
	const { value } = await inSession(x, page.limit, (s, source) =>
		runRecords(bound.input, page, s, source.dialect),
	);
	return { ...value, columns: recordColumns(x.rt.options.model, x.query.source, value.columns) };
}
