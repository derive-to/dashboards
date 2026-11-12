import type { DimensionId, MeasureId, OwnDimensionId, SourceNameOf } from "../model/define";
import type { Model, Unit } from "../model/types";
import type {
	IanaZone,
	IsoInstant,
	Issue,
	JoinName,
	Primitive,
	SourceName,
	WeekStart,
} from "../types/primitives";
import type { BoundFilter, Leaf, NodeId, Op, StoredFilter, WireFilter } from "./filter";

export type Grain = "hour" | "day" | "week" | "month" | "quarter" | "year";

export type RelativeRange = {
	last: number;
	unit: Grain;
	/** True: the last unit is the current, partial one. False: only complete units. */
	includeCurrent: boolean;
};
/** `from` is inclusive and `to` is exclusive. */
export type ExplicitRange = { from: IsoInstant; to: IsoInstant };
export type DateRange = RelativeRange | ExplicitRange;

/** The instants a range resolved to for one request. */
export type ResolvedRange = { from: IsoInstant; to: IsoInstant };

export type Calendar = { timezone: IanaZone; weekStart: WeekStart; fiscalYearStartMonth: number };

export type MeasureAlias = `m${number}`;
export type DimensionAlias = `d${number}`;
export type CalcAlias = `c${number}`;

/** A formula over a query's own measure and calc aliases. */
export type FormulaNode =
	| { ref: MeasureAlias | CalcAlias }
	| { lit: number }
	| { op: "+" | "-" | "*" | "/"; args: readonly [FormulaNode, FormulaNode] };

export type Format = "number" | "percent" | "currency" | "duration";

/**
 * A function over a whole calc, read after the groups are known. `share`: the calc as a
 * percent of the same calc over every row (of its time bucket, with a grain), so a limit never
 * changes it. `change`: the percent change from the comparison period; for a calc formatted as
 * a percent, the change in points.
 */
export type FormulaFn = "share" | "change";

/**
 * A dimension's own top N: its values ranked alone over the whole range by the query's order,
 * the rest left out, or with `other` returned as `segmentOther`. A chart's segments.
 */
export type DimensionCut = { limit?: number; other?: boolean };

/**
 * The query that runs. A stored query is this plus editing ids.
 *
 * `kind` is the query's type. The first release has one: group and aggregate the rows of one
 * fact source. The tag is there so later kinds are additions, not a change to stored data.
 */
export type WireQuery = {
	kind: "aggregate";
	source: SourceName;
	/** 1 to 20, all own measures of `source`, as `source.measure`. */
	measures: readonly {
		as: MeasureAlias;
		measure: string;
		filter?: WireFilter;
		label?: string;
	}[];
	/** 0 to 10: own (`source.dim`) or one hop away (`source.join.dim`). */
	dimensions?: readonly ({ as: DimensionAlias; member: string } & DimensionCut)[];
	time?: {
		dimension: string;
		grain?: Grain;
		range: DateRange;
		compare?: "previous_period" | "previous_year";
	};
	filters?: WireFilter;
	calc?: readonly { as: CalcAlias; formula: FormulaNode; fn?: FormulaFn; format?: Format }[];
	/** With a limit and no order, the default is the first measure descending, then the keys. */
	order?: readonly { by: MeasureAlias | CalcAlias | DimensionAlias; dir: "asc" | "desc" }[];
	/** The top N groups of the non-time dimensions, ranked over the whole range. */
	limit?: number;
	other?: boolean;
	total?: boolean;
	fill?: "zero" | "none";
};

/** A filter whose leaves may only name dimensions that `S` can reach. */
export type TypedFilter<M extends Model, S extends SourceNameOf<M>> =
	| { all: readonly TypedFilter<M, S>[] }
	| { any: readonly TypedFilter<M, S>[] }
	| { not: TypedFilter<M, S> }
	| Leaf<DimensionId<M, S>>
	| { some: { join: JoinName; where: WireFilter } }
	| { none: { join: JoinName; where: WireFilter } };

/** A `WireQuery` whose source, measures, dimensions and filters are narrowed to the model's ids. */
export type TypedQuery<M extends Model> = {
	[S in SourceNameOf<M>]: Omit<
		WireQuery,
		"source" | "measures" | "dimensions" | "time" | "filters"
	> & {
		source: S;
		measures: readonly {
			as: MeasureAlias;
			measure: MeasureId<M, S>;
			filter?: TypedFilter<M, S>;
			label?: string;
		}[];
		dimensions?: readonly ({ as: DimensionAlias; member: DimensionId<M, S> } & DimensionCut)[];
		time?: {
			dimension: OwnDimensionId<M, S>;
			grain?: Grain;
			range: DateRange;
			compare?: "previous_period" | "previous_year";
		};
		filters?: TypedFilter<M, S>;
	};
}[SourceNameOf<M>];

export type EntryId = string;

/**
 * The form a document holds: every measure, dimension, calc and order entry has an editing
 * id, references between entries use those ids, and filters carry node ids.
 */
export type StoredQuery = {
	kind: "aggregate";
	source: SourceName;
	measures: readonly {
		id: EntryId;
		measure: string;
		filter?: StoredFilter;
		label?: string;
	}[];
	dimensions?: readonly ({ id: EntryId; member: string } & DimensionCut)[];
	time?: WireQuery["time"];
	filters?: StoredFilter;
	calc?: readonly { id: EntryId; formula: StoredFormulaNode; fn?: FormulaFn; format?: Format }[];
	order?: readonly { id: EntryId; by: EntryId; dir: "asc" | "desc" }[];
	limit?: number;
	other?: boolean;
	total?: boolean;
	fill?: "zero" | "none";
};

export type StoredFormulaNode =
	| { ref: EntryId }
	| { lit: number }
	| { op: "+" | "-" | "*" | "/"; args: readonly [StoredFormulaNode, StoredFormulaNode] };

export type ControlId = string;

/** What a viewer may change on a dashboard. Picks are validated against these. */
export type Control = { id: ControlId; label: string } & (
	| {
			kind: "filter";
			member: string;
			ops: readonly Op[];
			values?: "lookup" | readonly Primitive[];
			multi: boolean;
	  }
	| { kind: "date_range"; min?: DateRange; max?: DateRange; presets: readonly RelativeRange[] }
	| { kind: "variable"; variable: string }
);

export type Picks = Record<
	ControlId,
	{ op: Op; values: readonly Primitive[] } | DateRange | Primitive
>;

/** Names a stored query to run. The server reads the query from the document, never the client. */
export type TileRef = {
	dashboardId: string;
	/** An expectation, not a choice: a mismatch with the current version is a conflict. */
	version?: number;
	widgetId: string;
	/** Defaults to "main". */
	query?: string;
	picks?: Picks;
	/** A draft tile names the exact draft snapshot it runs against. */
	draft?: { generation: number; revision: number };
};

/** Exact numbers travel as strings, so they never pass through a JavaScript number. */
export type Cell = string | number | boolean | null | { t: "int" | "decimal"; v: string };

export type ResultColumn = {
	as: string;
	id?: EntryId;
	label: string;
	type: "string" | "number" | "boolean" | "time" | "int" | "decimal" | "float";
	unit?: Unit;
	/** On the time bucket column: the grain its labels name. */
	grain?: Grain;
};

/** A column of a records page: the member it shows, labelled and typed from the model. */
export type RecordColumn = { member: string; label: string; type: ResultColumn["type"] };

export type ScopeCoverage = { applied: readonly NodeId[]; dropped: readonly NodeId[] };

export type Receipt = {
	queryHash: string;
	provider: string;
	trust: "builtin" | "external";
	sources: readonly SourceName[];
	/** "base" or "cache" today. An open set: do not switch on it exhaustively. */
	answeredBy: string;
	cache: "hit" | "stale" | "miss" | "off";
	range?: ResolvedRange;
	calendar: Calendar;
	dataThrough: IsoInstant;
	computedAt: IsoInstant;
	consistency: "snapshot" | "statement" | "mixed";
	durationMs: number;
	rowsReturned: number;
	filter: BoundFilter;
	coverage: ScopeCoverage;
	warnings: readonly Issue[];
};

/** Row sets: one row per group, per time bucket and per partition value. */
export type ResultLevels = {
	rows: readonly (readonly Cell[])[];
	totals?: readonly (readonly Cell[])[];
	other?: readonly (readonly Cell[])[];
	/**
	 * With a dimension's `other`: the values its limit left out, as one group per remaining key,
	 * in the rows' layout with that dimension's cell null.
	 */
	segmentOther?: readonly (readonly Cell[])[];
};

export type Result = ResultLevels & {
	columns: readonly ResultColumn[];
	compare?: ResultLevels & { range: ResolvedRange };
	status: "complete" | "truncated";
	receipt: Receipt;
};
