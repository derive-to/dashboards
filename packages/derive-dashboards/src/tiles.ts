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
	type ResultColumn,
	type ScopeCoverage,
} from "@derive-dashboards/core";
import { type Answer, EngineError, runQuery } from "@derive-dashboards/core/engine";
import { columnsOf } from "./columns";

export type TileResult =
	| ({
			widgetId: string;
			columns: ResultColumn[];
			coverage: ScopeCoverage;
			consistency: string;
	  } & Answer)
	| { widgetId: string; error: { code: string; message: string } };

export type TileRequest = { widgetId: string; query?: string };

type Ctx = {
	options: DashOptions;
	request: Request;
	principal: Principal;
	doc: Doc;
	picks: Picks;
	now: Date;
};

/** The request's calendar: the dashboard's zone, then the host's, then UTC. */
export function calendarOf(options: DashOptions, doc: Doc): Calendar {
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

async function runTile(ctx: Ctx, tile: TileRequest): Promise<TileResult> {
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
		columns: columnsOf(ctx.options.model, composed.query),
		coverage: composed.coverage,
		consistency,
		...value,
	};
}

/** Runs each tile by reference; a refused tile carries its error and the others still answer. */
export function runTiles(ctx: Ctx, tiles: readonly TileRequest[]): Promise<TileResult[]> {
	return Promise.all(
		tiles.map(async (tile) => {
			try {
				return await runTile(ctx, tile);
			} catch (error) {
				if (!(error instanceof EngineError)) throw error;
				return { widgetId: tile.widgetId, error: { code: error.code, message: error.message } };
			}
		}),
	);
}
