import type { Doc, Tab, TileResult } from "@derive-to/dashboards-core";
import type { Showing } from "./board";
import { useDashboards } from "./context";
import type { DashboardProps } from "./Dashboard";
import { datesKey, datesShown, sharedAnswer, useDatesKept } from "./dates-shown";
import { Grid } from "./Grid";
import { Header } from "./Header";
import { type DatesSaid, SaysDatesContext, useDatesSaid, useSaid } from "./says-dates";
import { Span } from "./Tile";
import type { Board } from "./useBoard";
import { linkTo } from "./view";

function Tabs({
	doc,
	current,
	onSelect,
}: {
	doc: Doc;
	current: Tab;
	onSelect: (id: string) => void;
}) {
	if (doc.tabs.length < 2) return null;
	return (
		<div className="dd-tabs" role="tablist">
			{doc.tabs.map((t) => (
				<button
					key={t.id}
					type="button"
					role="tab"
					aria-selected={t.id === current.id}
					onClick={() => {
						onSelect(t.id);
					}}
				>
					{t.title}
				</button>
			))}
		</div>
	);
}

/** The filters a link carried that this dashboard does not have, named once. */
function Dropped({ names }: { names: readonly string[] }) {
	const { messages } = useDashboards();
	return names.length === 0 ? null : (
		<p className="dd-tile-note" role="status">
			{messages.droppedFromLink(names)}
		</p>
	);
}

/** Whether the tab shown has nothing on it, not even a removed tile. */
const emptyTab = (shown: Showing & { tab: Tab }) =>
	shown.tab.layout.length === 0 && (shown.ghosts ?? []).length === 0;

/** A tab with nothing on it while editing: what to do first. */
function EmptyTab({ onAdd }: { onAdd: () => void }) {
	const { messages } = useDashboards();
	return (
		<div className="dd-empty">
			<p>{messages.emptyTab}</p>
			<button type="button" className="dd-button dd-primary" onClick={onAdd}>
				{messages.addWidget}
			</button>
		</div>
	);
}

/** The zone the server read the tiles in, from any answer's receipt: the host's default included. */
function answeredZone(results: ReadonlyMap<string, TileResult>): string | undefined {
	for (const result of results.values())
		if (!("error" in result)) return result.receipt.calendar.timezone;
	return undefined;
}

/** Whether the dashboard has a control that picks its dates. */
const pickedDates = (doc: Doc) => doc.controls.some((control) => control.kind === "date_range");

/**
 * The host's filter bar (the built-in one by default), told the zone dates are read in and
 * the dates most tiles cover, which its date control says.
 */
function Filters({ board, doc, tab }: { board: Board; doc: Doc; tab: Tab }) {
	const format = useDashboards();
	const Bar = format.components.FilterBar;
	const { picks } = board.view;
	const span = useDatesKept(datesShown(board.tiles, format), datesKey(tab.id, picks));
	return (
		<Bar
			controls={doc.controls}
			picks={picks}
			onChange={board.view.setPicks}
			timezone={doc.scope.timezone ?? answeredZone(board.tiles.results)}
			span={span}
		/>
	);
}

/**
 * The span most tiles cover, said once over the grid, unless the date control says it; the
 * tiles that cover it leave it out.
 */
function DashboardSpan(props: {
	doc: Doc;
	dates: DatesSaid;
	results: ReadonlyMap<string, TileResult>;
}) {
	// Said in the date control when the dashboard has one and the bar drawing it says so.
	const inControl = useSaid(props.dates) && pickedDates(props.doc);
	const one = inControl ? undefined : sharedAnswer(props.results);
	return one === undefined ? null : (
		<div className="dd-span-all">
			<Span result={one} />
		</div>
	);
}

/** The canvas: the header with the filters in it, the tabs, and the grid with its marks. */
export function Canvas(props: {
	board: Board;
	shown: Showing & { tab: Tab };
	fresh: string | undefined;
	onBuild: (b: { widgetId?: string }) => void;
	dashboard: DashboardProps;
}) {
	const { board, shown } = props;
	const { edit, panels, view } = board;
	const add = () => {
		props.onBuild({});
	};
	// The dates are said in the date control when the bar drawing it says it says them, and
	// under the tabs when no bar does: always somewhere, and once.
	const dates = useDatesSaid();
	return (
		<SaysDatesContext.Provider value={dates.claim}>
			<Header
				doc={shown.doc}
				version={board.version}
				unpublished={board.unpublished}
				canEdit={board.canEdit && panels.previewing === undefined}
				waiting={board.waiting}
				edit={edit}
				historyOpen={panels.panel === "history"}
				onAdd={add}
				onHistory={panels.toggleHistory}
				link={() => linkTo(view.current, props.dashboard.linkFor)}
				filters={<Filters board={board} doc={shown.doc} tab={shown.tab} />}
			/>
			<Dropped names={view.dropped} />
			<Tabs doc={shown.doc} current={shown.tab} onSelect={view.setTab} />
			<DashboardSpan doc={shown.doc} dates={dates} results={board.tiles.results} />
			{edit.draft === undefined || !emptyTab(shown) ? null : <EmptyTab onAdd={add} />}
			<Grid
				doc={shown.doc}
				tab={shown.tab}
				edit={edit}
				results={board.tiles.results}
				pending={board.tiles.pending}
				marks={shown.marks}
				ghosts={shown.ghosts}
				highlight={panels.point}
				fresh={props.fresh}
				arrangeable={shown.arrangeable}
				onEdit={(widgetId) => {
					props.onBuild({ widgetId });
				}}
			/>
		</SaysDatesContext.Provider>
	);
}
