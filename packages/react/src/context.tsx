import {
	type Author,
	admitJson,
	type Cell,
	type ChosenOrder,
	type DrillItemsView,
	type TileResult,
	type Widget,
} from "@derive-to/dashboards-core";
import {
	type ComponentType,
	createContext,
	type MouseEvent,
	type ReactNode,
	useContext,
	useEffect,
	useMemo,
	useState,
} from "react";
import { unstable_serialize } from "swr";
import { type AnswerMemory, createAnswerMemory } from "./answer-memory";
import { contextKeyFor, type DashboardsClient } from "./client";
import { EditorsContext, useProviderEditors } from "./editor";
import { FilterBar, type FilterBarOptions, type FilterBarProps } from "./FilterBar";
import { warnOfOldForms } from "./kinds/old-forms";
import type { KindView } from "./kinds/types";
import { renderersOf } from "./kinds/view";
import { modeOf } from "./local-mode";
import type { LocalOptions } from "./local-tiles";
import { ENGLISH, type Messages } from "./messages";
import { type DashboardMotion, MotionContext, useMotionSettings } from "./motion";
import { type BoardReads, boardReads } from "./opening";
import { OwnCache } from "./own-cache";
import type {
	CheckboxProps,
	InputProps,
	PopoverProps,
	SelectProps,
	TextareaProps,
} from "./primitives";
import { BUILTIN_RENDERERS, type TileRenderer } from "./renderers/index";
import { given } from "./renderers/props";
import type { TileAction } from "./tile-actions";
import type { TileError } from "./tile-boundary";

/** The props every link the library draws passes: a router's link component takes them. */
export type LinkProps = {
	href: string;
	className?: string;
	children: ReactNode;
	onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
};

/** A link component, such as Next.js's `Link`; a plain `<a>` by default. */
export type LinkComponent = ComponentType<LinkProps>;

type Value = {
	/** The client, bound to the provider's `context`: what every request goes through. */
	client: DashboardsClient;
	/** What a board reads first through it, some of it answered by an opening (`opening.ts`). */
	reads: BoardReads;
	/** The key of the provider's `context` ("absent" for none): every answer that depends on it is kept by it. */
	contextKey: string;
	/** The provider's `context` itself, for the views of a host's own kinds. */
	context: unknown;
	viewerKey: string | undefined;
	components: Components;
	link?: LinkComponent;
	renderers: Record<string, TileRenderer>;
	locale?: string;
	/** The decimals of a percent that asks for none (the provider's `percentPlaces`). */
	percentPlaces?: number;
	messages: Messages;
	/** Whether a tile offers its answer as a CSV file. */
	csv: boolean;
	/** Whether dashboards read and mark notes (the provider's `notes`). */
	notes: boolean;
	/** Tiles answered in the browser from slices (the provider's `local`), where it is set. */
	local?: LocalOptions;
	authorName?: (author: Author) => string | undefined;
	/** Who answers and for whom: the viewer's key and the client, so no cache serves another viewer. */
	cacheScope: string;
	/** The answers lately drawn in that scope, so a dashboard opened again shows them while it asks again. */
	memory: AnswerMemory | undefined;
	/** Whether tiles below the screen wait for those on it (the provider's `deferTiles`). */
	deferTiles: boolean;
	/** Tile answers already read, by dashboard id: drawn at once, and not asked for again. */
	served?: ServedTiles;
	/** The dashboard read with the initial tile answers, when the host supplied it. */
	servedDashboards?: Readonly<Record<string, DashboardRead>>;
	/** Told of what a tile's renderer threw, and the tile, for the host's own error log. */
	onError?: (failed: TileError) => void;
};

/** Tile answers already read, by dashboard id, each list as the tiles endpoint answers. */
export type ServedTiles = Readonly<Record<string, readonly TileResult[]>>;

/** A stable number per client, so a new client starts its own caches. */
const clientIds = new WeakMap<DashboardsClient, number>();
const counted = { clients: 0 };
function clientId(client: DashboardsClient): number {
	const known = clientIds.get(client);
	if (known !== undefined) return known;
	counted.clients += 1;
	clientIds.set(client, counted.clients);
	return counted.clients;
}

const Context = createContext<Value | null>(null);

export type DashboardsProviderProps = {
	/** Preset for kit motion, with optional drill timings. Defaults to normal. */
	motion?: DashboardMotion;
	client: DashboardsClient;
	/**
	 * The host's context: one JSON value sent with every request, which the host's server reads
	 * (`deriveDashboards({ context })`). Compared by value; when it changes, everything that depends
	 * on it reads again in place, an open drill closes and listed records start over.
	 */
	context?: unknown;
	/**
	 * The host's own kinds and how each is drawn (`kindView`), and its own look for a kind of the
	 * library's: drawn, edited and offered as the library's are. Keep the list outside the
	 * component, so it is the same one on every draw. Give the server the same kinds.
	 */
	kinds?: readonly KindView[];
	/**
	 * How the library's own kinds are drawn, by kind, added to the built-in "number" and "table": a
	 * chart kit's renderers, or your own look for one. A kind of your own goes in `kinds`; one given
	 * here is still drawn, with a warning while developing.
	 */
	renderers?: Record<string, TileRenderer>;
	locale?: string;
	/**
	 * How many decimal places (0 to 6) a percent is written to where its measure, calc or column asks for
	 * none: the shares a chart works out, a change. One keeps a column's percents alike (67.0%
	 * beside 4.5%). Left out, two at most, as a plain number: 67%, 4.5%, 14.49%.
	 */
	percentPlaces?: number;
	/** Words to show instead of the English defaults; any subset. */
	messages?: Partial<Messages>;
	/**
	 * Who is signed in, as any string that changes when the viewer does (their id). Answers are
	 * cached per provider; a new key starts an empty cache, so one viewer never sees another's.
	 * Pass it whenever the signed-in person can change without a page load.
	 */
	viewerKey?: string;
	/**
	 * The answers lately drawn, held by the host (`createAnswerMemory`) so they outlive this
	 * provider: a dashboard opened again is drawn at once while its tiles ask again. One viewer's
	 * only: give another viewer another memory.
	 */
	memory?: AnswerMemory;
	/**
	 * Whether the tiles on screen are asked for first, all at once, and those below only as a
	 * reader nears them, a few at a time: for long dashboards whose tiles are slow to read. Off,
	 * a tab asks for all its tiles.
	 */
	deferTiles?: boolean;
	/**
	 * Whether each tile offers its answer as a CSV file, made in the browser from the answer the
	 * tile already holds. On unless set to false.
	 */
	csv?: boolean;
	/** A person's or agent's name, for the history; without it, versions show only when. */
	authorName?: (author: Author) => string | undefined;
	/**
	 * Notes on tiles, for a server with the notes plugin: each dashboard reads its notes in one
	 * request, and its charts over time mark them and the points that stand out. Off unless set.
	 */
	notes?: boolean;
	/**
	 * Tiles answered in the browser: a tab's slices are read once (`/dashboards/slices`), and a
	 * pick then draws every tile they hold at once, with the server asked only for the rest.
	 * `true`, or `{ onMismatch }` to check local answers against the server's before drawing
	 * them. Off unless set; `false` is off.
	 */
	local?: boolean | LocalOptions;
	/** The link component every link the library draws uses, so they go through your router. */
	link?: LinkComponent;
	/**
	 * Parts of the dashboard you draw yourself, each given the same props as the built-in one:
	 * `{ FilterBar }` swaps the filter bar, for example the shadcn one
	 * (`npx shadcn@latest add ./node_modules/derive-dashboards/dist/registry/filter-bar.json`).
	 */
	components?: Partial<Components>;
	/**
	 * Dashboards already read, by id (`api.getDashboard` on the server, say): each is drawn as
	 * its layout at once, its tiles loading, on the server too, and read again in the browser.
	 * Without one, a dashboard says it is loading until its document arrives.
	 */
	dashboards?: Readonly<Record<string, DashboardRead>>;
	/**
	 * Tile answers already read, by dashboard id (`api.tile` for each tile of the tab it opens
	 * on, on the server, say), for the view the page opens with: the published dashboard, its
	 * first tab, no picks. Given with its dashboard, each tile is drawn with its answer at once,
	 * on the server too, and the browser takes them over without asking for them again.
	 * Without a paired dashboard the host must supply tiles for the exact version and viewer.
	 * A viewer or client change discards these initial answers.
	 */
	tiles?: ServedTiles;
	/**
	 * The dashboard the page opens with, already asked for: the response of `/dashboards/open`, or
	 * its promise, from a `fetch` in the page's head or a router's loader. It may still be on its
	 * way: each part is used as it comes, where it is of this context, dashboard, version and
	 * picks, and asked for again where it is not. Left out, a dashboard asks when it is drawn.
	 */
	opening?: Response | PromiseLike<Response>;
	/**
	 * Told of what a tile's renderer threw while it drew, for the host's own error log, in one
	 * object: the error, the widget's id and kind, and React's component stack (`TileError`).
	 * The tile says so in its error state, and every other tile and the dashboard go on.
	 */
	onError?: (failed: TileError) => void;
	children: ReactNode;
};

/** A dashboard as `client.getDashboard` reads it. */
export type DashboardRead = Awaited<ReturnType<DashboardsClient["getDashboard"]>>;

/** The key the viewer's meta is cached by: per host context, one shape everywhere. */
export const metaKey = (contextKey: string) => ["dd-meta", contextKey] as const;

/** The key a dashboard is cached by, which `useDashboard` reads it with: per host context. */
export const dashboardKey = (id: string, contextKey = "absent") =>
	["dd-dashboard", id, contextKey] as const;

/** The dashboards given as already read, by the key each is cached by. */
function useFallback(dashboards: DashboardsProviderProps["dashboards"], contextKey: string) {
	return useMemo(() => {
		const read = Object.entries(dashboards ?? {});
		return Object.fromEntries(
			read.map(([id, d]) => [unstable_serialize(dashboardKey(id, contextKey)), d]),
		);
	}, [dashboards, contextKey]);
}

/** The provider's client bound to its context, made again only when the context's content changes. */
/** A context's key, to bind once per context: one that cannot be sent is bound once as refused. */
function keyOf(context: unknown): string {
	if (context === undefined) return "absent";
	try {
		return contextKeyFor(admitJson(context));
	} catch {
		return "refused";
	}
}

function useBoundClient(client: DashboardsClient, context: unknown): DashboardsClient {
	const key = keyOf(context);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the context is read by its key, so an equal one made again is the same.
	return useMemo(
		() => (context === undefined ? client : client.withContext(context)),
		[client, key],
	);
}

/** What a host's tile mark is drawn for: the tile's widget and its id on the dashboard. */
export type TileMarkProps = { widgetId: string; widget: Widget };

/** What a host's tile menu is drawn for: the tile, and its rows to save another way. */
export type TileMenuProps = TileMarkProps & {
	/** The headings and rows its CSV holds; absent where it has none to save. */
	exportRows?: () => string[][];
};

/** What a host's `TileActionsMenu` is given: a tile menu's props and the tile's own actions. */
export type TileActionsMenuProps = TileMenuProps & {
	/** The tile's own actions as they stand (Rows, CSV, Explore), for the menu to list. */
	actions: readonly TileAction[];
};

/** What a host's value icon is drawn for: a dimension's model member and one of its values. */
export type ValueIconProps = { dimension: string; value: string };

/** One field of a listed record: its member, its value, and the words the kit writes for it. */
export type RecordValueProps = { member: string; value: Cell; text: string };

/**
 * A search and an order of the whole list, read by whoever serves the rows: what is asked now,
 * whether the rows shown are still an earlier ask's (`updating`), and `set` to ask for others
 * (a part left out is asked no more). The view's `can` says what the list offers.
 */
export type RecordFind = {
	search?: string;
	order?: ChosenOrder;
	updating: boolean;
	set: (next: { search?: string; order?: ChosenOrder }) => void;
};

/**
 * What a host's tools beside a drill's records are given. `view` holds every record read so far,
 * and `complete` whether those are all there are: a search or a sort is of the whole list only
 * then. `children` draws the records the tools leave, given the view to draw (fewer `items`,
 * another order, fewer `columns`) and whether that is fewer than were read; always draw it, in
 * one place, so the list keeps its page and focus as more is read. `find` searches and sorts the
 * whole list, read or not, and `readAll` gives its every page from the first, for a file.
 */
export type RecordToolsProps = {
	view: DrillItemsView;
	complete: boolean;
	/** Whether the records are drawn as the full table, and how to draw them so. */
	fields: boolean;
	showFields: () => void;
	find: RecordFind;
	readAll: (options?: { signal?: AbortSignal; limit?: number }) => AsyncGenerator<DrillItemsView>;
	children: (view: DrillItemsView, changed: boolean) => ReactNode;
};

/**
 * The parts a host may draw itself. The filter bar defaults to the library's own, and is handed
 * the dashboard's `filterBar` options beside its own props. The others are the host's only:
 * `TileMenu` is drawn after a framed tile's own actions (the host's own menu of what a tile can
 * do there), and `ValueIcon` before a dimension's value in a table's rows (a platform's logo, a
 * person's avatar). Either draws nothing where it returns null.
 */
export type Components = {
	FilterBar: ComponentType<FilterBarProps & FilterBarOptions>;
	TileMenu?: ComponentType<TileMenuProps>;
	/**
	 * Drawn in place of `TileMenu`, for a menu that also lists the tile's own `actions`: a narrow
	 * tile then folds its buttons into this one menu.
	 */
	TileActionsMenu?: ComponentType<TileActionsMenuProps>;
	/** Drawn beside a framed tile's title, always shown: what scopes the tile (its own filter). */
	TileMark?: ComponentType<TileMarkProps>;
	ValueIcon?: ComponentType<ValueIconProps>;
	/** A record's field in a drill's list and table, drawn in place of the kit's words (and icon) for it. */
	RecordValue?: ComponentType<RecordValueProps>;
	/** Drawn over a drill's records: the host's own search, sort, columns or file. */
	RecordTools?: ComponentType<RecordToolsProps>;
	/**
	 * The controls the kit draws everywhere else, each the kit's own unless given: `Select` for
	 * one value from a few as a form field (the builder's grain, comparison, sort and display
	 * entries; a chip in a row, such as a drill's More, stays the kit's own), `Input`, `Textarea`
	 * and `Checkbox` for every field and box, and `Popover` for every panel the filter bar, menus
	 * and tabs open. Each is drawn with the props its type names.
	 */
	Select?: ComponentType<SelectProps>;
	Input?: ComponentType<InputProps>;
	Textarea?: ComponentType<TextareaProps>;
	Checkbox?: ComponentType<CheckboxProps>;
	Popover?: ComponentType<PopoverProps>;
};

function withDefaultMessages(messages: Partial<Messages> | undefined) {
	return {
		...ENGLISH,
		...messages,
		addStarterLayout: messages?.addStarterLayout ?? ENGLISH.addStarterLayout,
		starterPreview: messages?.starterPreview ?? ENGLISH.starterPreview,
	};
}

/** The answers lately drawn, for one named viewer: the host's (`held`), or one another scope empties. */
function useMemory(
	held: AnswerMemory | undefined,
	viewerKey: string | undefined,
	scope: string,
): AnswerMemory | undefined {
	const named = viewerKey !== undefined && viewerKey !== "";
	// biome-ignore lint/correctness/useExhaustiveDependencies: another viewer, client or way of answering (`local`) is another scope.
	const own = useMemo(() => (named ? createAnswerMemory() : undefined), [named, scope]);
	return held ?? own;
}

export function DashboardsProvider(props: DashboardsProviderProps) {
	const { client, renderers, kinds, locale, messages, viewerKey, authorName, link, components } =
		props;
	const { onError, percentPlaces } = props;
	const motion = useMotionSettings(props.motion);
	const csv = props.csv !== false;
	const notes = props.notes === true;
	const deferTiles = props.deferTiles === true;
	const local = props.local === true ? {} : props.local === false ? undefined : props.local;
	const cacheScope = `${viewerKey ?? ""}:${String(clientId(client))}`;
	// Without a viewer's key nobody can say who comes back to a dashboard: it remembers nothing.
	const memory = useMemory(props.memory, viewerKey, `${cacheScope}:${modeOf(local)}`);
	const bound = useBoundClient(client, props.context);
	const contextKey = bound.contextKey ?? "absent";
	// Preloaded props belong to the viewer, client and context that hydrated this provider.
	const preloadScope = `${cacheScope}:${contextKey}`;
	const preload = { scope: preloadScope, tiles: props.tiles, dashboards: props.dashboards };
	const [initial, setInitial] = useState<typeof preload | undefined>(preload);
	if (initial !== undefined && initial.scope !== preloadScope) setInitial(undefined);
	const served = initial?.scope === preloadScope ? initial : undefined;
	const fallback = useFallback(served === undefined ? undefined : props.dashboards, contextKey);
	// Like the other answers read before the page, an opening is the first viewer's and context's.
	const [asked] = useState(() =>
		props.opening === undefined ? undefined : bound.opened?.(props.opening),
	);
	const own = served !== undefined;
	const reads = useMemo(() => boardReads(bound, own ? asked : undefined), [bound, own, asked]);
	const views = useMemo(() => renderersOf(kinds ?? []), [kinds]);
	useEffect(() => {
		warnOfOldForms(renderers);
	}, [renderers]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the context is read by its key, so an equal one made again is the same.
	const context = useMemo(() => props.context, [contextKey]);
	const value = useMemo(
		() => ({
			...given({ locale, percentPlaces, link }),
			client: bound,
			reads,
			contextKey,
			context,
			viewerKey,
			cacheScope,
			memory,
			deferTiles,
			renderers: { ...BUILTIN_RENDERERS, ...renderers, ...views },
			messages: withDefaultMessages(messages),
			csv,
			notes,
			...(local === undefined ? {} : { local }),
			...(authorName === undefined ? {} : { authorName }),
			components: { FilterBar, ...components },
			...(served?.tiles === undefined ? {} : { served: served.tiles }),
			...(served?.dashboards === undefined ? {} : { servedDashboards: served.dashboards }),
			...(onError === undefined ? {} : { onError }),
		}),
		[
			bound,
			reads,
			contextKey,
			cacheScope,
			memory,
			deferTiles,
			renderers,
			views,
			context,
			viewerKey,
			locale,
			percentPlaces,
			messages,
			csv,
			notes,
			local,
			authorName,
			link,
			components,
			served,
			onError,
		],
	);
	const editors = useProviderEditors();
	return (
		<OwnCache key={cacheScope} fallback={fallback}>
			<MotionContext.Provider value={motion}>
				<Context.Provider value={value}>
					<EditorsContext.Provider value={editors}>{props.children}</EditorsContext.Provider>
				</Context.Provider>
			</MotionContext.Provider>
		</OwnCache>
	);
}

/** The parts the host draws itself, or none where a renderer draws outside a provider. */
export function useHostComponents(): Partial<Components> {
	return useContext(Context)?.components ?? {};
}

export function useDashboards(): Value {
	const value = useContext(Context);
	if (value === null) throw new Error("Wrap the dashboard in <DashboardsProvider client={…}>.");
	return value;
}
