import type { Kinds } from "../kinds/registry";
import { MAX_TILES_PER_REQUEST, type OpenTab, type TileRequest } from "../types/api";
import { readingOrder } from "./stacked";
import type { Doc, Widget } from "./types";

/** A tab's tiles in the two parts a request asks for them in. */
type TileParts = { tiles: readonly TileRequest[]; after: readonly TileRequest[] };

const NO_TILES: TileParts = { tiles: [], after: [] };

/**
 * The queries a widget's tile reads, needed ones first: those its kind asks for and it has, or
 * "main" for a kind this server was not told of. None for a widget that draws itself.
 */
export function queriesRead(kinds: Kinds, widget: Widget): string[] {
	const asked = kinds.get(widget.kind)?.queries;
	const names =
		asked === undefined
			? ["main"]
			: Object.keys(asked).toSorted(
					(a, b) => Number(asked[a] === "optional") - Number(asked[b] === "optional"),
				);
	return names.filter((name) => Object.hasOwn(widget.queries, name));
}

const requestsOf = (kinds: Kinds, doc: Doc, id: string): TileRequest[] => {
	const widget = Object.hasOwn(doc.widgets, id) ? doc.widgets[id] : undefined;
	return widget === undefined
		? []
		: queriesRead(kinds, widget).map((query) =>
				query === "main" ? { widgetId: id } : { widgetId: id, query },
			);
};

/** As many of the widgets, from the first, as fit in `room` requests: a widget is asked for whole. */
function fitting(each: readonly (readonly TileRequest[])[], room: number): TileRequest[] {
	const taken: TileRequest[] = [];
	for (const requests of each) {
		if (taken.length + requests.length > room) break;
		taken.push(...requests);
	}
	return taken;
}

/**
 * The tiles an opening that names a tab reads with it: the tab's first `first` widgets in
 * reading order, then the next `after` of them. A tab the document does not have reads none, so
 * a link to one that was taken away still opens the dashboard.
 */
export function tilesToOpen(kinds: Kinds, doc: Doc, wanted: OpenTab): TileParts {
	const tab =
		wanted.id === undefined ? doc.tabs[0] : doc.tabs.find((each) => each.id === wanted.id);
	if (tab === undefined) return NO_TILES;
	const each = readingOrder(tab.layout)
		.map((item) => requestsOf(kinds, doc, item.widget))
		.filter((requests) => requests.length > 0);
	const tiles = fitting(each.slice(0, wanted.first), MAX_TILES_PER_REQUEST);
	const rest = each.slice(wanted.first, wanted.first + (wanted.after ?? 0));
	return { tiles, after: fitting(rest, MAX_TILES_PER_REQUEST - tiles.length) };
}
