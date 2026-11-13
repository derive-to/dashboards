import type { Doc, Picks, Tab } from "@derive-dashboards/core";
import { useState } from "react";
import { useDashboards } from "./context";
import { BuildPage, DraftBar } from "./Editing";
import { FilterBar } from "./FilterBar";
import { Grid, type GridProps } from "./Grid";
import { Header } from "./Header";
import { ScopeContext } from "./scope";
import { type DashboardEvents, useDashboard } from "./useDashboard";
import { useTiles } from "./useTiles";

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

type BoardProps = Omit<GridProps, "onEdit"> & {
	id: string;
	version: number;
	canEdit: boolean;
	waiting: boolean;
	picks: Picks;
	setPicks: (picks: Picks) => void;
	setTabId: (id: string) => void;
	setBuilding: (building: { widgetId?: string }) => void;
	refresh: () => void;
};

/** The dashboard itself: the draft bar while editing, the header, tabs, filters and grid. */
function Board(props: BoardProps) {
	const {
		id,
		version,
		canEdit,
		waiting,
		picks,
		setPicks,
		setTabId,
		setBuilding,
		refresh,
		...grid
	} = props;
	const { doc, tab, edit } = grid;
	const editing = edit.draft !== undefined;
	return (
		<ScopeContext.Provider value={{ dashboardId: id, picks, ...(editing ? { draft: true } : {}) }}>
			<div className="dd-dashboard" data-editing={editing}>
				{editing ? <DraftBar edit={edit} /> : null}
				<Header
					id={id}
					doc={doc}
					version={version}
					canEdit={canEdit}
					waiting={waiting}
					edit={edit}
					onAdd={() => {
						setBuilding({});
					}}
					onRestored={refresh}
				/>
				<Tabs doc={doc} current={tab} onSelect={setTabId} />
				<FilterBar controls={doc.controls} picks={picks} onChange={setPicks} />
				<Grid
					{...grid}
					onEdit={(widgetId) => {
						setBuilding({ widgetId });
					}}
				/>
			</div>
		</ScopeContext.Provider>
	);
}

/**
 * A dashboard by id: its title, filter bar and tiles on a 12-column grid. Picks change the
 * tiles' answers, never the dashboard. Those who may edit it get Edit: changes go to their own
 * draft, which only they see, until they publish it; tiles move and resize by their grip and
 * corner. Adding or editing a widget opens the widget builder in the dashboard's place.
 * History lists the published versions. `editable={false}` shows it read-only; `onPublish`
 * hears each publish; `onRemoved` runs when its maker discards a dashboard that was never
 * published, so the host can open another.
 */
export type DashboardProps = {
	id: string;
	/** False shows it read-only, whatever the viewer may do: no Edit, no Restore. */
	editable?: boolean;
} & DashboardEvents;

export function Dashboard({ id, editable = true, ...events }: DashboardProps) {
	const { messages } = useDashboards();
	const [picks, setPicks] = useState<Picks>({});
	const [tabId, setTabId] = useState<string>();
	const [building, setBuilding] = useState<{ widgetId?: string }>();
	const [fresh, setFresh] = useState<string>();
	const loaded = useDashboard(id, events, editable);
	const { error, doc, edit } = loaded;
	const tab = doc?.tabs.find((t) => t.id === tabId) ?? doc?.tabs[0];
	const { results, pending } = useTiles(id, tab, picks, edit.draft?.revision);
	if (error)
		return (
			<div className="dd-tile-error" role="alert">
				{messages.dashboardFailed}
			</div>
		);
	if (doc === undefined || tab === undefined)
		return <div className="dd-dashboard" aria-busy="true" />;
	if (building !== undefined)
		return (
			<BuildPage
				doc={doc}
				tab={tab}
				edit={edit}
				{...building}
				onDone={(saved) => {
					setBuilding(undefined);
					setFresh(saved);
				}}
			/>
		);
	return (
		<Board
			{...loaded}
			fresh={fresh}
			id={id}
			doc={doc}
			tab={tab}
			picks={picks}
			setPicks={setPicks}
			setTabId={setTabId}
			setBuilding={setBuilding}
			results={results}
			pending={pending}
		/>
	);
}
