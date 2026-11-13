import {
	composeTile,
	type Doc,
	type Picks,
	type Principal,
	type TileAnswer,
	type TileLine,
	type TileRequest,
} from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";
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

/** How many jobs of one request run at once: `query.concurrency`, default 6. */
export function concurrencyOf(rt: Runtime): number {
	const wanted = rt.options.query?.concurrency ?? 6;
	return Number.isInteger(wanted) && wanted >= 1 ? wanted : 6;
}

/**
 * Runs the jobs, at most `width` at once (each next one starts as one finishes), and yields
 * each answer as it finishes, as an NDJSON line, then `{ done: true }`. A refused job is a line
 * with its error and the others still answer. A reader that stops reading starts no more jobs.
 */
export async function* streamLines<T>(
	jobs: readonly (() => Promise<T>)[],
	width: number,
): AsyncGenerator<{ i: number; ok: true; result: T } | Exclude<TileLine, { ok: true }>> {
	const running = new Map<number, Promise<Settled<T>>>();
	let started = 0;
	const fill = () => {
		for (; started < jobs.length && running.size < width; started++) {
			const job = jobs[started];
			if (job !== undefined) running.set(started, settle(started, job));
		}
	};
	fill();
	while (running.size > 0) {
		// The running jobs are already running; this waits for whichever finishes next.
		// oxlint-disable-next-line eslint/no-await-in-loop
		const settled = await Promise.race(running.values());
		running.delete(settled.i);
		fill();
		if ("failure" in settled) throw settled.failure;
		yield "error" in settled
			? { i: settled.i, ok: false, error: settled.error }
			: { i: settled.i, ok: true, result: settled.value };
	}
	yield { done: true };
}

/** Each tile by reference, streamed as it finishes. */
export function streamTiles(ctx: Ctx, tiles: readonly TileRequest[]) {
	return streamLines(
		tiles.map((tile) => () => runTile(ctx, tile)),
		concurrencyOf(ctx.rt),
	);
}
