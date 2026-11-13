import type { Doc } from "../document/types";
import type { Cell, Picks } from "../query/types";
import type { RecordColumn, Result } from "../result/types";
import type { Issue, Primitive } from "./primitives";
import type { Draft, Published } from "./store";

/** The HTTP contract between the handler and its clients. */

export type ApiError = { code: string; message: string };

/** A member a viewer may use: never a table, column or expression. */
export type MetaMember = {
	id: string;
	label: string;
	type: "string" | "number" | "boolean" | "time" | "int" | "decimal";
	/** A static list of values, or "lookup" when `/meta/values` lists them. */
	values?: readonly Primitive[] | "lookup";
	/** On a measure: how it aggregates ("count", "sum", "ratio" and so on) and its unit. */
	aggregate?: string;
	unit?: string;
};

/** A join a query can group by: `<source>.<join>.<dimension>` names a dimension of `source`. */
export type MetaJoin = { name: string; label: string; source: string };

export type MetaResponse = {
	sources: {
		name: string;
		label: string;
		measures: MetaMember[];
		dimensions: MetaMember[];
		/** Joins to one row each (many to one), whose dimensions a query can group and filter by. */
		joins: MetaJoin[];
	}[];
};

export type DashboardListResponse = {
	/** `unpublished`: the caller's own new dashboard, which only they see until they publish it. */
	dashboards: { id: string; title: string; version: number; unpublished?: true }[];
	/** Whether this viewer may make a new dashboard: `edit` on the tenant, and a store. */
	can: { create: boolean };
};

export type DashboardResponse = {
	id: string;
	version: number;
	document: Doc;
	/** What this viewer may do: edit opens a draft (only with a store); manage changes the lock. */
	can: { edit: boolean; manage: boolean };
	/** The caller's own new dashboard, served from their draft until its first publish. */
	unpublished?: true;
	/** The caller has an open draft of it, waiting to be resumed. */
	hasDraft?: true;
};

/** The viewer's open draft of a dashboard. */
export type DraftResponse = Draft;

/** A publish: the new version, and the newer version it was replayed on, if any. */
export type PublishResponse = Published;

/** A page of a member's or control's values, in code-point order. */
export type ValuesResponse = { values: Primitive[]; more: boolean };

/** A page of the rows behind a tile or a query: its columns, the rows, the next offset. */
export type RecordsResponse = { columns: RecordColumn[]; rows: Cell[][]; next?: number };

/** A free query's answer. */
export type QueryAnswer = Result & { unreadable?: true };

/** One line of the `/query/batch` stream, as `/dashboards/tiles` streams tiles. */
export type QueryLine =
	| { i: number; ok: true; result: QueryAnswer }
	| { i: number; ok: false; error: ApiError }
	| { done: true };

export type ValidateResponse = { issues: Issue[] };

export type TileRequest = { widgetId: string; query?: string };

export type TilesRequest = {
	dashboardId: string;
	tiles: readonly TileRequest[];
	picks?: Picks;
	/** Run the caller's open draft instead of the published version; needs `edit`. */
	draft?: true;
};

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
