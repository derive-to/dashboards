import type { ViewState } from "@derive-to/dashboards-core";
import { useMemo, useRef, useState } from "react";
import { Canvas } from "./Canvas";
import { useDashboards } from "./context";
import { type DashboardDrillProps, DrillScope, type ViewChange } from "./drill/board";
import { BuildPage } from "./Editing";
import type { FilterBarOptions } from "./FilterBar";
import { LoadFailed } from "./LoadFailed";
import { DashboardNotes } from "./notes";
import { Bars, Side } from "./Parts";
import { ScopeContext, SeriesSlotsContext, useSeriesSlots } from "./scope";
import { DashboardLoading, Refused } from "./TileState";
import type { Stale } from "./tile-store";
import { useBoard } from "./useBoard";
import type { DashboardEvents } from "./useDashboard";
import { NotUpdatedContext } from "./useTiles";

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
	/** False shows it read-only, whatever the viewer may do: no Edit, no Restore. */
	editable?: boolean;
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
	 * Options for the dashboard's filter bar, the built-in one's (`pinned`, `shortcuts`, `icons`,
	 * ...): `filterBar={{ shortcuts: false }}` on a page with keys of its own. A bar of your own
	 * (`components.FilterBar`) is handed them as props too.
	 */
	filterBar?: FilterBarOptions;
	/**
	 * False leaves out the dashboard's header (its title, actions and filter bar) and the dates
	 * under the tabs: for a host page that draws its own around the board.
	 */
	header?: boolean;
} & DashboardEvents &
	DashboardDrillProps;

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
 * How many tiles still show their answer to the filters before, while theirs is asked for
 * again: said once for the whole board, for a screen reader, which reads a tile's own note only
 * when it reaches the tile. The region is always there, empty while every tile is current, so
 * the line is heard as it comes. Tiles a sign-in layer turned away are said by the line under it.
 */
function NotUpdatedSaid({ tiles }: { tiles: ReadonlyMap<string, Stale> }) {
	const { messages } = useDashboards();
	const trying = [...tiles.values()].filter((why) => why === "failed").length;
	return (
		<p className="dd-sr-only" role="status">
			{trying === 0 ? "" : messages.tilesNotUpdatedYet(trying)}
		</p>
	);
}

/**
 * The dashboard stays while it cannot be read again, and says why quietly: the server cannot be
 * reached, or a sign-in layer turned the viewer away, where waiting for a connection does not help.
 * It is the board's last child, held at the foot of the view, so its coming moves nothing above.
 */
function BoardStatus({
	unreachable,
	signedOut,
	updating,
}: {
	unreachable: boolean;
	signedOut: boolean;
	updating: boolean;
}) {
	const { messages } = useDashboards();
	if (!unreachable && !signedOut && !updating) return null;
	return (
		<p className="dd-tile-note dd-unreachable" role="status">
			{signedOut
				? messages.dashboardSignedOutShown
				: unreachable
					? messages.dashboardUnreachable
					: messages.updatingTiles}
		</p>
	);
}

/**
 * One dashboard. Everything drawn in it, the builder's preview too, shares one book of series
 * colours, kept for as long as this dashboard is shown.
 */
export function Dashboard(props: DashboardProps) {
	const slots = useSeriesSlots(props.id);
	return (
		<SeriesSlotsContext.Provider value={slots}>
			<DashboardNotes dashboardId={props.id}>
				<Board key={props.id} {...props} />
			</DashboardNotes>
		</SeriesSlotsContext.Provider>
	);
}

function Board(props: DashboardProps) {
	const { messages } = useDashboards();
	const root = useRef<HTMLDivElement>(null);
	const board = useBoard(props, root);
	const [building, setBuilding] = useState<{ widgetId?: string }>();
	const [fresh, setFresh] = useState<string>();
	const { error, edit, shown, view } = board;
	const editing = edit.draft !== undefined;
	const scope = useMemo(
		() => ({
			dashboardId: props.id,
			picks: view.picks,
			...(editing ? { draft: true as const } : {}),
		}),
		[props.id, view.picks, editing],
	);
	if (board.tiles.denial !== undefined) return <Refused message={board.tiles.denial} />;
	if (board.missing) return <div className="dd-tile-state">{messages.dashboardMissing}</div>;
	if (error) return <LoadFailed onRetry={board.refresh} failure={board.failure} />;
	if (shown?.tab === undefined) return <DashboardLoading />;
	const tab = shown.tab;
	if (building !== undefined && edit.draft !== undefined)
		return (
			<BuildPage
				doc={edit.draft.doc}
				tab={tab}
				edit={edit}
				{...building}
				onDone={(saved) => {
					setBuilding(undefined);
					setFresh(saved);
					// Cancelled: back to the button that opened it. Saved, the tile takes focus itself.
					if (saved === undefined) focusOpener(building.widgetId);
				}}
			/>
		);
	return (
		<ScopeContext.Provider value={scope}>
			<DrillScope id={props.id} board={board} drill={props} tiles={props.tiles ?? "sheet"}>
				<div className="dd-board" ref={root}>
					<Bars board={board} props={props} />
					<NotUpdatedContext.Provider value={board.tiles.notUpdated}>
						<Canvas
							board={board}
							shown={{ ...shown, tab }}
							fresh={fresh}
							onBuild={setBuilding}
							dashboard={props}
						/>
					</NotUpdatedContext.Provider>
					<NotUpdatedSaid tiles={board.tiles.notUpdated} />
					<BoardStatus
						updating={board.tiles.updating}
						unreachable={board.unreachable}
						signedOut={board.signedOut}
					/>
				</div>
				<Side board={board} props={props} />
			</DrillScope>
		</ScopeContext.Provider>
	);
}
