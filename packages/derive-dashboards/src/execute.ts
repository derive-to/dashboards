import {
	answerStatus,
	type BoundFilter,
	bindQueryViewer,
	bindViewer,
	type Calendar,
	type Cuts,
	canonical,
	type DashOptions,
	formatTextTime,
	type Issue,
	isBound,
	type LockEntry,
	type Model,
	markedRows,
	markedWhole,
	type Principal,
	type Result,
	requestInstant,
	resultColumns,
	type ScopeCoverage,
	unreadWarnings,
	type WireFilter,
	type WireQuery,
	withTime,
} from "@derive-to/dashboards-core";
import { type Answer, EngineError, type EngineInput } from "@derive-to/dashboards-core/engine";
import { type Asked, admitRead, keptFrom } from "./authorize";
import { type Cache, manifest } from "./cache";
import { type cursorKey, macHex, type macKey } from "./cursor-seal";
import type { CheckedDashboard } from "./dashboard-documents";
import { adapterFor } from "./dashboards";
import { labelColumns } from "./labels";
import { listing } from "./listing";
import type { ReadBatch } from "./read-batch";
import { type Engine, withEngine } from "./reading";
import { forHost, scopeOf } from "./scope";
import type { SharedReads } from "./shared-reads";
import { logQuery } from "./store/log";

/** The runtime's state for one handler: its options and its result cache. */
export type Runtime = {
	options: DashOptions;
	/** The code dashboards, as checked at start (`checkedDashboards`). */
	dashboards: readonly CheckedDashboard[];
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
	sharedReads?: SharedReads;
	/** The request's read batch, for a tile stream or a batch of queries. */
	batch?: ReadBatch;
	/** The dashboard the query belongs to; absent for a free query. */
	dashboardId?: string;
	/** What the host has answered in this request, so it is asked about each source and member once. */
	asked: Asked;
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
	principal: Principal,
): (E & { filter: BoundFilter })[] {
	return entries.map((given) => {
		const entry = { ...given, filter: bindViewer(given.filter, principal) };
		if (!isBound(entry.filter)) {
			throw new EngineError(
				"FILTER_UNBOUND",
				`A ${what} still holds a viewer value no viewer gave.`,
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

/**
 * The query bound for the engine, and the one place every read passes: no member the sensitive
 * rule keeps from the person reading; where the host asks on every read (the host's `everyRead`),
 * `view` on each source and member for that person; and the signed-in viewer's values in place
 * of every viewer reference (query, measure, lock and required filters). The bound query is what
 * keys the cache, the receipt and a cursor, so two viewers never share an answer.
 */
export async function bind(x: Execution) {
	const { options } = x.rt;
	await admitRead(options, x.principal, x.query, x.asked);
	const query = bindQueryViewer(x.query, x.principal);
	const lock = boundEntries(x.lock, "lock", x.principal);
	const required = boundEntries(
		options.compose?.required?.({
			principal: x.principal,
			calendar: x.calendar,
			...(x.dashboardId === undefined ? {} : { dashboardId: x.dashboardId }),
			request: x.request,
			context: forHost(scopeOf(x.request).context),
		}) ?? [],
		"required filter",
		x.principal,
	);
	const maxRows = options.query?.maxRows ?? 5000;
	const input: EngineInput = {
		model: options.model,
		query,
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

type Bound = Awaited<ReturnType<typeof bind>>;

/** Reads through the query's connection, under the request's deadline and abort. */
export const reading = <T>(x: Execution, maxRows: number, fn: (engine: Engine) => Promise<T>) =>
	withEngine(
		{
			options: x.rt.options,
			request: x.request,
			source: x.query.source,
			maxRows,
			...(x.sharedReads === undefined ? {} : { sharedReads: x.sharedReads }),
			...(x.batch === undefined ? {} : { batch: x.batch }),
		},
		fn,
	);

/** A whole as the answer carries it (`Result.whole`), marked as its rows are; none when absent. */
function wholeOf(query: WireQuery, whole: Answer["whole"]): Pick<Result, "whole"> {
	const rows = markedWhole(query, whole);
	return rows === undefined ? {} : { whole: { rows } };
}

/** Rows with the buckets they name, over a range (`withTime`). */
type Timed = (
	rows: Result["rows"],
	range: Result["receipt"]["range"],
) => ReturnType<typeof withTime>;

/** The comparison period as the answer carries it: its rows marked and timed, its range, its whole. */
function comparisonOf(
	query: WireQuery,
	compare: Answer["compare"],
	timed: Timed,
): Result["compare"] | undefined {
	if (compare === undefined) return undefined;
	return {
		...timed(markedRows(query, compare), compare.range),
		range: compare.range,
		...wholeOf(query, compare.whole),
	};
}

/** Runs the engine and shapes its answer as the plan's `Result`, with a receipt of what was read. */
async function compute(x: Execution, bound: Bound): Promise<Answered> {
	const started = performance.now();
	const computedAt = new Date().toISOString();
	const { value, consistency, by } = await reading(x, bound.maxRows, (engine) =>
		engine.query(bound.input),
	);
	const cuts = value.cuts === undefined ? {} : { cuts: value.cuts };
	const { truncated, unreadable, compare, unread, whole, ...levels } = value.answer;
	const cut: Issue[] =
		truncated === true
			? [{ code: "ROW_CAP", message: `The answer was cut at ${bound.maxRows} rows.`, path: [] }]
			: [];
	const warnings = [...cut, ...unreadWarnings(unread)];
	const columns = resultColumns(x.rt.options.model, x.query);
	const timed = (rows: Result["rows"], range: Result["receipt"]["range"]) =>
		withTime(columns, rows, { range, calendar: x.calendar });
	const before = comparisonOf(x.query, compare, timed);
	return {
		columns,
		...timed(markedRows(x.query, levels), value.range),
		...wholeOf(x.query, whole),
		...(before === undefined ? {} : { compare: before }),
		status: answerStatus(value.answer),
		...(unreadable === true ? { unreadable } : {}),
		...cuts,
		receipt: {
			queryHash: await macHex(
				await x.rt.macKey,
				canonical({
					query: bound.input.query,
					lock: bound.lock,
					required: bound.required,
					context: scopeOf(x.request).key,
				}),
			),
			// A custom source's or a provider's rows come from the host's own code, not the library's SQL.
			provider: by,
			trust: by === "builtin" ? "builtin" : "external",
			sources: value.sources,
			answeredBy: "base",
			cache: "off",
			...(value.range === undefined ? {} : { range: value.range }),
			calendar: x.calendar,
			dataThrough: computedAt,
			computedAt,
			consistency,
			durationMs: Math.round(performance.now() - started),
			rowsReturned: levels.rows.length + (whole?.rows.length ?? 0),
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
	const answer = await labelled(x, await answered(x));
	record(x, answer);
	return answer;
}

/**
 * The answer with the labels of each dimension column shown as another, read under the same
 * viewer and lock. The names are looked up by the library's own fields (`listing`), so they ask
 * the host nothing the answer's own query did not.
 */
async function labelled(x: Execution, answer: Answered): Promise<Answered> {
	const sets = [answer.rows, answer.compare?.rows, answer.whole?.rows];
	const names = listing(x);
	const { options } = names.rt;
	const columns = await labelColumns(
		options.model,
		{ query: x.query, columns: answer.columns, sets },
		{
			run: (query) => answered({ ...names, query }),
			mayRead: async (member) => !(await keptFrom(options, x.principal, [member], x.asked)),
		},
	);
	return { ...answer, columns };
}

/** With `queryLog`, one row per answer, written where the host runs background work; never fails a request. */
function record(x: Execution, answer: Answered): void {
	const { options } = x.rt;
	const adapter = options.queryLog === true ? adapterFor(options, x.request) : undefined;
	if (adapter === undefined) return;
	const task = logQuery(adapter, x.principal, x.query.source, answer).catch(() => null);
	options.advanced?.backgroundTasks?.handler(task);
}

/** Who an answer was read for: the signed-in viewer's id, or the link or rule it ran under. */
const actorOf = (principal: Principal): string =>
	principal.channel === "user"
		? `user:${principal.viewer.id}`
		: principal.channel === "public_link"
			? `link:${principal.linkId}`
			: `server:${principal.rule}`;

async function answered(x: Execution): Promise<Answered> {
	const bound = await bind(x);
	const { cache, options } = x.rt;
	// With a context, an answer is kept only where the host says its context and the viewer
	// decide it (`context.cacheable`); then both key it.
	const contextual = options.context !== undefined;
	if (cache === undefined || (contextual && options.context?.cacheable !== true))
		return compute(x, bound);
	const on = [...bound.lock, ...bound.required].map((e) => e.on);
	const key = {
		principal: x.principal,
		...(contextual ? { context: scopeOf(x.request).key, actor: actorOf(x.principal) } : {}),
		query: bound.input.query,
		lock: bound.lock,
		required: bound.required,
		calendar: x.calendar,
		maxRows: bound.maxRows,
		now: formatTextTime(requestInstant(x.now, bound.input.quantumSeconds)),
		sources: manifest(options.model, bound.input.query, on),
	};
	const answer = await cache.answer(key, () => compute(x, bound));
	// Equal predicates share rows. Which filter controls applied belongs to this request.
	return { ...answer, receipt: { ...answer.receipt, coverage: x.coverage } };
}
