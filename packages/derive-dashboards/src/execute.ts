import {
	answerWarnings,
	type BoundFilter,
	bindQueryViewer,
	bindViewer,
	type Calendar,
	type Cuts,
	canonical,
	type DashOptions,
	formatTextTime,
	isBound,
	type Kinds,
	type LockEntry,
	type Model,
	type Principal,
	type Result,
	requestInstant,
	resultColumns,
	rowsInColumns,
	rowsReturned,
	type ScopeCoverage,
	shapeAnswer,
	type WireFilter,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { EngineError, type EngineInput, type Ran } from "@derive-to/dashboards-core/engine";
import { admitRead, admitWritten, keptFrom } from "./authorize";
import { type Cache, manifest } from "./cache";
import { type cursorKey, macHex, type macKey } from "./cursor-seal";
import type { CheckedDashboard } from "./dashboard-documents";
import { adapterFor } from "./dashboards";
import { HttpError } from "./http";
import { labelColumns } from "./labels";
import { listing } from "./listing";
import { answersOf, onceEach, onceWhole } from "./once";
import type { ReadBatch } from "./read-batch";
import { deadlineOf, type Engine, type Reading, withEngine } from "./reading";
import { forHost, scopeOf } from "./scope";
import type { SharedReads } from "./shared-reads";
import { logQuery } from "./store/log";

/** The runtime's state for one handler: its options and its result cache. */
export type Runtime = {
	options: DashOptions;
	/** The code dashboards, as checked at start (`checkedDashboards`). */
	dashboards: readonly CheckedDashboard[];
	/** The kinds of widget: the library's, and the host's own (`kinds`). */
	kinds: Kinds;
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
	/**
	 * The filters in `query` a viewer wrote (a `filters` pick, `ComposedTile.written`): each is
	 * asked about as a free question before anything is read (`admitWritten`).
	 */
	written?: readonly WireFilter[];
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

/** The most rows one answer returns (`query.maxRows`), 5,000 where the host sets none. */
export const maxRowsOf = (options: DashOptions): number => options.query?.maxRows ?? 5000;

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
	await admitRead(options, x.principal, x.query);
	// oxlint-disable-next-line no-await-in-loop -- one filter at a time, each asked once per request
	await Promise.all(
		(x.written ?? []).map((filter) =>
			admitWritten(options, x.principal, { source: x.query.source, filter }),
		),
	);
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
	const maxRows = maxRowsOf(options);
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
export const reading = <T>(
	x: Execution,
	{ maxRows, deadline }: { maxRows: number; deadline?: number },
	fn: (engine: Engine) => Promise<T>,
) =>
	withEngine(
		{
			options: x.rt.options,
			request: x.request,
			source: x.query.source,
			maxRows,
			...(deadline === undefined ? {} : { deadline }),
			...(x.sharedReads === undefined ? {} : { sharedReads: x.sharedReads }),
			...(x.batch === undefined ? {} : { batch: x.batch }),
		},
		fn,
	);

/** Something kept for as long as a call's answers are, for each object given. */
const kept = onceWhole<object, object>();
const reads = onceEach<Promise<Reading<Ran>>>();

/**
 * The rows of a bound query, read once in a call: two tiles that ask the same of the database,
 * for the same person and under the same locks, are given one read's rows. It comes after `bind`,
 * which each of them passes by itself, so what one is refused no other's read gives it. Each keeps
 * its own time: one that came after the read began, and has time left when it runs out, reads
 * for itself until its own deadline.
 */
function readOnce(x: Execution, bound: Bound): Promise<Reading<Ran>> {
	const { model, principal, now, ...asked } = bound.input;
	const forPerson = kept(answersOf(x.request), { of: principal, part: false }, () => ({}));
	const fromModel = kept(forPerson, { of: model, part: false }, () => ({}));
	const { maxRows } = bound;
	const deadline = deadlineOf(x.rt.options);
	const read = () => reading(x, { maxRows, deadline }, (engine) => engine.query(bound.input));
	return reads(fromModel, canonical({ ...asked, now: now.getTime() }), read).catch(
		(error: unknown) => {
			const ranOut = error instanceof HttpError && error.code === "QUERY_TIMEOUT";
			if (ranOut && Date.now() < deadline) return read();
			throw error;
		},
	);
}

/** Runs the engine and shapes its answer as the plan's `Result`, with a receipt of what was read. */
async function compute(x: Execution, bound: Bound): Promise<Answered> {
	const started = performance.now();
	const computedAt = new Date().toISOString();
	const { value, consistency, by } = await readOnce(x, bound);
	const cuts = value.cuts === undefined ? {} : { cuts: value.cuts };
	const { unreadable } = value.answer;
	const warnings = answerWarnings(value.answer, bound.maxRows);
	const columns = resultColumns(x.rt.options.model, x.query);
	const shaped = {
		query: x.query,
		columns,
		answer: value.answer,
		calendar: x.calendar,
		now: x.now,
	};
	return {
		columns,
		...shapeAnswer({ ...shaped, range: value.range }),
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
			rowsReturned: rowsReturned(value.answer),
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
	const sets = rowsInColumns(answer);
	const names = listing(x);
	const { options } = names.rt;
	const columns = await labelColumns(
		options.model,
		{ query: x.query, columns: answer.columns, sets },
		{
			run: (query) => answered({ ...names, query }),
			mayRead: async (member) => !(await keptFrom(options, x.principal, [member])),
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
