import {
	type Doc,
	exploreFrom,
	type MetaResponse,
	metaReads,
	type ViewState,
	type Widget,
} from "@derive-to/dashboards-core";
import type { ExploredFrom } from "./Explore";

/**
 * A tile as Explore opens it: the free query that reads what the tile showed under these picks
 * (`exploreFrom`, its fields read by the viewer's meta), and where it came from (the dashboard
 * and the tile by name) with what could not come. Loaded when a tile's Explore is first pressed.
 */
export function fromTile(
	doc: Doc,
	at: { dashboardId: string; widgetId: string },
	view: Pick<ViewState, "picks">,
	meta: MetaResponse,
): { widget: Widget; from: ExploredFrom } {
	const { widget, left } = exploreFrom(doc, at.widgetId, view, metaReads(meta));
	const tile = doc.widgets[at.widgetId];
	const names = {
		...(doc.meta.title === "" ? {} : { dashboardTitle: doc.meta.title }),
		...(tile === undefined || tile.title === "" ? {} : { widgetTitle: tile.title }),
	};
	return { widget, from: { ...at, ...names, left } };
}
