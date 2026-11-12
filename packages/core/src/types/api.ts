import type { Doc } from "../document/types";
import type { Cell, Picks, ResultColumn, ScopeCoverage } from "../query/types";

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

/** Rows are `[bucket?, ...dimensions, ...measures, ...calcs]`, described by `columns`. */
export type TileAnswer = {
	widgetId: string;
	columns: ResultColumn[];
	rows: Cell[][];
	other?: Cell[][];
	totals?: Cell[][];
	compare?: { rows: Cell[][]; totals?: Cell[][]; range: { from: string; to: string } };
	coverage: ScopeCoverage;
	consistency: string;
	/** The viewer can read no row of this tile's source. */
	unreadable?: true;
};

/** One tile's answer, or why it was refused; the other tiles still answer. */
export type TileResult = TileAnswer | { widgetId: string; error: ApiError };

export type TilesResponse = { results: TileResult[] };
