import {
	type BoundFilter,
	type Calendar,
	canonical,
	type DashOptions,
	type Issue,
	isBound,
	type LockEntry,
	type Principal,
	type QuerySource,
	type Result,
	resultColumns,
	type ScopeCoverage,
	type WireFilter,
	type WireQuery,
} from "@derive-dashboards/core";
import { EngineError, runQuery } from "@derive-dashboards/core/engine";

/** What one query needs to run: the request around it, and the query as composed. */
export type Execution = {
	options: DashOptions;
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

function isSource(handle: unknown): handle is QuerySource {
	return (
		typeof handle === "object" && handle !== null && "session" in handle && "dialect" in handle
	);
}

/** The connection a source reads from; per request where the host gives a function. */
function sourceFor(x: Execution): QuerySource {
	const connection = x.options.model.sources[x.query.source]?.in ?? "";
	const entry = x.options.sources[connection];
	const handle: unknown = typeof entry === "function" ? entry(x.request) : entry;
	if (!isSource(handle))
		throw new Error(`No query source is configured for the connection "${connection}".`);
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

/** The filters that decided this answer, as the viewer may see them: the query's, every lock's and every required filter's. */
function receiptFilter(
	query: WireQuery,
	lock: readonly { filter: BoundFilter }[],
	required: readonly { filter: BoundFilter }[],
): BoundFilter {
	const parts = [
		...(query.filters !== undefined && isBound(query.filters) ? [query.filters] : []),
		...lock.map((e) => e.filter),
		...required.map((e) => e.filter),
	];
	return { all: parts };
}

async function sha256(text: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The query bound for the engine: the lock and the host's required filters, with no viewer or variable left. */
function bind(x: Execution) {
	const lock = boundEntries(x.lock, "lock");
	const required = boundEntries(
		x.options.compose?.required?.({
			principal: x.principal,
			calendar: x.calendar,
			...(x.dashboardId === undefined ? {} : { dashboardId: x.dashboardId }),
		}) ?? [],
		"required filter",
	);
	const maxRows = x.options.query?.maxRows ?? 5000;
	const input = {
		model: x.options.model,
		query: x.query,
		principal: x.principal,
		locks: lock,
		required,
		now: x.now,
		calendar: x.calendar,
		maxRows,
	};
	return { input, lock, required, maxRows };
}

type Bound = ReturnType<typeof bind>;

/** Runs the engine in one read session on the query's connection, under the request's deadline. */
function run(x: Execution, bound: Bound) {
	const source = sourceFor(x);
	const options = {
		signal: x.request.signal,
		deadline: Date.now() + (x.options.query?.deadlineMs ?? 15_000),
		maxRows: bound.maxRows,
	};
	return source.session(options, (session) => runQuery(bound.input, session, source.dialect));
}

/**
 * Runs one composed query under the viewer's access and returns the plan's `Result`: rows
 * described by their columns, `complete` or `truncated`, and a receipt of what was read.
 */
export async function execute(x: Execution): Promise<Answered> {
	const started = performance.now();
	const computedAt = new Date().toISOString();
	const bound = bind(x);
	const { value, consistency } = await run(x, bound);
	const { truncated, unreadable, ...levels } = value.answer;
	const warnings: Issue[] =
		truncated === true
			? [{ code: "ROW_CAP", message: `The answer was cut at ${bound.maxRows} rows.`, path: [] }]
			: [];
	return {
		columns: resultColumns(x.options.model, x.query),
		...levels,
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
			filter: receiptFilter(x.query, bound.lock, bound.required),
			coverage: x.coverage,
			warnings,
		},
	};
}
