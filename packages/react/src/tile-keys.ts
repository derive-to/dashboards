import { canonical, type Doc, type Picks, type Tab } from "@derive-dashboards/core";

/**
 * Which document the tiles run against: the viewer's draft, what publishing it would make, or
 * an earlier version. Absent: the live dashboard. No revision: a tile's answer changes with
 * what its key holds, not with every edit to the draft.
 */
export type TileSource = { draft: true } | { merged: true } | { at: number } | undefined;

/**
 * What a tile's answer depends on, as one key per widget on the tab: the widget's queries, and
 * for every tile the picks, the source, and the document's scope, lock (in the scope), filter
 * controls and plugin slices. A title, a display, a place or another widget is not in it, so a
 * rename, a move, a resize, or an edit to another tile keeps the answer it has.
 * This is the one place that rule lives.
 */
export function tileKeys(a: {
	dashboardId: string;
	doc: Doc;
	tab: Tab;
	picks: Picks;
	source: TileSource;
}): ReadonlyMap<string, string> {
	const shared = canonical({
		dashboard: a.dashboardId,
		picks: a.picks,
		source: a.source ?? null,
		scope: a.doc.scope,
		controls: a.doc.controls,
		ext: a.doc.ext ?? null,
	});
	return new Map(
		a.tab.layout.map((item) => {
			const queries = canonical(a.doc.widgets[item.widget]?.queries ?? null);
			return [item.widget, `${item.widget}\n${queries}\n${shared}`];
		}),
	);
}
