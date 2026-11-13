import type { Doc, Tab } from "@derive-dashboards/core";
import type { Showing } from "./board";
import { useDashboards } from "./context";
import type { DashboardProps } from "./Dashboard";
import { FilterBar } from "./FilterBar";
import { Grid } from "./Grid";
import { Header } from "./Header";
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

/** The canvas: header, tabs, filters, and the grid with its marks. */
export function Canvas(props: {
	board: Board;
	shown: Showing & { tab: Tab };
	fresh: string | undefined;
	onBuild: (b: { widgetId?: string }) => void;
	dashboard: DashboardProps;
}) {
	const { messages } = useDashboards();
	const { board, shown } = props;
	const { edit, panels, view } = board;
	return (
		<>
			<Header
				doc={shown.doc}
				version={board.version}
				canEdit={board.canEdit && panels.previewing === undefined}
				waiting={board.waiting}
				edit={edit}
				historyOpen={panels.panel === "history"}
				onAdd={() => {
					props.onBuild({});
				}}
				onHistory={panels.toggleHistory}
				link={() => linkTo(view.current, props.dashboard.linkFor)}
			/>
			{view.dropped.length === 0 ? null : (
				<p className="dd-tile-note" role="status">
					{messages.droppedFromLink(view.dropped)}
				</p>
			)}
			<Tabs doc={shown.doc} current={shown.tab} onSelect={view.setTab} />
			<FilterBar controls={shown.doc.controls} picks={view.picks} onChange={view.setPicks} />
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
