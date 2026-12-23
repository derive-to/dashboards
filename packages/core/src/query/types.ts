import type { DimensionId, MeasureId, OwnDimensionId, SourceNameOf } from "../model/define";
import type { Better, Model } from "../model/types";
import type {
	IanaZone,
	IsoInstant,
	JoinName,
	Primitive,
	SourceName,
	WeekStart,
} from "../types/primitives";
import type { Leaf, NodeId, Op, StoredFilter, WireFilter } from "./filter";

export type Grain = "minute" | "hour" | "day" | "week" | "month" | "quarter" | "year";

export type RelativeRange = {
	last: number;
	unit: Grain;
	/** True: the last unit is the current, partial one. False: only complete units. */
	includeCurrent: boolean;
	/**
	 * Counted back from the end of today (of this minute, for a minute or an hour), not from where
	 * a unit starts: at 10:42 the last hour runs from 9:43, not from 10:00.
	 */
	rolling?: true;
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

/**
 * The row a formula ref reads instead of the group's own: `total`, every row of the range;
 * `bucket`, every row of the group's time bucket (the range without a grain); `previous`, the
 * group's row in the comparison period. A limit never changes any of them.
 */
export type RefOf = "total" | "bucket" | "previous";

/** A formula over a query's own entries, named by `R`: aliases on the wire, editing ids stored. */
export type Formula<R extends string> =
	| { ref: R; of?: RefOf }
	| { lit: number }
	| { op: "+" | "-" | "*" | "/"; args: readonly [Formula<R>, Formula<R>] }
	| { op: "abs"; args: readonly [Formula<R>] };

/** A formula over a query's own measure and calc aliases. */
export type FormulaNode = Formula<MeasureAlias | CalcAlias>;

/**
 * How a calc's value reads: `percent` is in percent points (42.5 is 42.5%), `duration` in
 * seconds, `currency` in the one unit its measures share.
 */
export type Format = "number" | "percent" | "currency" | "duration";

/**
 * The period a query is compared with: the one before it, the same one a year before, or the
 * same span moved back by a count of units (four weeks back, two months back).
 */
/** The most units back a comparison reads. */
export const COMPARE_BACK_MOST = 3660;

export type Compare =
	| "previous_period"
	| "previous_year"
	| { back: number; unit: Exclude<Grain, "minute" | "hour"> };

/** The unit a duration is written in, where a person picks one. */
export type DurationUnit = "day" | "hour" | "minute" | "second";

/**
 * How a person asks an entry's values to be written, over what the library would choose: the
 * decimal places they are written to, and the unit a duration is written in.
 */
export type WrittenAs = {
	/** 0 to 6 decimal places, kept though a value comes to a whole one. */
	places?: number;
	/** The one unit a duration is written in, whatever its size. */
	durationUnit?: DurationUnit;
};

/**
 * A calc: its formula, how its value reads, its label, and which way a change of it is for the
 * better. A calc's `better` is its own, never read from the measures it uses: a formula can turn
 * the sign around (previous minus current).
 */
export type CalcEntry<Id extends string, F, As extends string = Id> = {
	id: Id;
	formula: F;
	format?: Format;
	label?: string;
	better?: Better;
	/**
	 * An entry this calc reads as (its unit, its percent of one, its duration), for a calc that
	 * reads no entry itself: a figure typed beside a measure, read in that measure's terms. It
	 * names an entry before it, and a calc's own `format` comes first.
	 */
	readsAs?: As;
} & WrittenAs;

/**
 * A dimension's own top N (a chart's segments), ranked alone over the whole range by `rankBy`
 * (default: the first measure, descending); with `other`, the rest return marked Other.
 */
/** Values a query gives a member or its source, by the parameter's name (`ParamDefs`). */
export type Params = Readonly<Record<string, string | number | boolean>>;

export type DimensionCut<R extends string = MeasureAlias | CalcAlias> = {
	limit?: number;
	other?: boolean;
	rankBy?: { by: R; dir: "asc" | "desc" };
};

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
	measures: readonly ({
		id: MeasureAlias;
		measure: string;
		filter?: WireFilter;
		label?: string;
		params?: Params;
	} & WrittenAs)[];
	/**
	 * 0 to 10: own (`source.dim`) or one hop away (`source.join.dim`). A `label` names the
	 * column in the person's words, as a measure's does; without one it is the field's own.
	 */
	dimensions?: readonly ({
		id: DimensionAlias;
		member: string;
		label?: string;
		params?: Params;
	} & DimensionCut)[];
	time?: {
		dimension: string;
		grain?: Grain;
		range: DateRange;
		compare?: Compare;
		/**
		 * With a grain: also answer the query without its grain, over the same range and in the
		 * same read, beside the rows (`Result.whole`): each group over the whole range, as a
		 * headline beside its weeks. Refused without a grain.
		 */
		whole?: true;
	};
	filters?: WireFilter;
	calc?: readonly CalcEntry<CalcAlias, FormulaNode, MeasureAlias | CalcAlias>[];
	/** With a limit and no order, the default is the first measure descending, then the keys. */
	order?: readonly { by: MeasureAlias | CalcAlias | DimensionAlias; dir: "asc" | "desc" }[];
	/** The top N groups of the non-time dimensions, ranked over the whole range. */
	limit?: number;
	other?: boolean;
	total?: boolean;
	fill?: "zero" | "none";
	/** Values for the source's parameters (`SourceDef.params`). */
	params?: Params;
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
		measures: readonly ({
			id: MeasureAlias;
			measure: MeasureId<M, S>;
			filter?: TypedFilter<M, S>;
			label?: string;
			params?: Params;
		} & WrittenAs)[];
		dimensions?: readonly ({
			id: DimensionAlias;
			member: DimensionId<M, S>;
			label?: string;
			params?: Params;
		} & DimensionCut)[];
		time?: {
			dimension: OwnDimensionId<M, S>;
			grain?: Grain;
			range: DateRange;
			compare?: Compare;
			whole?: true;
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
	measures: readonly ({
		id: EntryId;
		measure: string;
		filter?: StoredFilter;
		label?: string;
		params?: Params;
	} & WrittenAs)[];
	dimensions?: readonly ({
		id: EntryId;
		member: string;
		label?: string;
		params?: Params;
	} & DimensionCut<EntryId>)[];
	time?: WireQuery["time"];
	filters?: StoredFilter;
	/**
	 * `typedFor`: the display option a builder typed this calc's one number for (a number's
	 * target). Only such a calc is the builder's to change or remove; it never reaches the wire.
	 */
	calc?: readonly (CalcEntry<EntryId, StoredFormulaNode> & { typedFor?: string })[];
	order?: readonly { id: EntryId; by: EntryId; dir: "asc" | "desc" }[];
	limit?: number;
	other?: boolean;
	total?: boolean;
	fill?: "zero" | "none";
	params?: Params;
};

export type StoredFormulaNode = Formula<EntryId>;

export type ControlId = string;

/** What a viewer may change on a dashboard. Picks are validated against these. */
export type Control = { id: ControlId; label: string } & (
	| {
			kind: "filter";
			member: string;
			/**
			 * The same field on other sources, where several each carry their own (a plan on
			 * sessions, on invoices, on saves). A pick narrows a tile through the first of
			 * `member` and these that the tile's source can read, so one control reaches the
			 * tiles of every source that has the field, and is dropped only where none does.
			 * The control's values, its type and its label are `member`'s.
			 */
			also?: readonly string[];
			ops: readonly Op[];
			values?: "lookup" | readonly Primitive[];
			multi: boolean;
	  }
	| { kind: "date_range"; min?: DateRange; max?: DateRange; presets: readonly RelativeRange[] }
	/**
	 * The viewer's own filter, written in a host's filter bar: a filter for each source, ANDed
	 * into every tile of that source as the dashboard's own filter is (`Scope.bySource`). Its
	 * pick is `SourceFilters`.
	 */
	| { kind: "filters" }
);

/** A filter for each source: a `filters` control's pick, the viewer's own `Scope.bySource`. */
export type SourceFilters = { bySource: Readonly<Record<SourceName, WireFilter>> };

export type Picks = Record<
	ControlId,
	{ op: Op; values: readonly Primitive[] } | DateRange | SourceFilters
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

/** Which of a dashboard's filter nodes reached a tile's query, and which did not apply. */
export type ScopeCoverage = { applied: readonly NodeId[]; dropped: readonly NodeId[] };
