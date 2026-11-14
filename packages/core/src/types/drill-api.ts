import type { Drill, DrillField, DrillView, ItemsOff } from "../query/drill/types";
import type { Cell, Grain, Picks, WireQuery } from "../query/types";
import type { RecordColumn, Result } from "../result/types";
import type { Primitive } from "./primitives";

/** A drill into a dashboard's tile, by reference: the tile as `/dashboards/tile` names it. */
export type DashboardDrillBody = {
	dashboardId: string;
	widgetId: string;
	query?: string;
	picks?: Picks;
	version?: number;
	draft?: true;
	merged?: true;
	at?: number;
	drill: Drill;
	view: DrillView;
};

/** A drill into a free query (the widget builder, an agent). */
export type QueryDrillBody = { query: WireQuery; drill: Drill; view: DrillView };

/**
 * A drill's Breakdown or Over time: an answer of its own (each row drillable as a tile's is),
 * the drill's own value of its line (`count`, the mark's value), its share of the step before
 * when the line adds up, and the fields it can be broken down by. `itemsOff` says why its line
 * lists no items, when it does not: a distinct count or a formula.
 */
export type DrillGrouped = Result & {
	by: "breakdown" | "trend";
	unreadable?: true;
	count: Cell;
	share?: number;
	offered: DrillField[];
	/** The field it is broken down by, or the grain it is drawn at. */
	member?: string;
	grain?: Grain;
	itemsOff?: ItemsOff;
};

/** One row behind a drill: its source, its key (by key column), its values (by member). */
export type DrillItem = {
	source: string;
	key: Record<string, Primitive>;
	values: Record<string, Cell>;
};

/**
 * A drill's items: a page of the rows behind it, each with its key, and how many rows there are
 * in all (`count`, read by a plain count of the source; absent when it has none). `columns`
 * says which values each item has, in order, labelled and typed. `next` asks for the page after.
 */
export type DrillItems = {
	by: "items";
	source: string;
	columns: RecordColumn[];
	items: DrillItem[];
	next?: string;
	count?: number;
};

export type DrillAnswer = DrillGrouped | DrillItems;
