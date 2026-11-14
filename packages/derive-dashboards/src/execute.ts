import {
	type BoundFilter,
	type Calendar,
	type Cuts,
	canonical,
	type DashOptions,
	type Issue,
	isBound,
	type LockEntry,
	type Model,
	markedRows,
	type Principal,
	type RecordsResponse,
	type Result,
	recordColumns,
	resultColumns,
	type ScopeCoverage,
	type WireFilter,
	type WireQuery,
} from "@derive-to/dashboards-core";
import {
	EngineError,
	type EngineInput,
	type Reader,
	type RecordShape,
	readQuery,
	readRecords,
} from "@derive-to/dashboards-core/engine";
import { checkSensitive } from "./authorize";
import { type Cache, manifest, sha256 } from "./cache";
import { type cursorKey, type macKey, openCursor, sealCursor } from "./cursor-seal";
import { adapterFor } from "./dashboards";
import { withReader } from "./reading";
import { logQuery } from "./store/log";

/** The runtime's state for one handler: its options and its result cache. */
export type Runtime = {
	options: DashOptions;
	cache: Cache | undefined;
	/** Seals records cursors and a drill's parts (`cursor-seal`). */
	cursorKey: ReturnType<typeof cursorKey>;
	/** Signs what must be stable and unreadable: a hidden item id, a viewer's access fingerprint. */
	macKey: ReturnType<typeof macKey>;
	/** The model a drill reads (`drillModel`), built once. */
	drillModel: Model;
	/** Whether the missing-`secret` warning was given, so it is given once. */
	warned: { secret: boolean };
};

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

/**
 * An answer as the server keeps it: with what each dimension's own limit kept (`cuts`), which a
 * drill reads its Other from. `cuts` never leaves the server (`wire`).
 */
export type Answered = Result & { unreadable?: true; cuts?: Cuts };

/** An answer as a client reads it: without what only the server reads. */
export function wire<A extends Answered>(answer: A): Omit<A, "cuts"> {
	const { cuts: _cuts, ...rest } = answer;
	return rest;
}

/** A range that includes the current unit ends at now floored to this many seconds, by default. */
export const DEFAULT_QUANTUM = 60;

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

/** Reads through the query's connection, under the request's deadline and abort. */
const reading = <T>(x: Execution, maxRows: number, fn: (reader: Reader) => Promise<T>) =>
	withReader({ options: x.rt.options, request: x.request, source: x.query.source, maxRows }, fn);

/** Runs the engine and shapes its answer as the plan's `Result`, with a receipt of what was read. */
async function compute(x: Execution, bound: Bound): Promise<Answered> {
	const started = performance.now();
	const computedAt = new Date().toISOString();
	const { value, consistency, custom } = await reading(x, bound.maxRows, (reader) =>
		readQuery(bound.input, reader),
	);
	const cuts = value.cuts === undefined ? {} : { cuts: value.cuts };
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
		...cuts,
		receipt: {
			queryHash: await sha256(
				canonical({ query: x.query, lock: bound.lock, required: bound.required }),
			),
			// A custom source's rows come from the host's own code, not the library's SQL.
			provider: custom ? "custom" : "builtin",
			trust: custom ? "external" : "builtin",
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

export type Page = { limit: number; after?: string; shape?: RecordShape };

/**
 * A page of rows, its cursor sealed to the viewer's tenant and to everything that decides which
 * rows come next: the query (a drill's filters in it), the columns and order read, the lock and
 * required filters, and who asks (`by`), so a cursor never continues another population.
 */
export async function readPage(x: Execution, page: Page & { by?: string }) {
	const bound = bind(x);
	const key = await x.rt.cursorKey;
	const on = {
		query: x.query,
		shape: page.shape ?? null,
		lock: bound.lock,
		required: bound.required,
		by: page.by ?? null,
	};
	const at = { principal: x.principal, on };
	const after = page.after === undefined ? {} : { after: await openCursor(key, page.after, at) };
	const shape = page.shape === undefined ? {} : { shape: page.shape };
	const { value } = await reading(x, page.limit, (reader) =>
		readRecords(bound.input, { limit: page.limit, ...after, ...shape }, reader),
	);
	const next = value.next === undefined ? {} : { next: await sealCursor(key, value.next, at) };
	return {
		...value,
		...next,
		columns: recordColumns(x.rt.options.model, x.query.source, value.columns),
	};
}

/** A page of the rows behind a query, under the same access, filters and range as its answer. */
export async function executeRecords(x: Execution, page: Page): Promise<RecordsResponse> {
	const { keys: _keys, ...records } = await readPage(x, page);
	return records;
}
