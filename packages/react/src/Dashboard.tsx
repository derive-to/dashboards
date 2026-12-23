import type { Doc, ViewState } from "@derive-to/dashboards-core";
import { type ComponentType, type ReactNode, useMemo, useRef } from "react";
import { Canvas } from "./Canvas";
import { SavedHeightsContext } from "./Cell";
import { useDashboards } from "./context";
import { type DashboardDrillProps, DrillScope, type ViewChange } from "./drill/board";
import { type BuilderChoice, EditPage } from "./Editing";
import type { EditorActions } from "./editor";
import { ExploreProvider, type OnExplore, useExploreAction } from "./explore-action";
import type { FilterBarOptions } from "./FilterBar";
import { BoardFactsContext, useBoardFacts } from "./kinds/context";
import { LoadFailed } from "./LoadFailed";
import { DashboardNotes, useNotesStart } from "./notes";
import { Bars, Side } from "./Parts";
import { ScopeContext, SeriesSlotsContext, useSeriesSlots } from "./scope";
import { BoardShellContext, type DashboardShell } from "./shell";
import { TileRequestStatus } from "./TileRequestStatus";
import { DashboardLoading, Refused } from "./TileState";
import { useBoard } from "./useBoard";
import type { DashboardEvents } from "./useDashboard";
import { type MadeWidget, useEditing } from "./useEditing";
import { NoneUpdatedContext, NotUpdatedContext } from "./useTiles";

/**
 * A dashboard by id: its title, filter bar and tiles on a 12-column grid. Picks change the
 * tiles' answers, never the dashboard. Those who may edit it get Edit: changes go to their own
 * draft, which only they see; the edit bar counts them and undoes and redoes any of them;
 * changed tiles are marked in place. Review and publish opens the review beside the canvas:
 * every change, and over a newer version the merged result, then Publish. History opens the
 * timeline in the same panel; any version can be looked at in place, restored or copied.
 * Share copies a link with the tab, filters and drill. A click on a bar, a point, a table row
 * or a number opens what is behind it in a modal that grows from its tile (`drill={false}`
 * turns it off).
 *
 * `view` and `onViewChange` let the host keep the tab, filters and drill in its URL
 * (`encodeView`, `decodeView`); `linkFor` makes the link Share copies. `editable={false}` shows
 * it read-only.
 */
export type DashboardProps = {
	id: string;
	/** A widget to start first when no tile has focus and no linked drill names a tile. */
	leadWidget?: string;
	/** Change this value to read tile data again under the host’s cache policy. */
	refreshKey?: string | number;
	/**
	 * The tabs and tiles the host already knows, drawn while the dashboard's document is read
	 * (`DashboardShell`): the page has its shape at once, and no tile is asked for until then.
	 */
	shell?: DashboardShell;
	/** False shows it read-only, whatever the viewer may do: no Edit, no Restore. */
	editable?: boolean;
	/** False keeps only Add widget on empty tabs. */
	starterLayout?: boolean;
	/** The tab and filters to show, when the host keeps them (from a link, say). */
	view?: ViewState;
	/** The view changed: `history` says whether Back should undo it (`push`, a drill step) or not. */
	onViewChange?: (view: ViewState, change: ViewChange) => void;
	/** What the host's `decodeView` could not read from a link, so the page says it was left out. */
	linkDropped?: readonly string[];
	/** The link Share copies for a view; by default, this page's address with the view in it. */
	linkFor?: (view: ViewState) => string;
	/**
	 * How tiles sit, read and edited alike: "sheet" (the default) joins them as one ruled sheet,
	 * sharing hairline rules; "cards" keeps each a card of its own, with room between.
	 */
	tiles?: "sheet" | "cards";
	/**
	 * How tall a tile is when it is read: "content" (the default) as tall as what it holds, a
	 * table's first rows or a list, its row on the grid with it; "saved" as tall as it was saved,
	 * filling its rows and scrolling inside, for a host whose people arranged the page to a height.
	 */
	tileHeight?: "content" | "saved";
	/**
	 * Options for the dashboard's filter bar, the built-in one's (`pinned`, `shortcuts`, `icons`,
	 * ...): `filterBar={{ shortcuts: false }}` on a page with keys of its own. A bar of your own
	 * (`components.FilterBar`) is handed them as props too. False for a host with filters and dates
	 * of its own: no bar, and nothing in the edit bar's menu that edits one.
	 */
	filterBar?: FilterBarOptions | false;
	/**
	 * The dashboard's header. A component is drawn in the built-in one's place, and in the edit
	 * bar's: it is handed the document, what edits it and the filter bar, and reads what editing
	 * is at with `useDashboardEditor`. False leaves out the header and the dates under the tabs,
	 * for a host page that draws its own around the board.
	 */
	header?: boolean | ComponentType<DashboardHeaderProps>;
	/** What Add widget opens, in place of the list of components: a library of the host's own. */
	addWidget?: ComponentType<AddWidgetProps>;
	/**
	 * What the host adds to the builder a chart is made in: its saved measures, its own pickers.
	 * Or `{ page }`: a page of its own that widgets are built on, saved into the draft by the board.
	 */
	builder?: BuilderChoice;
	/**
	 * Opens the viewer's draft as the dashboard loads, where they may edit it: for a page that
	 * opens a dashboard to edit, as Explore's Add to dashboard and Save to tile do.
	 */
	startEditing?: boolean;
	/** A tile to bring into view as the dashboard opens, its Edit focused once editing: one just added. */
	inView?: string;
	/**
	 * Gives every tile an Explore action, after Rows and CSV, where the viewer may ask free
	 * questions of its source: the tile as a free query that reads the same numbers under the
	 * dashboard's filters and the viewer's picks (`exploreFrom`), and where it came from, to hand
	 * to `<Explore>`.
	 */
	onExplore?: OnExplore;
} & DashboardEvents &
	DashboardDrillProps;

/** What a host's own header is given. Its actions are the same ones for the dashboard's life. */
export type DashboardHeaderProps = {
	dashboardId: string;
	/** What is on the page: the draft while editing. */
	doc: Doc;
	editor: EditorActions;
	/** The filter bar, to put where the header wants it. */
	filters: ReactNode;
};

/** What a host's own Add widget panel is given. */
export type AddWidgetProps = {
	/** Adds a component by its kind's name, or with none opens the builder on a new chart; `w` in columns of 12. */
	onAdd: (kind?: string, w?: number) => void;
	/** Adds a widget the host made whole: a saved one, one of a template's. */
	onPlace: (made: MadeWidget) => void;
	onClose: () => void;
};

/** Focuses what opened the builder once the dashboard is back: the tile's Edit, or Add widget. */
function focusOpener(widgetId: string | undefined) {
	requestAnimationFrame(() => {
		const tile =
			widgetId === undefined
				? null
				: document.querySelector<HTMLElement>(
						`.dd-cell[data-widget="${CSS.escape(widgetId)}"] .dd-tile-edit`,
					);
		(tile ?? document.querySelector<HTMLElement>("[data-focus-after]"))?.focus();
	});
}

/**
 * One dashboard. Everything drawn in it, the builder's preview too, shares one book of series
 * colours, kept for as long as this dashboard is shown.
 */
export function Dashboard(props: DashboardProps) {
	const slots = useSeriesSlots(props.id);
	return (
		<SeriesSlotsContext.Provider value={slots}>
			{/* Keyed by dashboard: another dashboard's notes wait for its own document again. */}
			<DashboardNotes
				key={props.id}
				dashboardId={props.id}
				afterBoard
				refreshKey={props.refreshKey}
			>
				<Board key={props.id} {...props} />
			</DashboardNotes>
		</SeriesSlotsContext.Provider>
	);
}

/** Whether a dashboard is not to be drawn whatever was read of it: refused, gone, or unread. */
const closedOff = ({ tiles, missing, error }: ReturnType<typeof useBoard>) =>
	tiles.denial !== undefined || missing || error;

/** What stands in a dashboard's place while there is none to draw. */
function NotShown({ board }: { board: ReturnType<typeof useBoard> }) {
	const { messages } = useDashboards();
	if (board.tiles.denial !== undefined) return <Refused message={board.tiles.denial} />;
	if (board.missing) return <div className="dd-tile-state">{messages.dashboardMissing}</div>;
	if (board.error) return <LoadFailed onRetry={board.refresh} failure={board.failure} />;
	return <DashboardLoading />;
}

function Board(props: DashboardProps) {
	const root = useRef<HTMLDivElement>(null);
	const board = useBoard(props, root);
	useNotesStart(board.doc !== undefined);
	const editor = useEditing(board, props);
	const { building, fresh, setFresh } = editor;
	const { edit, shown, view } = board;
	const explore = useExploreAction(props.id, props.onExplore, { doc: shown?.doc, view });
	const editing = edit.draft !== undefined;
	const scope = useMemo(
		() => ({
			dashboardId: props.id,
			picks: view.picks,
			...(editing ? { draft: true as const } : {}),
		}),
		[props.id, view.picks, editing],
	);
	const facts = useBoardFacts(props.id, view.picks, shown?.doc);
	if (shown?.tab === undefined || closedOff(board)) return <NotShown board={board} />;
	const tab = shown.tab;
	if (building !== undefined && edit.draft !== undefined)
		return (
			<EditPage
				doc={edit.draft.doc}
				tab={tab}
				edit={edit}
				builder={props.builder}
				{...building}
				onDone={(saved) => {
					editor.setBuilding(undefined);
					setFresh(saved);
					// Cancelled: back to the button that opened it. Saved, the tile takes focus itself.
					if (saved === undefined) focusOpener(building.widgetId);
				}}
			/>
		);
	return (
		<BoardShellContext.Provider value={board.shell}>
			<ScopeContext.Provider value={scope}>
				<BoardFactsContext.Provider value={facts}>
					<DrillScope
						id={props.id}
						board={board}
						drill={props}
						tiles={props.tiles ?? "sheet"}
						panelElsewhere={props.panelIn !== undefined}
					>
						{/* Outside the busy board: a screen reader hears it while the board is busy. */}
						<ShellStatus shell={board.shell} />
						<div className="dd-board" ref={root} aria-busy={board.shell}>
							<Bars board={board} props={props} />
							<NotUpdatedContext.Provider value={board.tiles.notUpdated}>
								<NoneUpdatedContext.Provider value={board.tiles.noneUpdated}>
									<SavedHeightsContext.Provider value={props.tileHeight === "saved"}>
										<ExploreProvider value={explore}>
											<Canvas
												board={board}
												shown={{ ...shown, tab }}
												fresh={fresh}
												onCreated={setFresh}
												editing={editor}
												dashboard={props}
											/>
										</ExploreProvider>
									</SavedHeightsContext.Provider>
								</NoneUpdatedContext.Provider>
							</NotUpdatedContext.Provider>
							<TileRequestStatus
								stale={board.tiles.notUpdated}
								updating={board.tiles.updating}
								unreachable={board.unreachable}
								signedOut={board.signedOut}
							/>
						</div>
						<Side board={board} props={props} onAdd={editor.added} onPlace={editor.placed} />
					</DrillScope>
				</BoardFactsContext.Provider>
			</ScopeContext.Provider>
		</BoardShellContext.Provider>
	);
}

/** While the board shows its host's shell, a screen reader hears that it is loading. */
function ShellStatus({ shell }: { shell: boolean }) {
	const { messages } = useDashboards();
	if (!shell) return null;
	return (
		<p className="dd-sr" role="status">
			{messages.loading}
		</p>
	);
}
