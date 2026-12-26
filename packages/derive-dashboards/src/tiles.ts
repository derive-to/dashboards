import {
	type ApiError,
	composeTile,
	type DashOptions,
	type Doc,
	type DrillOrigin,
	type Picks,
	type Principal,
	sharedDisplay,
	type TileAnswer,
	type TileLine,
	type TileRequest,
} from "@derive-to/dashboards-core";
import { issueDrill } from "./drill-seal";
import { type Execution, execute, type Runtime, wire } from "./execute";
import { type ReadBatch, readBatch } from "./read-batch";
import { told } from "./refusal";
import { calendarOf } from "./request";
import { type SharedReads, sharedReads } from "./shared-reads";
import { startNow } from "./tile-stages";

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
	/** The request's read batch (`streamTiles` makes it). */
	batch?: ReadBatch;
	/** Which document the tiles read, as a drill names it; none for a merged preview, which does not drill. */
	document?: { version: number } | { draft: true } | "merged";
	/** The version read, when it is the published one, so a drill opened later can tell it moved. */
	version?: number;
};

const shownBy = (ctx: Ctx, tile: TileRequest) =>
	sharedDisplay(ctx.doc.widgets[tile.widgetId]?.display);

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
	// A widget may count its days in a zone of its own. It is read here, before any range is, so
	// the provider, the receipt and a drill all mean the same days.
	const calendar = calendarOf(options, ctx.doc, ctx.request);
	const timezone = shownBy(ctx, tile).calendarTimezone;
	return {
		rt: ctx.rt,
		request: ctx.request,
		principal: ctx.principal,
		now: ctx.now,
		calendar: timezone === undefined ? calendar : { ...calendar, timezone },
		query: composed.query,
		lock: composed.lock,
		coverage: composed.coverage,
		written: composed.written,
		dashboardId: ctx.dashboardId,
		...(ctx.sharedReads === undefined ? {} : { sharedReads: ctx.sharedReads }),
		...(ctx.batch === undefined ? {} : { batch: ctx.batch }),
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
 * One tile by reference, with the answers of the queries its widget draws beside "main"
 * (`display.compareQueries`), each read under the same access and drilled on its own.
 */
export async function runTile(ctx: Ctx, tile: TileRequest): Promise<TileAnswer> {
	const names = tile.query === undefined ? (shownBy(ctx, tile).compareQueries ?? []) : [];
	if (names.length === 0) return runQuery(ctx, tile);
	const [main, ...answers] = await Promise.all([
		runQuery(ctx, tile),
		...names.map(async (query) => ({ query, answer: await runQuery(ctx, { ...tile, query }) })),
	]);
	return { ...main, comparisonSeries: answers };
}

/**
 * One query of a tile: composed from the document, planned under the viewer's access, run,
 * with what a click on each of its rows drills into.
 */
async function runQuery(ctx: Ctx, tile: TileRequest): Promise<TileAnswer> {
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
	(options: Pick<DashOptions, "onError">, request: Request, batch?: ReadBatch) =>
	(error: unknown): ApiError => {
		const { code, message } = told(options, error, request, batch?.signal);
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

/** A request's read batch, waiting `query.batchWaitMs` (default 10) for reads to send together. */
export const batchOf = (rt: Runtime, request: Request) =>
	readBatch(request, rt.options.query?.batchWaitMs ?? 10);

type Line<T> = { i: number; ok: true; result: T } | Exclude<TileLine, { ok: true }>;

/** Lines a reader may cancel: `cancel` stops the request's reads at once (`ndjson` calls it). */
export type CancellableLines<T> = AsyncGenerator<Line<T>> & { cancel?: () => void };

/**
 * Runs the jobs, at most `width` at once (each next one starts as one finishes; with `first`, in
 * two parts, `startNow`), and yields each answer as it finishes, as an NDJSON line, then
 * `{ done: true }`. A job that fails, refused or for a reason nobody expected, is a line with its
 * error as `said` words it, and the others still answer: no job ends the stream. A reader that
 * stops reading starts no more jobs.
 * With `batch`: no job starts once it is cancelled, it is closed before `{ done: true }` (what is
 * queued is sent, later reads go straight to their provider), and a reader that stops before the
 * end cancels it; `cancel` cancels it at once, even while a line is awaited.
 */
export function streamLines<T>(
	jobs: readonly (() => Promise<T>)[],
	{ width, first = jobs.length }: { width: number; first?: number },
	said: (error: unknown) => ApiError,
	batch?: ReadBatch,
): CancellableLines<T> {
	const lines = runLines(jobs, { width, first }, said, batch);
	return batch === undefined
		? lines
		: Object.assign(lines, {
				cancel: () => {
					batch.cancel();
				},
			});
}

async function* runLines<T>(
	jobs: readonly (() => Promise<T>)[],
	{ width, first }: { width: number; first: number },
	said: (error: unknown) => ApiError,
	batch: ReadBatch | undefined,
): AsyncGenerator<Line<T>> {
	const running = new Map<number, Promise<Settled<T>>>();
	let started = 0;
	const fill = () => {
		// A cancelled stream starts nothing more, though a line was awaited when it was cancelled.
		if (batch?.signal.aborted === true) return;
		const at = { first, jobs: jobs.length, width };
		for (
			let more = startNow({ ...at, started, running: running.size });
			more > 0;
			more = startNow({ ...at, started, running: running.size })
		)
			for (const job of jobs.slice(started, started + more)) {
				running.set(started, settle(started, job, said));
				started++;
			}
	};
	try {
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
		batch?.close();
		yield { done: true };
	} finally {
		// A reader that stopped before the end; nothing once the batch is closed.
		batch?.cancel();
	}
}

/** Each tile by reference, streamed as it finishes: `tiles` first, then `after` (`startNow`). */
export function streamTiles(
	ctx: Ctx,
	{ tiles, after = [] }: { tiles: readonly TileRequest[]; after?: readonly TileRequest[] },
) {
	const query = ctx.rt.options.query;
	const shared = (query?.shareReads?.length ?? 0) > 0 ? { sharedReads: sharedReads() } : {};
	const batch = batchOf(ctx.rt, ctx.request);
	const each = { ...ctx, ...shared, batch };
	return streamLines(
		[...tiles, ...after].map((tile) => () => runTile(each, tile)),
		{ width: concurrencyOf(ctx.rt), first: tiles.length },
		lineError(ctx.rt.options, ctx.request, batch),
		batch,
	);
}
