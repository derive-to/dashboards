import type { Doc, Picks, Tab, TileResult } from "@derive-dashboards/core";
import { useState } from "react";
import useSWR from "swr";
import { useDashboards } from "./context";
import { FilterBar } from "./FilterBar";
import { Tile } from "./Tile";

/** The answers for one tab's tiles under the current picks; previous answers stay while new ones load. */
function useTiles(id: string, tab: Tab | undefined, picks: Picks) {
	const { client } = useDashboards();
	const widgetIds = tab?.layout.map((item) => item.widget) ?? [];
	const tiles = useSWR(
		widgetIds.length === 0 ? null : ["dd-tiles", id, tab?.id, widgetIds, picks],
		() =>
			client.tiles({ dashboardId: id, tiles: widgetIds.map((widgetId) => ({ widgetId })), picks }),
		{ keepPreviousData: true },
	);
	const results = new Map<string, TileResult>(
		(tiles.data?.results ?? []).map((r) => [r.widgetId, r]),
	);
	return { results, loading: tiles.isLoading || tiles.isValidating };
}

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

function Grid({
	doc,
	tab,
	results,
	loading,
}: {
	doc: Doc;
	tab: Tab;
	results: Map<string, TileResult>;
	loading: boolean;
}) {
	const labels = new Map(doc.controls.map((c) => [c.id, c.label]));
	return (
		<div className="dd-grid">
			{tab.layout.map((item) => {
				const widget = doc.widgets[item.widget];
				if (widget === undefined) return null;
				const place = {
					gridColumn: `${item.x + 1} / span ${item.w}`,
					gridRow: `${item.y + 1} / span ${item.h}`,
				};
				return (
					<div key={item.widget} className="dd-cell" data-kind={widget.kind} style={place}>
						<Tile
							widget={widget}
							result={results.get(item.widget)}
							loading={loading}
							controlLabels={labels}
						/>
					</div>
				);
			})}
		</div>
	);
}

/**
 * A dashboard by id: its title, filter bar and tiles on a 12-column grid. Picks change the
 * tiles' answers, never the dashboard.
 */
export function Dashboard({ id }: { id: string }) {
	const { client } = useDashboards();
	const [picks, setPicks] = useState<Picks>({});
	const [tabId, setTabId] = useState<string>();
	const dashboard = useSWR(["dd-dashboard", id], () => client.dashboard(id));
	const doc = dashboard.data?.document;
	const tab = doc?.tabs.find((t) => t.id === tabId) ?? doc?.tabs[0];
	const { results, loading } = useTiles(id, tab, picks);
	if (dashboard.error !== undefined) {
		return (
			<div className="dd-tile-error" role="alert">
				This dashboard could not be loaded.
			</div>
		);
	}
	if (doc === undefined || tab === undefined)
		return <div className="dd-dashboard" aria-busy="true" />;
	return (
		<div className="dd-dashboard">
			<header className="dd-header">
				<h2 className="dd-title">{doc.meta.title}</h2>
				{doc.meta.description === undefined ? null : (
					<p className="dd-description">{doc.meta.description}</p>
				)}
			</header>
			<Tabs doc={doc} current={tab} onSelect={setTabId} />
			<FilterBar controls={doc.controls} picks={picks} onChange={setPicks} />
			<Grid doc={doc} tab={tab} results={results} loading={loading} />
		</div>
	);
}
