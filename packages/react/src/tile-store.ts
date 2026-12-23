import type { TileResult } from "@derive-to/dashboards-core";
import { type AnswerMemory, NO_MEMORY } from "./answer-memory";
import { answersOf, cutShort, isWaiting } from "./tile-queries";

/** The tile error of a request a sign-in layer turned away. */
export const SIGNED_OUT = "TILES_SIGNED_OUT";

/**
 * A request with no answer: the server unreachable or failing (5xx), which heal on a retry, or a
 * sign-in layer turning the viewer away, which heals once they sign in again.
 */
export const FAILED: ReadonlySet<string> = new Set([
	"TILES_FAILED",
	"TILES_SERVER",
	"TILES_BUSY",
	SIGNED_OUT,
]);
/** Whether a tile's answer is a sign-in layer turning its request away. */
const turnedAwayTile = (result: TileResult | undefined) =>
	result !== undefined && "error" in result && result.error.code === SIGNED_OUT;
/** Whether any of a map's values is one `test` holds for, without copying them out. */
function some<T>(map: ReadonlyMap<string, T>, test: (value: T) => boolean): boolean {
	for (const value of map.values()) if (test(value)) return true;
	return false;
}

function keepKeys<T>(map: Map<string, T>, keys: ReadonlySet<string>) {
	for (const key of map.keys()) if (!keys.has(key)) map.delete(key);
}

/** An authoritative refusal, or an answer with no readable data, retires this tile's drills. */
function closesDrill(result: TileResult | undefined): boolean {
	if (result === undefined) return false;
	return "error" in result ? !FAILED.has(result.error.code) : result.unreadable === true;
}

/** Whether a result is all a tile asked for, with none of its queries still out. */
const isWhole = (result: TileResult | undefined) =>
	result !== undefined && ("error" in result || !isWaiting(result));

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
 * together at most once per animation frame, however many lines the stream sends in it. What it
 * draws it also leaves in `memory`, which outlives it: a key with no answer yet shows the one
 * remembered for it, and is asked for all the same.
 */
export function createTileStore(onDraw: () => void, memory: AnswerMemory = NO_MEMORY) {
	const answers = new Map<string, TileResult>();
	const last = new Map<string, TileResult>();
	// A renderer can change while its widget stays mounted. Only keep an earlier
	// answer on screen when it has exactly the queries the renderer expects.
	const previous = (widgetId: string, names?: readonly string[]) => {
		const result = last.get(widgetId);
		if (result === undefined || "error" in result) return result;
		const group = answersOf(result);
		if (names === undefined) return group === undefined ? result : undefined;
		if (group === undefined || Object.keys(group).length !== names.length) return;
		return names.every((name) => Object.hasOwn(group, name)) ? result : undefined;
	};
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
	let source: string | undefined;
	let denied: string | undefined;
	let drillRevision = 0;
	let wanted: ReadonlySet<string> | undefined;
	const fail = (key: string, result: Extract<TileResult, { error: unknown }>) => {
		failed.set(key, result);
		unanswered.set(key, turnedAwayTile(result) ? "signedOut" : "failed");
		if (turnedAwayTile(result)) memory.clear();
		const drawn = answers.get(key);
		if (drawn !== undefined && !("error" in drawn) && isWaiting(drawn))
			answers.set(key, cutShort(drawn, result.error));
	};
	const draw = () => {
		cancel = undefined;
		for (const [key, { widgetId, result }] of queued) {
			if ("error" in result && FAILED.has(result.error.code)) {
				fail(key, result);
				continue;
			}
			failed.delete(key);
			unanswered.delete(key);
			if (closesDrill(result) && !closesDrill(last.get(widgetId))) drillRevision++;
			answers.set(key, result);
			last.set(widgetId, result);
			if (isWhole(result)) memory.put(key, result);
		}
		queued.clear();
		onDraw();
	};
	return {
		/** The answer for a key, else the one remembered for it, else the widget's last, while its new one loads. */
		shown: (widgetId: string, key: string, requestedSource = source, names?: readonly string[]) =>
			answers.get(key) ??
			memory.get(key) ??
			(requestedSource === source ? previous(widgetId, names) : undefined) ??
			failed.get(key),
		answered: (key: string) => answers.has(key) || failed.has(key),
		/** Whether what a key shows is an answer to it, this time's or a remembered one. */
		isOwn: (key: string) => answers.has(key) || memory.get(key) !== undefined,
		/** What a key's own request gave, drawn yet or not: none while it is asked for. */
		resultOf: (key: string) => queued.get(key)?.result ?? answers.get(key) ?? failed.get(key),
		put: (widgetId: string, key: string, result: TileResult) => {
			if (wanted !== undefined && !wanted.has(key)) return;
			queued.set(key, { widgetId, result });
			cancel ??= nextFrame(draw);
		},
		/** Whether nothing more is to be asked for a key: a tile drawn while a query is out still is. */
		has: (key: string) =>
			isWhole(answers.get(key)) || isWhole(queued.get(key)?.result) || failed.has(key),
		/**
		 * Holds answers already read (on the server) as answered, once: a store takes them only
		 * before it has asked for anything, for the tiles it first shows.
		 */
		seed: (given: () => readonly (readonly [string, string, TileResult])[], forSource?: string) => {
			if (seeded) return;
			seeded = true;
			source = forSource;
			for (const [widgetId, key, result] of given()) {
				answers.set(key, result);
				last.set(widgetId, result);
				memory.put(key, result);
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
		stale: (widgetId: string, key: string, names?: readonly string[]): Stale | undefined =>
			answers.has(key) || (previous(widgetId, names) === undefined && memory.get(key) === undefined)
				? undefined
				: unanswered.get(key),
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
		keepOnly: (keys: ReadonlySet<string>, nextSource = source) => {
			if (source !== nextSource) {
				source = nextSource;
				last.clear();
			}
			wanted = keys;
			keepKeys(queued, keys);
			keepKeys(failed, keys);
			keepKeys(answers, keys);
			keepKeys(unanswered, keys);
		},
		/** A refused board stays hidden until the handler admits a new batch. */
		deny: (message: string) => {
			denied = message;
			drillRevision++;
			onDraw();
		},
		admit: () => {
			denied = undefined;
		},
		denial: () => denied,
		drillRevision: () => drillRevision,
		drillRefused: (widgetId: string) => closesDrill(last.get(widgetId)),
		/** A dashboard-wide refusal invalidates previous values, including hidden tabs. */
		clear: () => {
			answers.clear();
			last.clear();
			failed.clear();
			unanswered.clear();
			queued.clear();
			memory.clear();
		},
		stop: () => {
			cancel?.();
			cancel = undefined;
			queued.clear();
		},
	};
}

export type TileStore = ReturnType<typeof createTileStore>;
