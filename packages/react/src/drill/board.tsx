import type { DrillOrigin, DrillState } from "@derive-to/dashboards-core";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useMemo,
	useRef,
	useState,
} from "react";
import { useDashboards } from "../context";
import { sharedSpan } from "../dates-shown";
import { useControlLabels } from "../Grid";
import { Tile } from "../Tile";
import type { TileSource } from "../tile-keys";
import type { Board } from "../useBoard";
import { DrillModal } from "./DrillModal";
import { type DrillHost, DrillHostContext, OpenedMarkContext } from "./host";
import type { ItemOptions } from "./Items";
import { DrillPanel } from "./lazy";
import { DrillLink } from "./modal-context";
import { followed, markOf, type Opened, withOpened } from "./opened-mark";
import type { OpenedMark } from "./props";

/** A drill about to open: the host may take it (`preventDefault`) and open it its own way. */
export type DrillEvent = { state: DrillState; preventDefault: () => void };

/** What `<Dashboard>` takes for drilling, beside the item options its panel passes on. */
export type DashboardDrillProps = ItemOptions & {
	/** `false` turns drilling off: no mark opens, no Rows button. */
	drill?: false;
	/** A drill is opening; call `preventDefault` to open it in a page or drawer of your own. */
	onDrill?: (event: DrillEvent) => void;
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
	onOpened: (state: DrillState, from: OpenedMark | undefined) => void,
): DrillHost | null {
	const latest = useRef({ board, props, onOpened });
	latest.current = { board, props, onOpened };
	const source = board.shown?.source;
	const picks = board.view.picks;
	return useMemo(() => {
		if (props.drill === false || (source !== undefined && "merged" in source)) return null;
		const document = documentOf(source);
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
		};
	}, [dashboardId, picks, source, props.drill]);
}

/**
 * The tile a drill opened from, drawn again for the modal exactly as the page draws it: the
 * same answer, the same notes, the dates said or left to the dashboard as on the page.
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

/** Whether a widget's tile is on the tab shown: only then is there a tile for the modal to open from. */
const onTab = (board: Board, widgetId: string) =>
	board.shown?.tab?.layout.some((item) => item.widget === widgetId) === true;

/**
 * The dashboard's drill: a modal that grows from the tile that was clicked, with the tile
 * beside what is behind its mark. Closing, by its own Close, Escape, a click outside or Back at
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
	const { drill } = board.view;
	if (drill === undefined || drill.origin.kind !== "dashboard") return null;
	const widgetId = drill.origin.widgetId;
	const widget = board.shown?.doc.widgets[widgetId];
	const title = widget?.title ?? messages.drillTitle;
	return (
		<DrillModal
			key={widgetId}
			widgetId={widgetId}
			title={title}
			origin={
				widget === undefined || !onTab(board, widgetId)
					? undefined
					: { kind: widget.kind, tile: <OriginTile board={board} widgetId={widgetId} /> }
			}
			onClose={() => {
				board.view.setDrill(undefined, "push");
			}}
		>
			{(leave) => (
				<DrillLink.Provider value={link}>
					<DrillPanel
						{...props}
						state={drill}
						title={title}
						onClose={leave}
						onStateChange={(next, history) => {
							if (next === undefined) {
								leave();
								return;
							}
							follow(drill, next);
							board.view.setDrill(next, history);
						}}
					/>
				</DrillLink.Provider>
			)}
		</DrillModal>
	);
}

/**
 * The dashboard's drill host, and the mark the drill shown was opened from. A click's mark is
 * kept with the drill it opened and followed as the panel moves that drill (`opened-mark.ts`):
 * a drill reached another way, Back to another row's or a link, is of no mark here.
 */
function useOpened(id: string, board: Board, drill: DashboardDrillProps) {
	const [kept, setKept] = useState<readonly Opened[]>([]);
	const onOpened = useCallback((state: DrillState, from: OpenedMark | undefined) => {
		setKept((was) => withOpened(was, state, from));
	}, []);
	const follow = useCallback((from: DrillState, to: DrillState) => {
		setKept((was) => followed(was, from, to));
	}, []);
	const host = useDrillHost(id, board, drill, onOpened);
	return { host, follow, mark: markOf(kept, board.view.drill) };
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
	const { board } = props;
	const { host, mark, follow } = useOpened(props.id, board, props.drill);
	const panel = board.panels.panel;
	const drilling = board.view.drill !== undefined;
	return (
		// While editing, a click on a tile selects it to move or change it; it never opens a drill.
		<DrillHostContext.Provider value={board.edit.draft === undefined ? host : null}>
			<OpenedMarkContext.Provider value={mark}>
				<FollowContext.Provider value={follow}>
					<div
						className="dd-dashboard"
						data-editing={board.edit.draft !== undefined}
						data-tiles={props.tiles}
						data-panel={panel !== undefined}
						data-drill={panel === undefined && drilling}
					>
						{props.children}
					</div>
				</FollowContext.Provider>
			</OpenedMarkContext.Provider>
		</DrillHostContext.Provider>
	);
}

export type { ViewChange } from "../view";
