import {
	canonical,
	type Doc,
	type Picks,
	type Tab,
	type TileResult,
} from "@derive-to/dashboards-core";
import { createContext, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { type DashboardRead, useDashboards } from "./context";
import { modeOf } from "./local-mode";
import { createLocalTiles } from "./local-tiles";
import { watchBoard } from "./near-tiles";
import { type TileSource, tileKeys } from "./tile-keys";
import type { TilePriority } from "./tile-priority";
import { asksNothing, type Companions, companionsFor } from "./tile-queries";
import { createTileQueue } from "./tile-queue";
import { createTileStore, RETRY, type Stale } from "./tile-store";

export type { TileSource } from "./tile-keys";

const NO_KEYS: ReadonlyMap<string, string> = new Map();

/**
 * The widgets whose answer shown is not the one for the filters picked now, and why: the viewer
 * is signed out, or the request failed and is asked again. A tile reads it here, so the
 * dashboard's grid passes nothing new down to it.
 */
export const NotUpdatedContext = createContext<ReadonlyMap<string, Stale>>(new Map());

/**
 * Whether no tile shown is up to date: the dashboard then says so once, and each tile's own note
 * is only for a screen reader, whose marks point at it.
 */
export const NoneUpdatedContext = createContext(false);

/** The zone the dashboard's dates are read in, for what a tile draws without an answer of its own. */
export const BoardZoneContext = createContext<string | undefined>(undefined);

/**
 * Whether the board draws its own header, whose title is the page's heading above the tiles. A
 * host that leaves it out heads the page itself (an `h1`), so a tile's title is the next level.
 */
export const BoardHeadedContext = createContext(true);

/** No tile is stale: one map for every render. */
const NOTHING_STALE: ReadonlyMap<string, Stale> = new Map();

/**
 * The same map as the render before while it holds the same widgets for the same reasons, so a
 * tile that reads it draws again only when what it says changes, not each time the board draws.
 */
function useSameStale(stale: ReadonlyMap<string, Stale>): ReadonlyMap<string, Stale> {
	const held = useRef({ text: "", stale: NOTHING_STALE });
	const text = [...stale]
		.map(([id, why]) => `${id}\u0000${why}`)
		.toSorted()
		.join("\u0001");
	if (held.current.text !== text)
		held.current = { text, stale: stale.size === 0 ? NOTHING_STALE : stale };
	return held.current.stale;
}

function matchesServedVersion(
	source: TileSource,
	read: DashboardRead | undefined,
	dashboardId: string,
) {
	return (
		source !== undefined &&
		"version" in source &&
		(read === undefined || (source.version === read.version && read.id === dashboardId))
	);
}

/**
 * The answers read on the server for the tiles first shown, each under its key: only for the
 * live dashboard, which is what they were read for.
 */
function servedFor(
	keys: ReadonlyMap<string, string>,
	served: readonly TileResult[] | undefined,
	read: DashboardRead | undefined,
	view: { source: TileSource; picks: Picks; tab: Tab; first: Tab | undefined; dashboardId: string },
): (readonly [string, string, TileResult])[] {
	const first = read?.document.tabs[0] ?? view.first;
	if (
		served === undefined ||
		!matchesServedVersion(view.source, read, view.dashboardId) ||
		first === undefined ||
		view.tab.id !== first.id ||
		Object.keys(view.picks).length > 0
	)
		return [];
	const onFirstTab = new Set(first.layout.map((item) => item.widget));
	return served.flatMap((answer) => {
		const key = keys.get(answer.widgetId);
		return key === undefined || !onFirstTab.has(answer.widgetId)
			? []
			: [[answer.widgetId, key, answer] as const];
	});
}

/**
 * Each widget's answer to show, which are still on their way (and of those, which a stream asks
 * for now: only they show they are at work), which of them have nothing for these picks to show
 * meanwhile (`waiting`), and which are not updated.
 */
function collect(
	{ keys, companions }: { keys: ReadonlyMap<string, string>; companions: Companions },
	store: ReturnType<typeof createTileStore>,
	source: string,
	asking: (key: string) => boolean,
) {
	const results = new Map<string, TileResult>();
	const pending = new Set<string>();
	const asked = new Set<string>();
	const waiting = new Set<string>();
	const notUpdated = new Map<string, Stale>();
	let updating = false;
	for (const [widgetId, key] of keys) {
		const names = companions.get(widgetId)?.others;
		const shown = store.shown(widgetId, key, source, names);
		if (shown !== undefined) results.set(widgetId, shown);
		if (!store.answered(key)) {
			pending.add(widgetId);
			if (!store.isOwn(key)) waiting.add(widgetId);
			if (asking(key)) asked.add(widgetId);
			if (shown !== undefined && !("error" in shown)) updating = true;
		}
		const stale = store.stale(widgetId, key, names);
		if (stale !== undefined) notUpdated.set(widgetId, stale);
	}
	return { results, pending, asked, waiting, notUpdated, updating };
}

/**
 * Tiles whose request got no answer ask again when the browser is back online, when the window
 * is focused, on a tile's Try again, and every 15 seconds while any failure may heal by waiting.
 * The timer asks again only for those: a sign-in layer's refusal waits for the viewer to come
 * back, signed in again, however many other tiles the timer asks for.
 */
function useRetry(store: ReturnType<typeof createTileStore>, again: () => void) {
	const latest = useRef(again);
	latest.current = again;
	useEffect(() => {
		const retry = () => {
			if (!store.hasFailed()) return;
			store.forgetFailed();
			latest.current();
		};
		const tick = () => {
			if (store.forgetHealing()) latest.current();
		};
		const events = ["online", "focus", RETRY];
		for (const name of events) globalThis.addEventListener(name, retry);
		const timer = setInterval(tick, 15_000);
		return () => {
			for (const name of events) globalThis.removeEventListener(name, retry);
			clearInterval(timer);
		};
	}, [store]);
}

/**
 * Whether the tiles below the screen are read ahead now: not beside a drill, whose own request
 * needs the server, nor where the server turned tiles away; and once in each view, so a refresh
 * reads again only what is near the screen, and a tile below when a scroll nears it.
 */
function useReadsAhead(view: string, refreshKey: unknown, free: () => boolean) {
	const started = useRef({ view, refreshKey });
	if (started.current.view !== view) started.current = { view, refreshKey };
	return () => Object.is(started.current.refreshKey, refreshKey) && free();
}

/** Whether tiles can wait to be neared: on a board, in a browser that says when one is. */
const canDefer = (asked: boolean, root: TilePriority["root"]) =>
	asked && root !== undefined && typeof IntersectionObserver !== "undefined";

/** Whether tiles show earlier answers and none is up to date: a tile that never answered has none to be. */
const noneOf = (results: ReadonlyMap<string, TileResult>, stale: ReadonlyMap<string, Stale>) =>
	stale.size > 0 && [...results].every(([id, result]) => stale.has(id) || "error" in result);

/** Once per set of wanted answers: a version conflict means the document shown is behind. */
function useStaleCheck(
	results: ReadonlyMap<string, TileResult>,
	signature: string,
	onStale: (() => void) | undefined,
) {
	const stale = [...results.values()].some(
		(r) => "error" in r && r.error.code === "VERSION_CONFLICT",
	);
	const told = useRef<string | undefined>(undefined);
	useEffect(() => {
		if (!stale || told.current === signature) return;
		told.current = signature;
		onStale?.();
	}, [stale, signature, onStale]);
}

/**
 * The answers for one tab's tiles under the current picks, filled in as each tile finishes and
 * drawn at most once a frame. Each tile is asked for again only when what its answer depends on
 * changes (`tileKeys`): moving, resizing or renaming a tile, or editing another, asks for
 * nothing. While a tile's new answer loads, it keeps its last one.
 */
export function useTiles(
	a: {
		dashboardId: string;
		doc: Doc | undefined;
		tab: Tab | undefined;
		picks: Picks;
		source: TileSource;
		refreshKey?: string | number | undefined;
		/** Called when a tile was refused because the dashboard moved on to a newer version. */
		onStale?: () => void;
		/** The document is the one read under the last context: its tiles wait for this one's. */
		hold?: boolean;
		/** The server reads a tab's tiles in one request of two parts (`tilesAfter`). */
		inTwoParts?: boolean;
	} & TilePriority,
) {
	const { client, reads, contextKey, memory } = useDashboards();
	const { served, servedDashboards, renderers, local, deferTiles } = useDashboards();
	const { dashboardId, doc, tab, picks } = a;
	const sourceText = canonical([dashboardId, a.source ?? null, contextKey]);
	const companions = useMemo(() => companionsFor(doc, tab, renderers), [doc, tab, renderers]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the source is read by its text, so an equal one made again is the same.
	const keys = useMemo(
		() =>
			doc === undefined || tab === undefined
				? NO_KEYS
				: tileKeys({
						dashboardId,
						doc,
						tab,
						picks,
						source: a.source,
						refreshKey: a.refreshKey,
						contextKey,
						companions,
						asksNothing: (widget) => asksNothing(renderers[widget.kind], widget),
					}),
		[dashboardId, doc, tab, picks, sourceText, renderers, companions, a.refreshKey, contextKey],
	);
	const [revision, redraw] = useReducer((n: number) => n + 1, 0);
	// The provider's memory as it is now: another way of answering (`local`) starts a new one.
	const memoryNow = useRef(memory);
	memoryNow.current = memory;
	const [store] = useState(() =>
		createTileStore(redraw, {
			get: (key) => memoryNow.current?.get(key),
			put: (key, result) => memoryNow.current?.put(key, result),
			clear: () => memoryNow.current?.clear(),
		}),
	);
	// Answers read on the server are taken once, for the first tiles there are keys for, as
	// they are drawn: on the server, which runs no effect, and in the browser over its HTML.
	if (doc !== undefined && tab !== undefined)
		store.seed(
			() =>
				servedFor(
					keys,
					served?.[dashboardId]?.filter((result) => !companions.has(result.widgetId)),
					servedDashboards?.[dashboardId],
					{
						source: a.source,
						picks,
						tab,
						first: doc.tabs[0],
						dashboardId,
					},
				),
			sourceText,
		);
	// The queue asks through the provider's client as it is now, so a new context is asked under.
	const current = useRef({ client, reads });
	current.current = { client, reads };
	// The provider's `local` as it is now: turned on, off, or told to check, without a remount.
	const localNow = useRef(local);
	localNow.current = local;
	const [queue] = useState(() =>
		createTileQueue(
			store,
			() => current.current.reads,
			createLocalTiles(
				() => current.current.client,
				() => localNow.current ?? {},
			),
			redraw,
		),
	);
	const latest = useRef(a);
	latest.current = a;
	const { root, linkedWidget, leadWidget } = a;
	const defer = canDefer(deferTiles, root);
	const priority = () => latest.current;
	const signature = useMemo(() => [...keys.values()].toSorted().join("\u0000"), [keys]);
	// The tiles a board that defers the rest asks for in this view. One a scroll leaves behind
	// stays asked for; a new view, a refresh too, starts from the tiles on screen again.
	// biome-ignore lint/correctness/useExhaustiveDependencies: another set of answers wanted is another view.
	const admitted = useMemo(() => new Set<string>(), [signature, sourceText]);
	const again = () => {
		const wanted = defer ? new Map([...keys].filter(([id]) => admitted.has(id))) : keys;
		const shown =
			doc === undefined || local === undefined || keys.size === companions.size
				? {}
				: {
						local: {
							dashboardId,
							doc,
							widgets: [...wanted.keys()].filter((id) => !companions.has(id)),
							picks,
							source: a.source,
							refreshKey: a.refreshKey,
						},
					};
		const body = { dashboardId, picks, ...a.source };
		const asks = { body, priority, inTwoParts: a.inTwoParts === true, source: sourceText };
		queue.update({ keys: wanted, companions, ...asks, ...shown });
	};
	const readsAhead = useReadsAhead(
		canonical([sourceText, picks, tab?.id ?? null]),
		a.refreshKey,
		() => linkedWidget === undefined && !store.hasFailed(),
	);
	const hold = a.hold === true;
	// Local answers turned on, off, or told to check: the tiles are asked for again under it.
	const mode = modeOf(local);
	const modeWas = useRef(mode);
	// biome-ignore lint/correctness/useExhaustiveDependencies: equal tile keys identify the same demand.
	useEffect(() => {
		// Under another mode every tile is asked for anew: checking checks the tiles already drawn.
		if (modeWas.current !== mode) store.clear();
		modeWas.current = mode;
		if (hold) return;
		const board = root?.current;
		const known =
			defer && board ? [linkedWidget, leadWidget, ...reads.reading(dashboardId)] : [...keys.keys()];
		for (const id of known) if (id !== undefined && keys.has(id)) admitted.add(id);
		const stop = board
			? watchBoard(
					{ root: board, keys, admitted },
					{ defer, readsAhead, onMore: again, onRest: queue.rank },
				)
			: undefined;
		again();
		return stop;
	}, [admitted, queue, hold, mode, defer, linkedWidget, leadWidget]);
	useEffect(
		() => () => {
			queue.stop();
		},
		[queue],
	);
	const held = useRef(hold);
	held.current = hold;
	// A retry waits for the dashboard read under the context too.
	useRetry(store, () => {
		if (!held.current) again();
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: a frame commit advances the store revision.
	const { results, pending, asked, waiting, notUpdated, updating } = useMemo(
		() => collect({ keys, companions }, store, sourceText, queue.asking),
		[keys, store, revision, sourceText, queue, companions],
	);
	const refresh = useRef({ key: a.refreshKey, signature: "" });
	const changed = !Object.is(a.refreshKey, refresh.current.key);
	const refreshing = updating && (changed || refresh.current.signature === signature);
	useEffect(() => {
		if (changed || pending.size === 0)
			refresh.current = { key: a.refreshKey, signature: pending.size > 0 ? signature : "" };
	}, [changed, a.refreshKey, pending.size, signature]);
	const sameNotUpdated = useSameStale(notUpdated);
	useStaleCheck(results, signature, a.onStale);
	/** A sign-in layer turned away some tile's request: the viewer's session may have ended. */
	return {
		results,
		pending,
		asked,
		waiting,
		updating: refreshing,
		notUpdated: sameNotUpdated,
		noneUpdated: noneOf(results, sameNotUpdated),
		signedOut: store.signedOut(),
		denial: store.denial(),
		drillRevision: `${sourceText}:${String(store.drillRevision())}`,
		drillRefused: store.drillRefused,
		/** Asks the server for a tile answered here, so a click on it can drill. */
		serve: queue.serve,
	};
}
