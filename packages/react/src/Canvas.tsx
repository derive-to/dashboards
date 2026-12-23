import { type Doc, sharedDisplay, type Tab, type TileResult } from "@derive-to/dashboards-core";
import type { ReactNode } from "react";
import type { Showing } from "./board";
import { DEFAULT_RANGE } from "./builder/base";
import { useDashboards } from "./context";
import type { DashboardProps } from "./Dashboard";
import { datesKey, datesShown, sharedWidget, useDatesKept } from "./dates-shown";
import { EmptyTab } from "./EmptyTab";
import { useDashboardEditor } from "./editor";
import type { FilterBarOptions } from "./FilterBar";
import { Grid } from "./Grid";
import { Header } from "./Header";
import { lazyPart } from "./lazy";
import { type DatesSaid, SaysDatesContext, useDatesSaid, useSaid } from "./says-dates";
import { MadeDocContext, TileStepsContext, useSelection, useTileSteps } from "./steps-context";
import { TabStrip } from "./TabStrip";
import type { Board } from "./useBoard";
import type { useEditing } from "./useEditing";
import { BoardHeadedContext, BoardZoneContext } from "./useTiles";
import { linkTo } from "./view";

const SelectBar = lazyPart(async () => (await import("./SelectBar")).SelectBar);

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

/** The zone the server read the tiles in, from any answer's receipt: the host's default included. */
function answeredZone(results: ReadonlyMap<string, TileResult>): string | undefined {
	for (const result of results.values())
		if (!("error" in result)) return result.receipt.calendar.timezone;
	return undefined;
}

/** Whether the dashboard has a control that picks its dates. */
const pickedDates = (doc: Doc) => doc.controls.some((control) => control.kind === "date_range");

/**
 * The dates the dashboard says it is showing: those most of its tiles cover, of the answers to
 * the picks as they are now. Null while they are not known yet; kept through a filter's pick,
 * which changes no dates. One value, for the date control and for the line under the tabs.
 */
function useDatesText(board: Board, tab: Tab) {
	const format = useDashboards();
	return useDatesKept(datesShown(board.tiles, format), datesKey(tab.id, board.view.picks));
}

/**
 * The range a widget's answer is of when the viewer has picked no dates: the dashboard's own,
 * unless the widget keeps its query's (`keepDateRange`) or the dashboard has none.
 */
function ownRange(doc: Doc, widgetId: string) {
	const widget = doc.widgets[widgetId];
	const own = widget?.queries["main"]?.time?.range;
	return sharedDisplay(widget?.display).keepDateRange === true ? own : (doc.scope.dateRange ?? own);
}

/**
 * The dates shown in words, when they are counted back from now ("Last 13 weeks"): what the
 * widget they are read from asks for. The date control says it before the dates while nothing
 * is picked, so a reader knows the dates move with today. Undefined for dates that are fixed,
 * or that the tiles do not share; kept while the tiles wait, as the dates are.
 */
function usePeriodText(board: Board, doc: Doc, tab: Tab) {
	const { messages } = useDashboards();
	const widget = sharedWidget(board.tiles);
	const range = typeof widget === "string" ? ownRange(doc, widget) : undefined;
	const named = range !== undefined && "last" in range ? messages.range(range) : undefined;
	return useDatesKept(widget === null ? null : named, datesKey(tab.id, board.view.picks));
}

/**
 * The host's filter bar (the built-in one by default; none for `false`), told the zone dates are read in and
 * the dates most tiles cover, which its date control says.
 */
function Filters(props: {
	board: Board;
	doc: Doc;
	span: string | null | undefined;
	period: string | null | undefined;
	options: FilterBarOptions | false | undefined;
}) {
	const { board, doc, options } = props;
	const Bar = useDashboards().components.FilterBar;
	return options === false ? null : (
		<Bar
			{...options}
			controls={doc.controls}
			picks={board.view.picks}
			onChange={board.view.setPicks}
			timezone={doc.scope.timezone ?? answeredZone(board.tiles.results)}
			span={props.span}
			period={props.period ?? undefined}
		/>
	);
}

/**
 * The dates most tiles cover, said once over the grid, unless the date control says them; the
 * tiles that cover them leave them out. The same dates the control would say, known as it
 * knows them: nothing while the tiles that could say are still waiting.
 */
function DashboardSpan(props: { doc: Doc; dates: DatesSaid; span: string | null | undefined }) {
	// Said in the date control when the dashboard has one and the bar drawing it says so.
	const inControl = useSaid(props.dates) && pickedDates(props.doc);
	return inControl || typeof props.span !== "string" ? null : (
		<div className="dd-span-all">
			<p className="dd-tile-span">{props.span}</p>
		</div>
	);
}

/** The dashboard's header: the host's own, the built-in one, or none. */
function BoardHeader(props: {
	board: Board;
	dashboard: DashboardProps;
	doc: Doc;
	edit: Board["edit"];
	onAdd: () => void;
	filters: ReactNode;
}) {
	const { board, dashboard, doc, edit, filters } = props;
	const { panels, view, preview } = board;
	const editor = useDashboardEditor(dashboard.id);
	const { header: Own = true } = dashboard;
	if (Own === false) return null;
	if (Own !== true)
		return <Own dashboardId={dashboard.id} doc={doc} editor={editor} filters={filters} />;
	return (
		<Header
			doc={doc}
			version={board.version}
			unpublished={board.unpublished}
			canEdit={board.canEdit && panels.previewing === undefined && !preview.on}
			waiting={board.waiting}
			edit={edit}
			historyOpen={panels.panel === "history"}
			onAdd={props.onAdd}
			onHistory={panels.toggleHistory}
			link={() => linkTo(view.current, dashboard.linkFor)}
			filters={filters}
		/>
	);
}

/** The canvas: the header with the filters in it, the tabs, and the grid with its marks. */
export function Canvas(props: {
	board: Board;
	shown: Showing & { tab: Tab };
	fresh: string | undefined;
	onCreated: (id: string) => void;
	editing: ReturnType<typeof useEditing>;
	dashboard: DashboardProps;
}) {
	const { board, shown } = props;
	const { panels, view, preview } = board;
	// Shown as its readers will see it, a draft is drawn as a dashboard being read.
	const edit = preview.on ? { ...board.edit, draft: undefined } : board.edit;
	const { entry, open } = props.editing;
	const selection = useSelection(shown.tab, edit.draft !== undefined && shown.arrangeable);
	const steps = useTileSteps({
		doc: shown.doc,
		tab: shown.tab,
		edit,
		selection,
		onMade: props.onCreated,
		onAddBelow: (widget) => {
			props.editing.add(undefined, widget);
		},
		onEdit: (widgetId) => {
			open({ widgetId });
		},
	});
	const add = () => {
		props.editing.add();
	};
	// The dates are said in the date control when the bar drawing it says it says them, and
	// under the tabs when no bar does: always somewhere, and once.
	const dates = useDatesSaid();
	const span = useDatesText(board, shown.tab);
	const period = usePeriodText(board, shown.doc, shown.tab);
	const { header: own } = props.dashboard;
	const header = own !== false;
	return (
		<SaysDatesContext.Provider value={dates.claim}>
			<BoardHeader
				board={board}
				dashboard={props.dashboard}
				doc={shown.doc}
				edit={edit}
				onAdd={add}
				filters={
					<Filters
						board={board}
						doc={shown.doc}
						span={span}
						period={period}
						options={props.dashboard.filterBar}
					/>
				}
			/>
			<Dropped names={view.dropped} />
			<TabStrip
				doc={shown.doc}
				current={shown.tab}
				onSelect={view.setTab}
				edit={edit}
				readOnly={panels.previewing !== undefined}
			/>
			{header ? <DashboardSpan doc={shown.doc} dates={dates} span={span} /> : null}
			{!shown.arrangeable || edit.draft === undefined || !emptyTab(shown) ? null : (
				<EmptyTab
					enabled={props.dashboard.starterLayout !== false}
					onCreated={props.onCreated}
					board={board}
					tab={shown.tab.id}
					range={shown.doc.scope.dateRange ?? DEFAULT_RANGE}
					onAdd={add}
				/>
			)}
			<BoardZoneContext.Provider
				value={shown.doc.scope.timezone ?? answeredZone(board.tiles.results)}
			>
				<BoardHeadedContext.Provider value={header}>
					<MadeDocContext.Provider value={edit.made}>
						<TileStepsContext.Provider value={steps}>
							{selection.ids.length === 0 ? null : (
								<SelectBar doc={shown.doc} tab={shown.tab} selection={selection} steps={steps} />
							)}
							<Grid
								doc={shown.doc}
								tab={shown.tab}
								edit={edit}
								results={board.tiles.results}
								pending={board.tiles.pending}
								asked={board.tiles.asked}
								marks={shown.marks}
								ghosts={shown.ghosts}
								highlight={panels.point}
								fresh={props.fresh}
								datesSaid={typeof span === "string"}
								arrangeable={shown.arrangeable}
								selection={selection}
								entry={entry}
								onEdit={(widgetId) => {
									open({ widgetId });
								}}
							/>
						</TileStepsContext.Provider>
					</MadeDocContext.Provider>
				</BoardHeadedContext.Provider>
			</BoardZoneContext.Provider>
		</SaysDatesContext.Provider>
	);
}
