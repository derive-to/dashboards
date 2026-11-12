import type { Doc, Picks, Tab, TileResult } from "@derive-dashboards/core";
import { useRef, useState } from "react";
import useSWR from "swr";
import useSWRSubscription from "swr/subscription";
import { useDashboards } from "./context";
import { FilterBar } from "./FilterBar";
import { ScopeContext } from "./scope";
import { Tile } from "./Tile";

type TileAnswers = { results: ReadonlyMap<string, TileResult>; done: boolean };

/**
 * The answers for one tab's tiles under the current picks, filled in as each tile finishes.
 * While new answers load, a tile keeps its last complete answer.
 */
function useTiles(id: string, tab: Tab | undefined, picks: Picks) {
	const { client } = useDashboards();
	const widgetIds = tab?.layout.map((item) => item.widget) ?? [];
	const key = widgetIds.length === 0 ? null : ["dd-tiles", id, tab?.id, widgetIds, picks];
	const live = useSWRSubscription<TileAnswers, Error, typeof key>(key, (_key, { next }) => {
		const controller = new AbortController();
		const results = new Map<string, TileResult>();
		const request = { dashboardId: id, tiles: widgetIds.map((widgetId) => ({ widgetId })), picks };
		const read = async () => {
			try {
				for await (const line of client.tiles(request, controller.signal)) {
					if ("done" in line) {
						next(null, { results, done: true });
						continue;
					}
					const widgetId = widgetIds[line.i] ?? "";
					results.set(widgetId, line.ok ? line.result : { widgetId, error: line.error });
					next(null, { results: new Map(results), done: false });
				}
			} catch (error) {
				if (!controller.signal.aborted)
					next(error instanceof Error ? error : new Error(String(error)));
			}
		};
		void read();
		// SWR calls the returned function to unsubscribe, though its types say the callback returns void.
		// oxlint-disable-next-line typescript/strict-void-return
		return () => {
			controller.abort();
		};
	});
	const settled = useRef<ReadonlyMap<string, TileResult>>(new Map());
	if (live.data?.done === true) settled.current = live.data.results;
	const current = live.data?.results ?? new Map<string, TileResult>();
	const results = new Map([...settled.current, ...current]);
	const pending = new Set(widgetIds.filter((w) => !current.has(w)));
	return { results, pending: live.error === undefined ? pending : new Set<string>() };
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
	pending,
}: {
	doc: Doc;
	tab: Tab;
	results: ReadonlyMap<string, TileResult>;
	pending: ReadonlySet<string>;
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
							widgetId={item.widget}
							widget={widget}
							result={results.get(item.widget)}
							loading={pending.has(item.widget)}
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
	const { client, messages } = useDashboards();
	const [picks, setPicks] = useState<Picks>({});
	const [tabId, setTabId] = useState<string>();
	const dashboard = useSWR(["dd-dashboard", id], () => client.dashboard(id));
	const doc = dashboard.data?.document;
	const tab = doc?.tabs.find((t) => t.id === tabId) ?? doc?.tabs[0];
	const { results, pending } = useTiles(id, tab, picks);
	if (dashboard.error !== undefined) {
		return (
			<div className="dd-tile-error" role="alert">
				{messages.dashboardFailed}
			</div>
		);
	}
	if (doc === undefined || tab === undefined)
		return <div className="dd-dashboard" aria-busy="true" />;
	return (
		<ScopeContext.Provider value={{ dashboardId: id, picks }}>
			<div className="dd-dashboard">
				<header className="dd-header">
					<h2 className="dd-title">{doc.meta.title}</h2>
					{doc.meta.description === undefined ? null : (
						<p className="dd-description">{doc.meta.description}</p>
					)}
				</header>
				<Tabs doc={doc} current={tab} onSelect={setTabId} />
				<FilterBar controls={doc.controls} picks={picks} onChange={setPicks} />
				<Grid doc={doc} tab={tab} results={results} pending={pending} />
			</div>
		</ScopeContext.Provider>
	);
}
