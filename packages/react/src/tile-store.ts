import type { TileResult, TilesRequest } from "@derive-to/dashboards-core";
import { type DashboardsClient, DashboardsError } from "./client";

/** A request with no answer: the server unreachable, or failing (5xx). Both heal on a retry. */
export const FAILED: ReadonlySet<string> = new Set(["TILES_FAILED", "TILES_SERVER"]);
/** The event that asks again for every tile with no answer: a tile's Try again. */
export const RETRY = "dd-tiles-retry";

/** Runs `run` on the next animation frame (or soon, where there are none); returns its cancel. */
function nextFrame(run: () => void): () => void {
	if (typeof globalThis.requestAnimationFrame === "function") {
		const id = globalThis.requestAnimationFrame(run);
		return () => {
			globalThis.cancelAnimationFrame(id);
		};
	}
	const id = setTimeout(run, 16);
	return () => {
		clearTimeout(id);
	};
}

/**
 * Tile answers by key, and each widget's last answer. Answers that arrive are held and drawn
 * together at most once per animation frame, however many lines the stream sends in it.
 */
export function createTileStore(onDraw: () => void) {
	const answers = new Map<string, TileResult>();
	const last = new Map<string, TileResult>();
	// A request that never reached the server (offline) is not an answer: it is kept apart, the
	// tile keeps its last answer meanwhile, and `retry` asks again.
	const failed = new Map<string, TileResult>();
	const queued = new Map<string, { widgetId: string; result: TileResult }>();
	let cancel: (() => void) | undefined;
	let seeded = false;
	const draw = () => {
		cancel = undefined;
		for (const [key, { widgetId, result }] of queued) {
			if ("error" in result && FAILED.has(result.error.code)) {
				failed.set(key, result);
				continue;
			}
			failed.delete(key);
			answers.set(key, result);
			last.set(widgetId, result);
		}
		queued.clear();
		onDraw();
	};
	return {
		/** The answer for a key, or else the last one the widget had, while its new one loads. */
		shown: (widgetId: string, key: string) =>
			answers.get(key) ?? last.get(widgetId) ?? failed.get(key),
		answered: (key: string) => answers.has(key) || failed.has(key),
		put: (widgetId: string, key: string, result: TileResult) => {
			queued.set(key, { widgetId, result });
			cancel ??= nextFrame(draw);
		},
		has: (key: string) => answers.has(key) || queued.has(key) || failed.has(key),
		/**
		 * Holds answers already read (on the server) as answered, once: a store takes them only
		 * before it has asked for anything, for the tiles it first shows.
		 */
		seed: (given: readonly (readonly [string, string, TileResult])[]) => {
			if (seeded) return;
			seeded = true;
			for (const [widgetId, key, result] of given) {
				answers.set(key, result);
				last.set(widgetId, result);
			}
		},
		/** Whether any tile's request never reached the server. */
		hasFailed: () => failed.size > 0,
		/** Forgets the requests that never arrived, so the next refresh asks for them again. */
		retry: () => {
			failed.clear();
		},
		/** Forgets answers no tile wants any more; each widget's last answer stays to show. */
		keepOnly: (wanted: ReadonlySet<string>) => {
			for (const key of answers.keys()) if (!wanted.has(key)) answers.delete(key);
		},
		stop: () => {
			cancel?.();
			cancel = undefined;
			queued.clear();
		},
	};
}

export type TileStore = ReturnType<typeof createTileStore>;

/** One request for some tiles: the keys it answers, and how to stop it. */
export type Flight = { keys: ReadonlySet<string>; controller: AbortController };

const failed = (widgetId: string, error: unknown): TileResult => ({
	widgetId,
	error: {
		code: error instanceof DashboardsError && error.status >= 500 ? "TILES_SERVER" : "TILES_FAILED",
		message: error instanceof Error ? error.message : String(error),
	},
});

/**
 * Asks for the tiles in `wanted` (widget id and key) in one streamed request, and puts each
 * answer in the store under its key as it comes. A failed stream answers each tile it had not
 * yet answered with the failure; a stopped one answers nothing.
 */
export function launch(a: {
	client: DashboardsClient;
	body: Omit<TilesRequest, "tiles">;
	wanted: readonly (readonly [string, string])[];
	store: TileStore;
	onEnd: (flight: Flight) => void;
}): Flight {
	const controller = new AbortController();
	const flight: Flight = { keys: new Set(a.wanted.map(([, key]) => key)), controller };
	const request = { ...a.body, tiles: a.wanted.map(([widgetId]) => ({ widgetId })) };
	const read = async () => {
		try {
			for await (const line of a.client.tiles(request, controller.signal)) {
				const entry = "done" in line ? undefined : a.wanted[line.i];
				if (entry === undefined || "done" in line) continue;
				const [widgetId, key] = entry;
				a.store.put(widgetId, key, line.ok ? line.result : { widgetId, error: line.error });
			}
		} catch (error) {
			const unanswered = controller.signal.aborted
				? []
				: a.wanted.filter(([, key]) => !a.store.has(key));
			for (const [widgetId, key] of unanswered) a.store.put(widgetId, key, failed(widgetId, error));
		} finally {
			a.onEnd(flight);
		}
	};
	void read();
	return flight;
}
