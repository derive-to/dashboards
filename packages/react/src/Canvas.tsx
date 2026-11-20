import type { Doc, Tab, TileResult } from "@derive-to/dashboards-core";
import type { Showing } from "./board";
import { useDashboards } from "./context";
import type { DashboardProps } from "./Dashboard";
import { formatPeriod } from "./format-time";
import { Grid } from "./Grid";
import { Header } from "./Header";
import { Span, sharedSpan, spanKey } from "./Tile";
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

/** The answer of a tile that covers the span most tiles do; none when the tiles share none. */
function sharedAnswer(results: ReadonlyMap<string, TileResult>) {
	const shared = sharedSpan(results);
	return shared === undefined
		? undefined
		: [...results.values()].find((result) => spanKey(result) === shared);
}

/** Whether the dashboard has a control that picks its dates: it is then where the dates are said. */
const pickedDates = (doc: Doc) => doc.controls.some((control) => control.kind === "date_range");

/**
 * The host's filter bar (the built-in one by default), told the zone dates are read in and
 * the dates most tiles cover, which its date control says.
 */
function Filters({ board, doc }: { board: Board; doc: Doc }) {
	const format = useDashboards();
	const Bar = format.components.FilterBar;
	const one = sharedAnswer(board.tiles.results);
	const range = one === undefined || "error" in one ? undefined : one.receipt.range;
	return (
		<Bar
			controls={doc.controls}
			picks={board.view.picks}
			onChange={board.view.setPicks}
			timezone={doc.scope.timezone ?? answeredZone(board.tiles.results)}
			span={
				one === undefined || "error" in one || range === undefined
					? undefined
					: formatPeriod(range, format, one.receipt.calendar.timezone)
			}
		/>
	);
}

/**
 * The span most tiles cover, said once over the grid, on a dashboard with no control that picks
 * its dates (one with such a control says it there); the tiles that cover it leave it out.
 */
function DashboardSpan({ results }: { results: ReadonlyMap<string, TileResult> }) {
	const one = sharedAnswer(results);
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
	return (
		<>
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
				filters={<Filters board={board} doc={shown.doc} />}
			/>
			<Dropped names={view.dropped} />
			<Tabs doc={shown.doc} current={shown.tab} onSelect={view.setTab} />
			{pickedDates(shown.doc) ? null : <DashboardSpan results={board.tiles.results} />}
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
		</>
	);
}
