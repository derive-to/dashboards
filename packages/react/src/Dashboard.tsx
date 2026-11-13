import type { Doc, LayoutItem, Picks, Tab, TileResult } from "@derive-dashboards/core";
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { useDashboards } from "./context";
import { type DraftEditor, useDraft } from "./draft";
import { BuildPage, DraftBar, EditButton, TileActions } from "./Editing";
import { FilterBar } from "./FilterBar";
import { ScopeContext } from "./scope";
import { Tile } from "./Tile";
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

type GridProps = {
	doc: Doc;
	tab: Tab;
	results: ReadonlyMap<string, TileResult>;
	pending: ReadonlySet<string>;
	edit: DraftEditor;
	onEdit: (widgetId: string) => void;
	/** The widget just added or changed: brought into view and marked for a moment. */
	fresh?: string | undefined;
};

/** One widget in its place on the grid; while editing, with its Edit and Remove. */
function Cell({ item, ...grid }: GridProps & { item: LayoutItem }) {
	const widget = grid.doc.widgets[item.widget];
	const fresh = grid.fresh === item.widget;
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const still =
			typeof globalThis.matchMedia === "function" &&
			globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
		if (fresh)
			ref.current?.scrollIntoView?.({ block: "nearest", behavior: still ? "auto" : "smooth" });
	}, [fresh]);
	if (widget === undefined) return null;
	const place = {
		gridColumn: `${item.x + 1} / span ${item.w}`,
		gridRow: `${item.y + 1} / span ${item.h}`,
	};
	const actions =
		grid.edit.draft === undefined ? null : (
			<TileActions
				edit={grid.edit}
				widgetId={item.widget}
				title={widget.title}
				onEdit={() => {
					grid.onEdit(item.widget);
				}}
			/>
		);
	return (
		<div ref={ref} className="dd-cell" data-kind={widget.kind} data-fresh={fresh} style={place}>
			<Tile
				widgetId={item.widget}
				widget={widget}
				result={grid.results.get(item.widget)}
				loading={grid.pending.has(item.widget)}
				controlLabels={new Map(grid.doc.controls.map((c) => [c.id, c.label]))}
				actions={actions}
			/>
		</div>
	);
}

function Grid(props: GridProps) {
	return (
		<div className="dd-grid">
			{props.tab.layout.map((item) => (
				<Cell key={item.widget} item={item} {...props} />
			))}
		</div>
	);
}

function Header({ doc, children }: { doc: Doc; children: React.ReactNode }) {
	return (
		<header className="dd-header">
			<div className="dd-header-row">
				<h2 className="dd-title">{doc.meta.title}</h2>
				{children}
			</div>
			{doc.meta.description === undefined ? null : (
				<p className="dd-description">{doc.meta.description}</p>
			)}
		</header>
	);
}

/** The dashboard as stored, and the viewer's draft of it once they start editing. */
function useDashboard(id: string) {
	const { client } = useDashboards();
	const loaded = useSWR(["dd-dashboard", id], () => client.dashboard(id));
	const edit = useDraft(id, () => void loaded.mutate());
	return {
		error: loaded.error !== undefined,
		doc: edit.draft?.doc ?? loaded.data?.document,
		canEdit: loaded.data?.can.edit === true,
		edit,
	};
}

type BoardProps = Omit<GridProps, "onEdit"> & {
	id: string;
	canEdit: boolean;
	picks: Picks;
	setPicks: (picks: Picks) => void;
	setTabId: (id: string) => void;
	setBuilding: (building: { widgetId?: string }) => void;
};

/** The dashboard itself: the draft bar while editing, the header, tabs, filters and grid. */
function Board({ id, canEdit, picks, setPicks, setTabId, setBuilding, ...grid }: BoardProps) {
	const { doc, tab, edit } = grid;
	const editing = edit.draft !== undefined;
	return (
		<ScopeContext.Provider value={{ dashboardId: id, picks, ...(editing ? { draft: true } : {}) }}>
			<div className="dd-dashboard" data-editing={editing}>
				{editing ? <DraftBar edit={edit} /> : null}
				<Header doc={doc}>
					<EditButton
						edit={edit}
						canEdit={canEdit}
						onAdd={() => {
							setBuilding({});
						}}
					/>
				</Header>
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
 * draft, which only they see, until they publish it. Adding or editing a widget opens the
 * widget builder in the dashboard's place.
 */
export function Dashboard({ id }: { id: string }) {
	const { messages } = useDashboards();
	const [picks, setPicks] = useState<Picks>({});
	const [tabId, setTabId] = useState<string>();
	const [building, setBuilding] = useState<{ widgetId?: string }>();
	const [fresh, setFresh] = useState<string>();
	const { error, doc, canEdit, edit } = useDashboard(id);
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
			fresh={fresh}
			id={id}
			doc={doc}
			tab={tab}
			canEdit={canEdit}
			edit={edit}
			picks={picks}
			setPicks={setPicks}
			setTabId={setTabId}
			setBuilding={setBuilding}
			results={results}
			pending={pending}
		/>
	);
}
