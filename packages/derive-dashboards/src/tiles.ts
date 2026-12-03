import {
	type ApiError,
	composeTile,
	type DashOptions,
	type Doc,
	type DrillOrigin,
	type Picks,
	type Principal,
	type TileAnswer,
	type TileLine,
	type TileRequest,
} from "@derive-to/dashboards-core";
import type { Asked } from "./authorize";
import { issueDrill } from "./drill-seal";
import { type Execution, execute, type Runtime, wire } from "./execute";
import { told } from "./refusal";
import { calendarOf } from "./request";
import { type SharedReads, sharedReads } from "./shared-reads";

/** What every tile of one request shares: the dashboard as pinned, the picks and one `now`. */
export type Ctx = {
	rt: Runtime;
	request: Request;
	principal: Principal;
	dashboardId: string;
	doc: Doc;
	picks: Picks;
	now: Date;
	sharedReads?: SharedReads;
	/** What the host has answered in this request: every tile of it asks about a member once. */
	asked: Asked;
	/** Which document the tiles read, as a drill names it; none for a merged preview, which does not drill. */
	document?: { version: number } | { draft: true } | "merged";
	/** The version read, when it is the published one, so a drill opened later can tell it moved. */
	version?: number;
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
		calendar: calendarOf(options, ctx.doc, ctx.request),
		query: composed.query,
		lock: composed.lock,
		coverage: composed.coverage,
		dashboardId: ctx.dashboardId,
		asked: ctx.asked,
		...(ctx.sharedReads === undefined ? {} : { sharedReads: ctx.sharedReads }),
	};
}

/** Where a drill into one of these tiles starts. */
function originOf(
	ctx: Ctx,
	tile: TileRequest,
	document: { version: number } | { draft: true } | undefined,
): DrillOrigin {
	return {
		kind: "dashboard",
		dashboardId: ctx.dashboardId,
		widgetId: tile.widgetId,
		...(tile.query === undefined ? {} : { query: tile.query }),
		picks: ctx.picks,
		...(document === undefined ? {} : { document }),
	};
}

/**
 * One tile by reference: composed from the document, planned under the viewer's access, run,
 * with what a click on each of its rows drills into.
 */
export async function runTile(ctx: Ctx, tile: TileRequest): Promise<TileAnswer> {
	const x = tileExecution(ctx, tile);
	const answer = await execute(x);
	const { document } = ctx;
	if (document === "merged") return { widgetId: tile.widgetId, ...wire(answer) };
	const scope = { rt: ctx.rt, principal: ctx.principal, origin: originOf(ctx, tile, document) };
	const version = document !== undefined && "version" in document ? document.version : ctx.version;
	const drill = await issueDrill(scope, answer, {
		query: x.query,
		request: ctx.request,
		series: ctx.doc.widgets[tile.widgetId]?.kind === "line",
		now: x.now,
		asked: x.asked,
		...(version === undefined ? {} : { version }),
	});
	return { widgetId: tile.widgetId, ...wire(answer), ...(drill === undefined ? {} : { drill }) };
}

/**
 * What a job that failed says on its line, by the one rule every failure is told by (`told`): a
 * refusal its own code and words, anything nobody expected `INTERNAL`, with the failure itself
 * sent to the host's `onError`.
 */
export const lineError =
	(options: Pick<DashOptions, "onError">, request: Request) =>
	(error: unknown): ApiError => {
		const { code, message } = told(options, error, request);
		return { code, message };
	};

type Settled<T> = { i: number; value: T } | { i: number; error: ApiError };

async function settle<T>(
	i: number,
	run: () => Promise<T>,
	said: (error: unknown) => ApiError,
): Promise<Settled<T>> {
	try {
		return { i, value: await run() };
	} catch (error) {
		return { i, error: said(error) };
	}
}

/** How many jobs of one request run at once: `query.concurrency`, default 6. */
export function concurrencyOf(rt: Runtime): number {
	const wanted = rt.options.query?.concurrency ?? 6;
	return Number.isInteger(wanted) && wanted >= 1 ? wanted : 6;
}

/**
 * Runs the jobs, at most `width` at once (each next one starts as one finishes), and yields
 * each answer as it finishes, as an NDJSON line, then `{ done: true }`. A job that fails,
 * refused or for a reason nobody expected, is a line with its error as `said` words it, and the
 * others still answer: no job ends the stream. A reader that stops reading starts no more jobs.
 */
export async function* streamLines<T>(
	jobs: readonly (() => Promise<T>)[],
	width: number,
	said: (error: unknown) => ApiError,
): AsyncGenerator<{ i: number; ok: true; result: T } | Exclude<TileLine, { ok: true }>> {
	const running = new Map<number, Promise<Settled<T>>>();
	let started = 0;
	const fill = () => {
		for (; started < jobs.length && running.size < width; started++) {
			const job = jobs[started];
			if (job !== undefined) running.set(started, settle(started, job, said));
		}
	};
	fill();
	while (running.size > 0) {
		// The running jobs are already running; this waits for whichever finishes next.
		// oxlint-disable-next-line eslint/no-await-in-loop
		const settled = await Promise.race(running.values());
		running.delete(settled.i);
		fill();
		yield "error" in settled
			? { i: settled.i, ok: false, error: settled.error }
			: { i: settled.i, ok: true, result: settled.value };
	}
	yield { done: true };
}

/** Each tile by reference, streamed as it finishes. */
export function streamTiles(ctx: Ctx, tiles: readonly TileRequest[]) {
	const query = ctx.rt.options.query;
	const batch = (query?.shareReads?.length ?? 0) > 0 ? { ...ctx, sharedReads: sharedReads() } : ctx;
	return streamLines(
		tiles.map((tile) => () => runTile(batch, tile)),
		concurrencyOf(ctx.rt),
		lineError(ctx.rt.options, ctx.request),
	);
}
