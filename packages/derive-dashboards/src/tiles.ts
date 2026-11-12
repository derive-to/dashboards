import {
	type Calendar,
	composeTile,
	type DashOptions,
	type Doc,
	type Picks,
	type Principal,
	type TileAnswer,
	type TileLine,
	type TileRequest,
} from "@derive-dashboards/core";
import { EngineError } from "@derive-dashboards/core/engine";
import { execute } from "./execute";
import { HttpError } from "./http";

export type Ctx = {
	options: DashOptions;
	request: Request;
	principal: Principal;
	dashboardId: string;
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
	const result = await execute({
		options: ctx.options,
		request: ctx.request,
		principal: ctx.principal,
		now: ctx.now,
		calendar: calendarOf(ctx.options, ctx.doc),
		query: composed.query,
		lock: composed.lock,
		coverage: composed.coverage,
		dashboardId: ctx.dashboardId,
	});
	return { widgetId: tile.widgetId, ...result };
}

type Settled = { i: number; line: TileLine } | { i: number; failure: unknown };

async function settle(ctx: Ctx, tile: TileRequest, i: number): Promise<Settled> {
	try {
		return { i, line: { i, ok: true, result: await runTile(ctx, tile) } };
	} catch (error) {
		if (!(error instanceof EngineError || error instanceof HttpError)) return { i, failure: error };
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
