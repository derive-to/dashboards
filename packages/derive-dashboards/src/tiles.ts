import {
	composeTile,
	type Doc,
	type Picks,
	type Principal,
	type TileAnswer,
	type TileLine,
	type TileRequest,
} from "@derive-dashboards/core";
import { EngineError } from "@derive-dashboards/core/engine";
import { type Execution, execute, type Runtime } from "./execute";
import { HttpError } from "./http";
import { calendarOf } from "./request";

/** What every tile of one request shares: the dashboard as pinned, the picks and one `now`. */
export type Ctx = {
	rt: Runtime;
	request: Request;
	principal: Principal;
	dashboardId: string;
	doc: Doc;
	picks: Picks;
	now: Date;
};

/** One tile composed from the document by the written rules, ready to run. */
export function tileExecution(ctx: Ctx, tile: TileRequest): Execution {
	const { options } = ctx.rt;
	const composed = composeTile({
		model: options.model,
		doc: ctx.doc,
		widgetId: tile.widgetId,
		picks: ctx.picks,
		...(tile.query === undefined ? {} : { queryName: tile.query }),
		...(options.compose === undefined ? {} : { policy: options.compose }),
	});
	return {
		rt: ctx.rt,
		request: ctx.request,
		principal: ctx.principal,
		now: ctx.now,
		calendar: calendarOf(options, ctx.doc),
		query: composed.query,
		lock: composed.lock,
		coverage: composed.coverage,
		dashboardId: ctx.dashboardId,
	};
}

/** One tile by reference: composed from the document, planned under the viewer's access, run. */
export async function runTile(ctx: Ctx, tile: TileRequest): Promise<TileAnswer> {
	return { widgetId: tile.widgetId, ...(await execute(tileExecution(ctx, tile))) };
}

/** An error a client can act on, as a line; anything else ends the stream. */
function refusal(error: unknown): { code: string; message: string } | undefined {
	if (error instanceof EngineError || error instanceof HttpError)
		return { code: error.code, message: error.message };
	return undefined;
}

type Settled<T> =
	| { i: number; value: T }
	| { i: number; error: { code: string; message: string } }
	| { i: number; failure: unknown };

async function settle<T>(i: number, run: () => Promise<T>): Promise<Settled<T>> {
	try {
		return { i, value: await run() };
	} catch (error) {
		const refused = refusal(error);
		return refused === undefined ? { i, failure: error } : { i, error: refused };
	}
}

/**
 * Runs every job at once and yields each answer as it finishes, as an NDJSON line, then
 * `{ done: true }`. A refused job is a line with its error and the others still answer.
 */
export async function* streamLines<T>(
	jobs: readonly (() => Promise<T>)[],
): AsyncGenerator<{ i: number; ok: true; result: T } | Exclude<TileLine, { ok: true }>> {
	const pending = new Map(jobs.map((job, i) => [i, settle(i, job)]));
	while (pending.size > 0) {
		// Every job is already running; this waits for whichever finishes next.
		// oxlint-disable-next-line eslint/no-await-in-loop
		const settled = await Promise.race(pending.values());
		pending.delete(settled.i);
		if ("failure" in settled) throw settled.failure;
		yield "error" in settled
			? { i: settled.i, ok: false, error: settled.error }
			: { i: settled.i, ok: true, result: settled.value };
	}
	yield { done: true };
}

/** Each tile by reference, streamed as it finishes. */
export function streamTiles(ctx: Ctx, tiles: readonly TileRequest[]) {
	return streamLines(tiles.map((tile) => () => runTile(ctx, tile)));
}
