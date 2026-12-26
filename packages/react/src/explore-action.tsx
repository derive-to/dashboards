import type { Doc, MetaResponse, ViewState, Widget } from "@derive-to/dashboards-core";
import { createContext, useContext, useMemo, useRef } from "react";
import useSWR from "swr";
import { metaKey, useDashboards } from "./context";
import type { ExploredFrom } from "./explore/Explore";
import { ScopeContext } from "./scope";
import type { TileAction } from "./tile-actions";

/**
 * A tile's Explore, where the host gave `<Dashboard onExplore>`: which sources the viewer may ask
 * free questions of (those in their `/meta`), and the press that opens a tile there.
 */
type ExploreAction = { reads: (source: string) => boolean; open: (widgetId: string) => void };

const ExploreContext = createContext<ExploreAction | undefined>(undefined);
export const ExploreProvider = ExploreContext.Provider;

/** What `<Dashboard onExplore>` is called with: the tile as a free query, and where it came from. */
export type OnExplore = (widget: Widget, from: ExploredFrom) => void;

/**
 * A tile's Explore for this dashboard, or none where the host gave no `onExplore`. The viewer's
 * meta is read only then, once the dashboard is here: the request that opened it carries it. The tile is made a free query (`exploreFrom`) on the press, by code
 * loaded then, so a reader who never presses it never downloads it. `doc` and `view` are read
 * when pressed, so a new pick does not draw every tile again.
 */
export function useExploreAction(
	dashboardId: string,
	onExplore: OnExplore | undefined,
	now: { doc: Doc | undefined; view: Pick<ViewState, "picks"> },
): ExploreAction | undefined {
	const { reads, contextKey } = useDashboards();
	const isAsked = onExplore !== undefined && now.doc !== undefined;
	const meta = useSWR(isAsked ? metaKey(contextKey) : null, () => reads.meta());
	const latest = useRef({ onExplore, now });
	latest.current = { onExplore, now };
	const data: MetaResponse | undefined = meta.data;
	return useMemo(() => {
		if (data === undefined) return;
		const names = new Set(data.sources.map((s) => s.name));
		const opened = async (widgetId: string) => {
			const { fromTile } = await import("./explore/from-tile");
			const at = latest.current;
			if (at.onExplore === undefined || at.now.doc === undefined) return;
			const explored = fromTile(at.now.doc, { dashboardId, widgetId }, at.now.view, data);
			at.onExplore(explored.widget, explored.from);
		};
		return {
			reads: (source: string) => names.has(source),
			open: (widgetId: string) => void opened(widgetId),
		};
	}, [data, dashboardId]);
}

/**
 * A tile's Explore, after Rows and CSV: offered only where the viewer may ask free questions
 * of every source the tile reads (a dashboard's `view` is not that grant; each of its queries
 * goes to Explore), and not while editing.
 */
export function useTileExplore(widgetId: string, widget: Widget): TileAction | undefined {
	const action = useContext(ExploreContext);
	const editing = useContext(ScopeContext)?.draft === true;
	const { messages } = useDashboards();
	const sources = Object.values(widget.queries).map((query) => query.source);
	if (action === undefined || editing || sources.length === 0) return undefined;
	if (!sources.every((source) => action.reads(source))) return undefined;
	return {
		id: "explore",
		label: messages.explore,
		name: messages.exploreTile(widget.title),
		disabled: false,
		run: () => {
			action.open(widgetId);
		},
	};
}
