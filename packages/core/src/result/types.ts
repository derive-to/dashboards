import type { Better, Unit } from "../model/types";
import type { BoundFilter } from "../query/filter";
import type {
	Calendar,
	Cell,
	DurationUnit,
	Format,
	Grain,
	ResolvedRange,
	ScopeCoverage,
} from "../query/types";
import type { IsoInstant, Issue, SourceName } from "../types/primitives";

/** The answer's shape: its columns, its rows in one layout, and the receipt of what was read. */

/** What a column is: the time bucket, a field the rows are grouped by, a measure, or a calc. */
export type ColumnRole = "time" | "dimension" | "measure" | "calc";

export type ResultColumn = {
	/** The query's id for this column: `m1`, `d1`, `c1`, or `t` for the time bucket. */
	id: string;
	/** What the column is. Read this, never the id's first letter. */
	role: ColumnRole;
	label: string;
	type: "string" | "number" | "boolean" | "time" | "int" | "decimal" | "float";
	unit?: Unit;
	/** On a dimension or the time bucket: the member it groups by, so a click can drill into it. */
	member?: string;
	/** On the time bucket column: the grain its labels name. */
	grain?: Grain;
	/**
	 * On a dimension whose model declares its values: those values, in the model's order. A chart
	 * gives each a colour by its place here, so a value keeps its colour whatever else is drawn.
	 */
	values?: readonly string[];
	/** With `values`: each keeps its place on a grid, with a row or without. */
	everyValue?: true;
	/** On a dimension the model labels: each value's label, for the values in the answer. */
	labels?: Readonly<Record<string, string>>;
	/**
	 * On a calc's column, or a ratio the model reads as a percent: how its values read. A calc
	 * that is one reference and states no format reads as the entry it reads does.
	 */
	format?: Format;
	/**
	 * On a calc that sets the comparison period against something (a change, a difference): shown
	 * with its sign (+3.2%). Never on a calc that is only that period's value, which is a value.
	 */
	signed?: true;
	/**
	 * On a measure or a calc that says which way is better: whether a rise is for the better
	 * (`higher`) or the worse (`lower`). A measure's comes from the model, a calc's from the calc
	 * itself; absent, a change of it is never coloured.
	 */
	better?: Better;
	/** On a ratio read as a percent: its values are fractions of one (0.55 reads 55%), not points. */
	fraction?: true;
	/** On a measure or a calc a person set it on: the decimal places its values are written to. */
	places?: number;
	/** On a duration a person set it on: the one unit its values are written in. */
	durationUnit?: DurationUnit;
	/**
	 * On a measure and a calc: whether its values add up across the parts of a split, so the
	 * parts may be stacked or summed into a whole. A measure says it by the model's merge rule:
	 * true for a count or a sum, false for an average, a rate, a percentile, a minimum, a maximum
	 * or a distinct count. A calc says it by its formula: true for one value that adds up, times
	 * or over a constant (a share of the total); false for a rate, a constant offset, a sum or
	 * difference of two entries (a part may have one and not the other) or a previous value. The
	 * parts are the groups of one time bucket: a share of its bucket adds up across them, not
	 * across the buckets. Absent only on an answer from an older server, which a renderer never
	 * stacks or sums. Read it with `addsUp(column)`, never by itself.
	 */
	additive?: boolean;
};

/** A column of a records page: the member it shows, labelled and typed from the model. */
export type RecordColumn = { member: string; label: string; type: ResultColumn["type"] };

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
	/**
	 * The groups the answer returns: its rows less Other and totals, and with `time.whole` its
	 * whole's groups too. The comparison period's rows are not counted.
	 */
	rowsReturned: number;
	filter: BoundFilter;
	coverage: ScopeCoverage;
	warnings: readonly Issue[];
};

/**
 * One time bucket of an answer, as instants: where a chart draws it on a time axis, and whether
 * its value is whole.
 */
export type TimeBucket = {
	/** The bucket's name: the value of the rows' time column. */
	label: string;
	/** Its first instant. */
	from: IsoInstant;
	/** The first instant of the bucket after it. */
	to: IsoInstant;
	/**
	 * Set when the answer's range covers only part of the bucket, so its value is not the whole
	 * bucket's: the range starts after `from` ("start"), ends before `to` ("end", as the week
	 * still running does), or both.
	 */
	partial?: "start" | "end" | "both";
};

/** The time buckets an answer's rows name, in time order. */
export type TimeAxis = { grain: Grain; buckets: readonly TimeBucket[] };

/** A dimension cell for many values: `other`, those a limit left out; `all`, every one (a total). */
export type Mark = { mark: "other" | "all" };

/** A cell of a result row: a value, or in a dimension column a mark. */
export type ResultCell = Cell | Mark;

/**
 * Every row of an answer in one layout, `[bucket?, ...dimensions, ...measures, ...calcs]`. Other
 * and total rows mark the dimensions they fold. Groups come first in the query's order, then a
 * dimension's Other, then the query's Other, then totals.
 */
export type ResultRows = readonly (readonly ResultCell[])[];

export type Result = {
	rows: ResultRows;
	columns: readonly ResultColumn[];
	/** With a time grain: the buckets the rows name, as instants. */
	time?: TimeAxis;
	/**
	 * With `time.whole`: the answer of this query without its grain, over the same range and
	 * read in the same session, in the layout of the columns without the time column: each
	 * group over the whole range, then a dimension's Other, then Other, then totals. A headline
	 * beside its weeks reads it, never a sum or an average of the buckets. Read it with
	 * `wholeAnswer`. Complete even when the rows are cut at the row cap.
	 */
	whole?: { rows: ResultRows };
	/**
	 * The comparison period's rows, in the same layout, and with a time grain its own buckets.
	 * With `time.whole`, its whole too, cut to the groups the answer's whole has.
	 */
	compare?: {
		rows: ResultRows;
		range: ResolvedRange;
		time?: TimeAxis;
		whole?: { rows: ResultRows };
	};
	/**
	 * `truncated`: cut at the row cap (`ROW_CAP`). `partial`: every row read, but some stored
	 * values did not read as their column's storage and are read as no value (`VALUE_UNREAD`).
	 */
	status: "complete" | "truncated" | "partial";
	receipt: Receipt;
};
