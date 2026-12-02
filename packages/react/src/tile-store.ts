import type { TileResult, TilesRequest } from "@derive-to/dashboards-core";
import { type DashboardsClient, DashboardsError } from "./client";
import { forSetup, signedOut, tellSetup } from "./failure-words";

/** The tile error of a request a sign-in layer turned away. */
const SIGNED_OUT = "TILES_SIGNED_OUT";

/**
 * A request with no answer: the server unreachable or failing (5xx), which heal on a retry, or a
 * sign-in layer turning the viewer away, which heals once they sign in again.
 */
export const FAILED: ReadonlySet<string> = new Set(["TILES_FAILED", "TILES_SERVER", SIGNED_OUT]);
/** Whether a tile's answer is a sign-in layer turning its request away. */
const turnedAwayTile = (result: TileResult | undefined) =>
	result !== undefined && "error" in result && result.error.code === SIGNED_OUT;
/** Whether any of a map's values is one `test` holds for, without copying them out. */
function some<T>(map: ReadonlyMap<string, T>, test: (value: T) => boolean): boolean {
	for (const value of map.values()) if (test(value)) return true;
	return false;
}

/** Why a tile still shows an earlier answer: the viewer is signed out, or its request failed. */
export type Stale = "signedOut" | "failed";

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
	// Why a key has no answer yet, from its first failed request until an answer for it is in.
	// It outlives `failed`, which is forgotten so the key is asked again: while the new request
	// is on its way the tile still shows an earlier answer, and still has to say so.
	const unanswered = new Map<string, Stale>();
	const queued = new Map<string, { widgetId: string; result: TileResult }>();
	let cancel: (() => void) | undefined;
	let seeded = false;
	let wanted: ReadonlySet<string> | undefined;
	const draw = () => {
		cancel = undefined;
		for (const [key, { widgetId, result }] of queued) {
			if ("error" in result && FAILED.has(result.error.code)) {
				failed.set(key, result);
				unanswered.set(key, turnedAwayTile(result) ? "signedOut" : "failed");
				continue;
			}
			failed.delete(key);
			unanswered.delete(key);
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
			if (wanted !== undefined && !wanted.has(key)) return;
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
		/** Whether any tile's request got no answer. */
		hasFailed: () => failed.size > 0,
		/** Whether a sign-in layer turned away some tile's request: the viewer's session may have ended. */
		signedOut: () => some(failed, turnedAwayTile),
		/**
		 * Why the answer a widget shows is not the one for its key, when it is not: a request for
		 * this key got no answer, and the widget still shows the answer to an earlier one. The
		 * viewer is signed out, or the request never arrived or the server failed it (`failed`),
		 * which the next try may mend. It holds until an answer for the key is in, through every
		 * try: a try that has answered other tiles has not answered this one.
		 */
		stale: (widgetId: string, key: string): Stale | undefined =>
			answers.has(key) || !last.has(widgetId) ? undefined : unanswered.get(key),
		/**
		 * Forgets every request that got no answer, so the next refresh asks for them all again:
		 * when the viewer comes back (focus, online) or presses Try again, a sign-in layer's
		 * refusal too, since they may have signed in again meanwhile.
		 */
		forgetFailed: () => {
			failed.clear();
			// Each is asked again now, a signed-out one too: until its answer is in, it is trying.
			for (const key of unanswered.keys()) unanswered.set(key, "failed");
		},
		/**
		 * Forgets only the requests that waiting may answer (the network, a server's failure), for
		 * the timer: a sign-in layer's refusal stays until the viewer comes back, so its tiles are
		 * not asked again and the page keeps saying the session may have ended. True when it
		 * forgot any.
		 */
		forgetHealing: () => {
			let forgot = false;
			for (const [key, result] of failed)
				if (!turnedAwayTile(result)) {
					failed.delete(key);
					forgot = true;
				}
			return forgot;
		},
		/** Forgets answers no tile wants any more; each widget's last answer stays to show. */
		keepOnly: (keys: ReadonlySet<string>) => {
			wanted = keys;
			for (const key of queued.keys()) if (!keys.has(key)) queued.delete(key);
			for (const key of failed.keys()) if (!keys.has(key)) failed.delete(key);
			for (const key of answers.keys()) if (!wanted.has(key)) answers.delete(key);
			for (const key of unanswered.keys()) if (!wanted.has(key)) unanswered.delete(key);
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

/** Which way a request for tiles failed: the viewer signed out, a server's failure, or never arriving. */
function failureCode(error: unknown): string {
	if (signedOut(error)) return SIGNED_OUT;
	return error instanceof DashboardsError && error.status >= 500 ? "TILES_SERVER" : "TILES_FAILED";
}

/**
 * A tile's answer for a request that failed. What the client says when no handler answered is
 * for whoever set the page up: it goes to the console, as for every other request.
 */
function failedTile(widgetId: string, error: unknown): TileResult {
	if (error instanceof DashboardsError && forSetup(error)) tellSetup(error.message);
	return {
		widgetId,
		error: {
			code: failureCode(error),
			message: error instanceof Error ? error.message : String(error),
		},
	};
}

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
				if (controller.signal.aborted || entry === undefined || "done" in line) continue;
				const [widgetId, key] = entry;
				a.store.put(widgetId, key, line.ok ? line.result : { widgetId, error: line.error });
			}
		} catch (error) {
			const unanswered = controller.signal.aborted
				? []
				: a.wanted.filter(([, key]) => !a.store.has(key));
			for (const [widgetId, key] of unanswered)
				a.store.put(widgetId, key, failedTile(widgetId, error));
		} finally {
			a.onEnd(flight);
		}
	};
	void read();
	return flight;
}
