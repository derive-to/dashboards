import {
	type BoundFilter,
	type Calendar,
	composeTile,
	type DashOptions,
	type Doc,
	isBound,
	type LockEntry,
	type Picks,
	type Principal,
	type QuerySource,
	resultColumns,
	type TileAnswer,
	type TileLine,
	type TileRequest,
} from "@derive-dashboards/core";
import { EngineError, runQuery } from "@derive-dashboards/core/engine";

export type Ctx = {
	options: DashOptions;
	request: Request;
	principal: Principal;
	doc: Doc;
	picks: Picks;
	now: Date;
};

/** The request's calendar: the dashboard's zone, then the host's, then UTC. */
function calendarOf(options: DashOptions, doc: Doc): Calendar {
	return {
		timezone: doc.scope.timezone ?? options.time?.timezone ?? "UTC",
		weekStart: options.time?.weekStart ?? 1,
		fiscalYearStartMonth: options.time?.fiscalYearStartMonth ?? 1,
	};
}

function isSource(handle: unknown): handle is QuerySource {
	return (
		typeof handle === "object" && handle !== null && "session" in handle && "dialect" in handle
	);
}

/** The connection a source reads from; per request where the host gives a function. */
function sourceFor(ctx: Ctx, source: string): QuerySource {
	const connection = ctx.options.model.sources[source]?.in ?? "";
	const entry = ctx.options.sources[connection];
	const handle: unknown = typeof entry === "function" ? entry(ctx.request) : entry;
	if (!isSource(handle))
		throw new Error(`No query source is configured for the connection "${connection}".`);
	return handle;
}

function bound(entries: readonly LockEntry[]): LockEntry<BoundFilter>[] {
	return entries.map((entry) => {
		if (!isBound(entry.filter)) {
			throw new EngineError(
				"FILTER_UNBOUND",
				"A lock that uses a viewer value or a variable is not supported yet.",
			);
		}
		return { ...entry, filter: entry.filter };
	});
}

/** One tile by reference: composed from the document, planned under the viewer's access, run. */
export async function runTile(ctx: Ctx, tile: TileRequest): Promise<TileAnswer> {
	const composed = composeTile({
		model: ctx.options.model,
		doc: ctx.doc,
		widgetId: tile.widgetId,
		picks: ctx.picks,
		...(tile.query === undefined ? {} : { queryName: tile.query }),
		...(ctx.options.compose === undefined ? {} : { policy: ctx.options.compose }),
	});
	const source = sourceFor(ctx, composed.query.source);
	const input = {
		model: ctx.options.model,
		query: composed.query,
		principal: ctx.principal,
		locks: bound(composed.lock),
		now: ctx.now,
		calendar: calendarOf(ctx.options, ctx.doc),
	};
	const run = {
		signal: ctx.request.signal,
		deadline: Date.now() + (ctx.options.query?.deadlineMs ?? 15_000),
		maxRows: ctx.options.query?.maxRows ?? 5000,
	};
	const { value, consistency } = await source.session(run, (session) =>
		runQuery(input, session, source.dialect),
	);
	return {
		widgetId: tile.widgetId,
		columns: resultColumns(ctx.options.model, composed.query),
		coverage: composed.coverage,
		consistency,
		...value,
	};
}

type Settled = { i: number; line: TileLine } | { i: number; failure: unknown };

async function settle(ctx: Ctx, tile: TileRequest, i: number): Promise<Settled> {
	try {
		return { i, line: { i, ok: true, result: await runTile(ctx, tile) } };
	} catch (error) {
		if (!(error instanceof EngineError)) return { i, failure: error };
		return { i, line: { i, ok: false, error: { code: error.code, message: error.message } } };
	}
}

/**
 * Runs each tile by reference, all at once, and yields each answer as it finishes. A refused
 * tile is a line with its error and the others still answer; anything else ends the stream.
 */
export async function* streamTiles(
	ctx: Ctx,
	tiles: readonly TileRequest[],
): AsyncGenerator<TileLine> {
	const pending = new Map(tiles.map((tile, i) => [i, settle(ctx, tile, i)]));
	while (pending.size > 0) {
		// Every tile is already running; this waits for whichever finishes next.
		// oxlint-disable-next-line eslint/no-await-in-loop
		const settled = await Promise.race(pending.values());
		pending.delete(settled.i);
		if ("failure" in settled) throw settled.failure;
		yield settled.line;
	}
	yield { done: true };
}
