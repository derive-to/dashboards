import {
	canonical,
	type Doc,
	type Picks,
	type Tab,
	type TileResult,
	type TilesRequest,
} from "@derive-to/dashboards-core";
import {
	createContext,
	type RefObject,
	useEffect,
	useMemo,
	useReducer,
	useRef,
	useState,
} from "react";
import { useDashboards } from "./context";
import { type TileSource, tileKeys } from "./tile-keys";
import { prioritizeTiles } from "./tile-priority";
import { createTileStore, type Flight, launch, RETRY, type Stale } from "./tile-store";

export type { TileSource } from "./tile-keys";

const NO_KEYS: ReadonlyMap<string, string> = new Map();

type TileEntry = readonly [string, string];
type TilePriority = {
	root?: RefObject<HTMLDivElement | null>;
	linkedWidget?: string | undefined;
	leadWidget?: string | undefined;
};

/**
 * Stops the requests whose tiles no one wants any more, and asks, in one request, for the
 * wanted tiles that have no answer and none on its way. A request still answering a wanted
 * tile keeps going.
 */
function refresh(a: {
	keys: ReadonlyMap<string, string>;
	flights: Set<Flight>;
	store: ReturnType<typeof createTileStore>;
	order: (wanted: readonly TileEntry[]) => readonly TileEntry[];
	start: (wanted: readonly (readonly [string, string])[]) => Flight;
}) {
	const wanted = new Set(a.keys.values());
	a.store.keepOnly(wanted);
	for (const flight of a.flights)
		if (![...flight.keys].some((key) => wanted.has(key))) {
			flight.controller.abort();
			a.flights.delete(flight);
		}
	const flying = new Set([...a.flights].flatMap((flight) => [...flight.keys]));
	const missing = [...a.keys].filter(([, key]) => !a.store.has(key) && !flying.has(key));
	if (missing.length > 0) a.flights.add(a.start(a.order(missing)));
}

/** Asks for the wanted tiles that have no answer, as the latest keys and body say. */
function refreshNow(a: {
	keys: ReadonlyMap<string, string>;
	body: Omit<TilesRequest, "tiles">;
	client: ReturnType<typeof useDashboards>["client"];
	store: ReturnType<typeof createTileStore>;
	flights: Set<Flight>;
	priority: TilePriority;
}) {
	const onEnd = (flight: Flight) => {
		a.flights.delete(flight);
	};
	refresh({
		keys: a.keys,
		flights: a.flights,
		store: a.store,
		order: (entries) => prioritizeTiles(entries, a.priority),
		start: (wanted) => launch({ client: a.client, body: a.body, wanted, store: a.store, onEnd }),
	});
}

/**
 * The widgets whose answer shown is not the one for the filters picked now, and why: the viewer
 * is signed out, or the request failed and is asked again. A tile reads it here, so the
 * dashboard's grid passes nothing new down to it.
 */
export const NotUpdatedContext = createContext<ReadonlyMap<string, Stale>>(new Map());

/** The zone the dashboard's dates are read in, for what a tile draws without an answer of its own. */
export const BoardZoneContext = createContext<string | undefined>(undefined);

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

/**
 * The answers read on the server for the tiles first shown, each under its key: only for the
 * live dashboard, which is what they were read for.
 */
function servedFor(
	keys: ReadonlyMap<string, string>,
	served: readonly TileResult[] | undefined,
	source: TileSource,
): (readonly [string, string, TileResult])[] {
	if (served === undefined || source === undefined || !("version" in source)) return [];
	const byWidget = new Map(served.map((result) => [result.widgetId, result]));
	return [...keys].flatMap(([widgetId, key]) => {
		const result = byWidget.get(widgetId);
		return result === undefined ? [] : [[widgetId, key, result] as const];
	});
}

/** Each widget's answer to show, which are still on their way, and which are not updated. */
function collect(keys: ReadonlyMap<string, string>, store: ReturnType<typeof createTileStore>) {
	const results = new Map<string, TileResult>();
	const pending = new Set<string>();
	const notUpdated = new Map<string, Stale>();
	for (const [widgetId, key] of keys) {
		const shown = store.shown(widgetId, key);
		if (shown !== undefined) results.set(widgetId, shown);
		if (!store.answered(key)) pending.add(widgetId);
		const stale = store.stale(widgetId, key);
		if (stale !== undefined) notUpdated.set(widgetId, stale);
	}
	return { results, pending, notUpdated };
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
		/** Called when a tile was refused because the dashboard moved on to a newer version. */
		onStale?: () => void;
	} & TilePriority,
) {
	const { client, served, renderers } = useDashboards();
	const { dashboardId, doc, tab, picks } = a;
	const sourceText = canonical(a.source ?? null);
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
						drawsItself: (kind) => renderers[kind]?.drawsItself === true,
					}),
		[dashboardId, doc, tab, picks, sourceText, renderers],
	);
	const [, redraw] = useReducer((n: number) => n + 1, 0);
	const [store] = useState(() => createTileStore(redraw));
	// Answers read on the server are taken once, for the first tiles there are keys for, as
	// they are drawn: on the server, which runs no effect, and in the browser over its HTML.
	if (keys.size > 0) store.seed(servedFor(keys, served?.[dashboardId], a.source));
	const flights = useRef(new Set<Flight>());
	const demand = { keys, body: { dashboardId, picks, ...a.source }, priority: a };
	const latest = useRef(demand);
	latest.current = demand;
	const signature = [...keys.values()].toSorted().join("\u0000");
	const again = () => {
		refreshNow({ ...latest.current, client, store, flights: flights.current });
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when the set of wanted answers changes, and reads the rest as it is then.
	useEffect(() => {
		again();
	}, [signature, client, store]);
	useEffect(() => {
		const current = flights.current;
		return () => {
			for (const flight of current) flight.controller.abort();
			current.clear();
			store.stop();
		};
	}, [store]);
	useRetry(store, again);
	const { results, pending, notUpdated } = collect(keys, store);
	const sameNotUpdated = useSameStale(notUpdated);
	useStaleCheck(results, signature, a.onStale);
	/** A sign-in layer turned away some tile's request: the viewer's session may have ended. */
	return { results, pending, notUpdated: sameNotUpdated, signedOut: store.signedOut() };
}
