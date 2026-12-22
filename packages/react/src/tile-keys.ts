import {
	canonical,
	type Doc,
	type Picks,
	readingOrder,
	type Tab,
	tileInputs,
} from "@derive-to/dashboards-core";
import type { Companions } from "./tile-queries";

/**
 * Which document the tiles run against: the viewer's draft, what publishing it would make, or
 * an earlier version. Absent: the live dashboard. No revision: a tile's answer changes with
 * what its key holds, not with every edit to the draft.
 */
/**
 * What a tile runs against: the viewer's draft, the merged result, an earlier version, or the
 * live dashboard at the version the client is showing (a newer one on the server is a 409, so
 * a tile never answers for a document the client does not have).
 */
export type TileSource =
	| { draft: true }
	| { merged: true }
	| { at: number }
	| { version: number }
	| undefined;

/**
 * What a tile's answer depends on, as one key per widget on the tab: core's `tileInputs` (what
 * composing the tile reads), the picks, the source, and the plugin slices a host's hooks may
 * read. A title, a place or another widget is not in it, so a rename, a move, a resize, or an
 * edit to another tile keeps the answer it has.
 */
export function tileKeys(a: {
	dashboardId: string;
	doc: Doc;
	tab: Tab;
	picks: Picks;
	source: TileSource;
	refreshKey?: string | number | undefined;
	/** The host's context the answers are read under (its key). */
	contextKey?: string;
	companions?: Companions;
	/** Widget kinds whose renderer draws itself (`drawsItself`): never asked for. */
	drawsItself?: (kind: string) => boolean;
}): ReadonlyMap<string, string> {
	const shared = canonical({
		dashboard: a.dashboardId,
		picks: a.picks,
		refresh: a.refreshKey ?? null,
		context: a.contextKey ?? "absent",
		source: a.source ?? null,
		ext: a.doc.ext ?? null,
	});
	return new Map(
		readingOrder(a.tab.layout)
			.filter((item) => {
				const kind = a.doc.widgets[item.widget]?.kind;
				return kind === undefined || a.drawsItself?.(kind) !== true;
			})
			.map((item) => {
				const inputs = canonical([
					tileInputs(a.doc, item.widget),
					a.companions?.get(item.widget) ?? [],
				]);
				return [item.widget, `${item.widget}\n${inputs}\n${shared}`];
			}),
	);
}
