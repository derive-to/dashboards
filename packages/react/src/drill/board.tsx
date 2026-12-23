import type { DrillCrumb, DrillOrigin, DrillState } from "@derive-to/dashboards-core";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { useDashboards } from "../context";
import { sharedSpan } from "../dates-shown";
import { useControlLabels } from "../Grid";
import { useDashboardMotion } from "../motion";
import { Tile } from "../Tile";
import type { TileSource } from "../tile-keys";
import type { Board } from "../useBoard";
import { DrillModal } from "./DrillModal";
import {
	type DrillHost,
	DrillHostContext,
	DrillWaiting,
	InHostPanel,
	OpenedMarkContext,
} from "./host";
import type { ItemOptions } from "./Items";
import { DrillPanel } from "./lazy";
import { MarksAbove } from "./MarksAbove";
import { marksAbove } from "./marks-above";
import {
	type Above,
	DrillAbove,
	DrillLink,
	DrillNamed,
	DrillSiblings,
	type Siblings,
} from "./modal-context";
import { rowNamed } from "./named-mark";
import { followed, markOf, type Opened, type TileMark, withOpened } from "./opened-mark";
import type { OpenedMark } from "./props";
import type { Click } from "./served";
import { besideOf } from "./siblings";
import { drillFrom } from "./state";

/** A drill about to open: the host may take it (`preventDefault`) and open it its own way. */
export type DrillEvent = { state: DrillState; preventDefault: () => void };

/** What `<Dashboard>` takes for drilling, beside the item options its panel passes on. */
export type DashboardDrillProps = ItemOptions & {
	/** `false` turns drilling off: no mark opens, no Rows button. */
	drill?: false;
	/** A drill is opening; call `preventDefault` to open it in a page or drawer of your own. */
	onDrill?: (event: DrillEvent) => void;
	/**
	 * A panel of the host's, beside the dashboard, where its drill opens in place of the modal:
	 * the same drill, its state the view's, with its notes, the marks beside it and its link.
	 * `null` while the element is not mounted: the drill waits for it.
	 */
	drillIn?: HTMLElement | null;
};

/** Tells the dashboard its panel moved the drill, so the mark it opened from stays with it. */
const FollowContext = createContext<(from: DrillState, to: DrillState) => void>(() => {
	// Outside a dashboard there is no mark to keep.
});

/** Which document a drill reads, as the tiles shown read it: the draft, an earlier version, or the published one. */
type Document = Extract<DrillOrigin, { kind: "dashboard" }>["document"];

function documentOf(source: TileSource): Document {
	if (source !== undefined && "draft" in source) return { draft: true };
	if (source !== undefined && "at" in source) return { version: source.at };
	return undefined;
}

/**
 * The dashboard's drill host: where a drill into each tile starts (this dashboard, the picks
 * set, the document shown) and what a click does: tell the host (`onDrill`), then, unless it
 * took the drill, open its drawer as a step Back undoes. Null when drilling is off.
 */
function useDrillHost(
	dashboardId: string,
	board: Board,
	props: DashboardDrillProps,
	told: {
		onOpened: (state: DrillState, from: OpenedMark | undefined) => void;
		onOrder: (widgetId: string, marks: readonly OpenedMark[]) => void;
		/** A click on a tile answered here: waiting for the server, taken (opened or dropped), or missed (it opened nothing). */
		onWait: (widgetId: string, now: "waiting" | "taken" | "missed") => void;
	},
): DrillHost | null {
	const latest = useRef({ board, props, ...told });
	latest.current = { board, props, ...told };
	const source = board.shown?.source;
	const picks = board.view.picks;
	return useMemo(() => {
		if (props.drill === false || (source !== undefined && "merged" in source)) return null;
		const document = documentOf(source);
		// The clicks on tiles answered here while the server is asked for them: a new pick or
		// version starts none, so a click never opens on an answer of other picks.
		const clicked = new Map<string, Click>();
		return {
			origin: (widgetId: string): DrillOrigin => ({
				kind: "dashboard",
				dashboardId,
				widgetId,
				picks,
				...(document === undefined ? {} : { document }),
			}),
			onDrill: (state: DrillState, from?: OpenedMark) => {
				latest.current.onOpened(state, from);
				let prevented = false;
				latest.current.props.onDrill?.({
					state,
					preventDefault: () => {
						prevented = true;
					},
				});
				if (prevented) return;
				latest.current.board.panels.close();
				latest.current.board.view.setDrill(state, "push");
			},
			// The mark beside the drill's own takes its place: Back leaves the drill, as it did.
			onStep: (state: DrillState, from: OpenedMark) => {
				latest.current.onOpened(state, from);
				latest.current.board.view.setDrill(state, "replace");
			},
			onOrder: (widgetId: string, marks: readonly OpenedMark[]) => {
				latest.current.onOrder(widgetId, marks);
			},
			close: () => {
				latest.current.board.view.setDrill(undefined, "push");
			},
			// Read when an item opens, so a tile listing records in place opens them as the drill does.
			get items() {
				return latest.current.props;
			},
			// A click the server does not answer (its request failed, the picks moved on) is dropped
			// then: it opens nothing on a later answer.
			serve: (widgetId: string, click: Click) => {
				clicked.set(widgetId, click);
				latest.current.onWait(widgetId, "waiting");
				latest.current.board.tiles.serve(widgetId, () => {
					if (clicked.get(widgetId) !== click) return;
					clicked.delete(widgetId);
					latest.current.onWait(widgetId, "missed");
				});
			},
			served: (widgetId: string) => {
				const click = clicked.get(widgetId);
				clicked.delete(widgetId);
				if (click !== undefined) latest.current.onWait(widgetId, "taken");
				return click;
			},
			missed: (widgetId: string) => {
				latest.current.onWait(widgetId, "missed");
			},
		};
	}, [dashboardId, picks, source, props.drill]);
}

/**
 * The tile a drill opened from, drawn again for the modal as the page draws it: the same answer,
 * the same notes. The modal draws only its chart, short, over the details.
 */
function OriginTile({ board, widgetId }: { board: Board; widgetId: string }) {
	const labels = useControlLabels(board.shown?.doc.controls ?? NO_CONTROLS);
	const { results, pending } = board.tiles;
	const span = useMemo(() => sharedSpan(results), [results]);
	const widget = board.shown?.doc.widgets[widgetId];
	if (widget === undefined) return null;
	return (
		<Tile
			widgetId={widgetId}
			widget={widget}
			result={results.get(widgetId)}
			loading={pending.has(widgetId)}
			controlLabels={labels}
			sharedSpan={span}
			fit
		/>
	);
}

const NO_CONTROLS: NonNullable<Board["shown"]>["doc"]["controls"] = [];

/**
 * How a kind's tile is taken to be drawn until its tile on the page says (`modal-tile.ts`): a
 * number, a table and a list are no chart to draw again; a chart over time fills the box it is
 * given, so its place over the details is held while it loads; any other chart is measured.
 */
const NO_CHART = new Set(["number", "table", "list"]);
const FILLS = new Set(["line", "area", "bar"]);
const chartOfKind = (kind: string): "fills" | "own" | "none" =>
	NO_CHART.has(kind) ? "none" : FILLS.has(kind) ? "fills" : "own";

/** Whether a widget's tile is on the tab shown: only then is there a tile for the modal to open from. */
const onTab = (board: Board, widgetId: string) =>
	board.shown?.tab?.layout.some((item) => item.widget === widgetId) === true;

/**
 * The dashboard's drill: a modal that grows from the tile that was clicked, one column of what
 * is behind its mark, the tile's chart over it where that helps. Closing, by its own Close, Escape, a click outside or Back at
 * the first step, sends it back into the tile before the dashboard hears the drill is closed.
 */
export function DrillSide({
	board,
	props,
	link,
}: {
	board: Board;
	props: DashboardDrillProps;
	/** Makes the link Share copies, where the dashboard offers Share. */
	link?: (() => string) | undefined;
}) {
	const { messages } = useDashboards();
	const follow = useContext(FollowContext);
	const above = useContext(DrillAbove);
	const { drill } = board.view;
	// A linked drill opens once the dashboard's own document is read: the shell checks nothing.
	if (board.shell || drill === undefined || drill.origin.kind !== "dashboard") return null;
	const widgetId = drill.origin.widgetId;
	if (board.tiles.drillRefused(widgetId)) return null;
	const widget = board.shown?.doc.widgets[widgetId];
	const title = widget?.title ?? messages.drillTitle;
	const { drillIn, ...options } = props;
	const panel = (leave: () => void) => (
		<DrillLink.Provider value={link}>
			<DrillPanel
				{...options}
				state={drill}
				title={title}
				onClose={leave}
				onStateChange={(next, history) => {
					if (next === undefined) leave();
					else {
						follow(drill, next);
						board.view.setDrill(next, history);
					}
				}}
			/>
		</DrillLink.Provider>
	);
	const close = () => {
		board.view.setDrill(undefined, "push");
	};
	// The host's panel: the drill draws there, inside this dashboard's own contexts.
	if (drillIn !== undefined) return <Hosted into={drillIn}>{panel(close)}</Hosted>;
	const origin = originOf(board, widgetId, above);
	return (
		<DrillModal key={widgetId} widgetId={widgetId} title={title} origin={origin} onClose={close}>
			{panel}
		</DrillModal>
	);
}

/** The tile the modal grows from and draws over its details: none for a tile not on the tab shown. */
function originOf(board: Board, widgetId: string, above: Above | undefined) {
	const widget = board.shown?.doc.widgets[widgetId];
	if (widget === undefined || !onTab(board, widgetId)) return;
	return {
		kind: widget.kind,
		tile: <OriginTile board={board} widgetId={widgetId} />,
		chart: chartOfKind(widget.kind),
		marks:
			above === undefined ? undefined : (
				<MarksAbove answer={above.answer} above={above.above} onGo={above.go} />
			),
	};
}

/** The drill in a host's element (`drillIn`), flush in it; nothing while the element is not there. */
function Hosted({ into, children }: { into: HTMLElement | null; children: ReactNode }) {
	if (into === null) return null;
	return createPortal(
		<div className="dd-drill-hosted">
			<InHostPanel.Provider value={true}>{children}</InHostPanel.Provider>
		</div>,
		into,
	);
}

/** A drill's first step as its answer names it, kept by the step's own writing. */
type Named = { first: string; crumb: DrillCrumb };

const widgetOf = (drill: DrillState | undefined) =>
	drill?.origin.kind === "dashboard" ? drill.origin.widgetId : undefined;

/**
 * The mark of a drill no click here opened (a link, Back to another row's): the one row of its
 * tile that its first step names, of the line the drill is of. None while the step is not yet
 * named, or where it names no one row.
 */
function namedMark(board: Board, named: Named | undefined): TileMark | undefined {
	const { drill } = board.view;
	const widgetId = widgetOf(drill);
	if (drill === undefined || widgetId === undefined || named === undefined) return;
	if (named.first !== drill.path[0]) return;
	const result = board.tiles.results.get(widgetId);
	if (result === undefined || "error" in result) return;
	const row = rowNamed(result, named.crumb);
	return row === undefined ? undefined : { widgetId, mark: { row, entry: drill.entry } };
}

/** Whether two things read the same when written out: what a state holds is plain data. */
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What the panel's answers say of the drill's first step, kept until another step is named. */
function useNamed() {
	const [named, setNamed] = useState<Named>();
	const onNamed = useCallback((state: DrillState, crumb: DrillCrumb | undefined) => {
		const [first] = state.path;
		if (first === undefined || crumb === undefined) return;
		setNamed((was) => (same(was, { first, crumb }) ? was : { first, crumb }));
	}, []);
	return { named, onNamed };
}

/** The order each tile's renderer says it reads its marks in. */
function useOrders() {
	const [orders, setOrders] = useState<ReadonlyMap<string, readonly OpenedMark[]>>(new Map());
	const onOrder = useCallback((widgetId: string, marks: readonly OpenedMark[]) => {
		setOrders((was) => (same(was.get(widgetId), marks) ? was : new Map(was).set(widgetId, marks)));
	}, []);
	return { orders, onOrder };
}

/**
 * The marks beside the drill's own, and the way to the next: only for a drill that is of a
 * mark and still at its first step, where the step shown is that mark. Deeper, the step shown
 * is a part of it, and the tile's other marks are not beside that.
 */
function siblingsOf(
	board: Board,
	host: DrillHost | null,
	at: { mark: TileMark | undefined; order: readonly OpenedMark[] | undefined },
): Siblings | undefined {
	const { drill } = board.view;
	const result = at.mark === undefined ? undefined : board.tiles.results.get(at.mark.widgetId);
	if (drill?.path.length !== 1 || at.mark === undefined || host === null) return;
	if (result === undefined || "error" in result) return;
	const { widgetId, mark } = at.mark;
	const beside = besideOf({ answer: result, mark, order: at.order });
	if (beside === undefined) return;
	return {
		at: beside.at,
		count: beside.list.length,
		step: (by) => {
			const next = beside.list[beside.at + by];
			if (next === undefined) return;
			const entry = next.entry ?? mark.entry;
			// The same view of the next mark: a reader comparing bars by one field stays on it.
			const state = drillFrom(host.origin(widgetId), result.drill, {
				row: next.row,
				view: drill.view,
				...(entry === undefined ? {} : { entry }),
			});
			if (state !== undefined) host.onStep?.(state, { row: next.row, entry });
		},
	};
}

/**
 * The drill's tile as a row of columns over its details: its marks of the line the drill is
 * of, the one it is of held, and the way to another. A click on a column moves the drill to its
 * mark: at the first step it takes the place of the one shown, keeping its view, as the arrows
 * along the marks do; deeper, or from the whole tile's own step, it opens as a click on the
 * tile would.
 */
function aboveOf(
	board: Board,
	host: DrillHost | null,
	at: { mark: TileMark | undefined; orders: ReadonlyMap<string, readonly OpenedMark[]> },
): Above | undefined {
	const { drill } = board.view;
	const widgetId = widgetOf(drill);
	if (drill === undefined || widgetId === undefined || host === null) return;
	const answer = board.tiles.results.get(widgetId);
	if (answer === undefined || "error" in answer) return;
	const mark = at.mark?.widgetId === widgetId ? at.mark.mark : undefined;
	const above = marksAbove({ answer, mark, order: at.orders.get(widgetId) });
	if (above === undefined) return;
	const beside = drill.path.length === 1;
	return {
		answer,
		above,
		go: (to) => {
			const entry = to.entry ?? mark?.entry;
			const from = { row: to.row, entry };
			const state = drillFrom(host.origin(widgetId), answer.drill, {
				row: to.row,
				...(beside && drill.view !== undefined ? { view: drill.view } : {}),
				...(entry === undefined ? {} : { entry }),
			});
			if (state === undefined) return;
			if (beside && host.onStep !== undefined) host.onStep(state, from);
			else host.onDrill(state, from);
		},
	};
}

/**
 * The dashboard's drill host, and the mark the drill shown is of. A click's mark is kept with
 * the drill it opened and followed as the panel moves that drill (`opened-mark.ts`). A drill
 * reached another way, Back to another row's or a link, is of the row its first step names
 * (`named-mark.ts`). With the mark, the marks beside it in its tile's own order.
 */
/**
 * The tiles whose click waits for the server, and what a screen reader is told when one opened
 * nothing: a tile is busy while it waits, and nothing else is drawn.
 */
function useWaiting() {
	const { messages } = useDashboards();
	const [waiting, setWaiting] = useState<ReadonlySet<string>>(() => new Set());
	const [said, setSaid] = useState("");
	const onWait = useCallback(
		(widgetId: string, now: "waiting" | "taken" | "missed") => {
			setWaiting((was) => {
				if ((now === "waiting") === was.has(widgetId)) return was;
				const next = new Set(was);
				if (now === "waiting") next.add(widgetId);
				else next.delete(widgetId);
				return next;
			});
			setSaid(now === "missed" ? messages.drillNotOpened : "");
		},
		[messages],
	);
	return { waiting, said, onWait };
}

function useOpened(
	id: string,
	board: Board,
	drill: DashboardDrillProps,
	onWait: (widgetId: string, now: "waiting" | "taken" | "missed") => void,
) {
	const [kept, setKept] = useState<readonly Opened[]>([]);
	const onOpened = useCallback((state: DrillState, from: OpenedMark | undefined) => {
		setKept((was) => withOpened(was, state, from));
	}, []);
	const follow = useCallback((from: DrillState, to: DrillState) => {
		setKept((was) => followed(was, from, to));
	}, []);
	const { named, onNamed } = useNamed();
	const { orders, onOrder } = useOrders();
	const host = useDrillHost(id, board, drill, { onOpened, onOrder, onWait });
	const clicked = markOf(kept, board.view.drill);
	const found = useMemo(
		() => (clicked === undefined ? namedMark(board, named) : undefined),
		[clicked, board, named],
	);
	const mark = clicked ?? found;
	const order = mark === undefined ? undefined : orders.get(mark.widgetId);
	const siblings = useMemo(
		() => siblingsOf(board, host, { mark, order }),
		[board, host, mark, order],
	);
	const above = useMemo(() => aboveOf(board, host, { mark, orders }), [board, host, mark, orders]);
	return { host, follow, onNamed, mark, siblings, above };
}

/**
 * The dashboard's frame, with drilling for its tiles: they open through its host, or not at all
 * when it is off. It says whether a side panel (review, history, a drill) is open, for layout.
 */
export function DrillScope(props: {
	id: string;
	board: Board;
	drill: DashboardDrillProps;
	/** How tiles sit, read and edited alike: one ruled sheet, or cards with room between. */
	tiles: "sheet" | "cards";
	children: ReactNode;
}) {
	const { mode } = useDashboardMotion();
	const { board } = props;
	const { waiting, said, onWait } = useWaiting();
	const { host, mark, follow, onNamed, siblings, above } = useOpened(
		props.id,
		board,
		props.drill,
		onWait,
	);
	const panel = board.panels.panel;
	const drilling = board.view.drill !== undefined;
	return (
		// While editing, a click on a tile selects it to move or change it; it never opens a drill.
		<DrillHostContext.Provider value={board.edit.draft === undefined ? host : null}>
			<OpenedMarkContext.Provider value={mark}>
				<FollowContext.Provider value={follow}>
					<DrillNamed.Provider value={onNamed}>
						<DrillSiblings.Provider value={siblings}>
							<DrillAbove.Provider value={above}>
								<DrillWaiting.Provider value={waiting}>
									<div
										className="dd-dashboard"
										data-dd-motion={mode}
										data-editing={board.edit.draft !== undefined}
										data-tiles={props.tiles}
										data-panel={panel !== undefined || board.edit.unreadable}
										data-drill-open={panel === undefined && drilling}
									>
										{props.children}
										<p className="dd-sr-only" role="status">
											{said}
										</p>
									</div>
								</DrillWaiting.Provider>
							</DrillAbove.Provider>
						</DrillSiblings.Provider>
					</DrillNamed.Provider>
				</FollowContext.Provider>
			</OpenedMarkContext.Provider>
		</DrillHostContext.Provider>
	);
}

export type { ViewChange } from "../view";
