import type { Doc } from "../document/types";
import type { Picks, Result } from "../query/types";

/** The HTTP contract between the handler and its clients. */

export type ApiError = { code: string; message: string };

export type MetaResponse = {
	sources: {
		name: string;
		measures: { id: string; label: string }[];
		dimensions: { id: string; label: string }[];
	}[];
	dashboards: { id: string; title: string }[];
};

export type DashboardResponse = { id: string; version: number; document: Doc };

export type TileRequest = { widgetId: string; query?: string };

export type TilesRequest = { dashboardId: string; tiles: readonly TileRequest[]; picks?: Picks };

/**
 * One tile's answer. Rows are `[bucket?, ...dimensions, ...measures, ...calcs]`, described by
 * `columns`; the receipt says what was read, under which filter, and how fresh it is.
 */
export type TileAnswer = Result & {
	widgetId: string;
	/** The viewer can read no row of this tile's source. */
	unreadable?: true;
};

/** One tile's answer, or why it was refused; the other tiles still answer. */
export type TileResult = TileAnswer | { widgetId: string; error: ApiError };

/**
 * One line of the `/dashboards/tiles` stream. Tiles answer in the order they finish; `i` is the
 * tile's index in the request. The last line is `{ done: true }`; a stream that ends without it
 * was cut off.
 */
export type TileLine =
	| { i: number; ok: true; result: TileAnswer }
	| { i: number; ok: false; error: ApiError }
	| { done: true };
