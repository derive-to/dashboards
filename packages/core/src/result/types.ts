import type { Unit } from "../model/types";
import type { BoundFilter } from "../query/filter";
import type { Calendar, Cell, Format, Grain, ResolvedRange, ScopeCoverage } from "../query/types";
import type { IsoInstant, Issue, SourceName } from "../types/primitives";

/** The answer's shape: its columns, its rows in one layout, and the receipt of what was read. */

export type ResultColumn = {
	/** The query's id for this column: `m1`, `d1`, `c1`, or `t` for the time bucket. */
	id: string;
	label: string;
	type: "string" | "number" | "boolean" | "time" | "int" | "decimal" | "float";
	unit?: Unit;
	/** On a dimension or the time bucket: the member it groups by, so a click can drill into it. */
	member?: string;
	/** On the time bucket column: the grain its labels name. */
	grain?: Grain;
	/** On a calc's column, or a ratio the model reads as a percent: how its values read. */
	format?: Format;
	/** On a calc that reads the comparison period: a change, shown with its sign (+3.2%). */
	signed?: true;
	/** On a ratio read as a percent: its values are fractions of one (0.55 reads 55%), not points. */
	fraction?: true;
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
	rowsReturned: number;
	filter: BoundFilter;
	coverage: ScopeCoverage;
	warnings: readonly Issue[];
};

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
	/** The comparison period's rows, in the same layout. */
	compare?: { rows: ResultRows; range: ResolvedRange };
	status: "complete" | "truncated";
	receipt: Receipt;
};
