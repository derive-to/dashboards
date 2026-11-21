import type { Model } from "../model/types";
import type { LockEntry } from "../query/compose";
import type { Cuts } from "../query/drill/types";
import type { BoundFilter } from "../query/filter";
import type { Calendar, Cell, ResolvedRange, WireQuery } from "../query/types";
import type { Moment } from "../time/temporal";
import type { SourceName } from "../types/primitives";
import type { Principal } from "../types/viewer";
import type { Unread } from "../value/stored";

export type EngineInput = {
	model: Model;
	query: WireQuery;
	principal: Principal;
	/** Every lock entry of the dashboard and of the link, already bound. */
	locks?: readonly LockEntry<BoundFilter>[];
	required?: readonly { on: SourceName; filter: BoundFilter }[];
	/** The request's now: a `Date` or a Temporal `Instant`. */
	now: Moment;
	calendar: Calendar;
	/**
	 * The most groups or rows one answer returns. Past it the answer is `truncated`: cut in
	 * rank order when the database ranks, empty when ranking needs every group.
	 */
	maxRows?: number;
	/** A range that includes the current unit ends at `now` floored to this many seconds. */
	quantumSeconds?: number;
};

/**
 * With `time.whole`: the answer of the query without its grain (`withoutGrain`), read in the
 * same session. Rows are `[...dimensions, ...measures, ...calcs]`; Other and totals one row each.
 */
export type Whole = {
	rows: Cell[][];
	other?: Cell[][];
	totals?: Cell[][];
	segmentOther?: Cell[][];
};

/** Rows are `[bucket?, ...dimensions, ...measures, ...calcs]`, the layout the oracle uses. */
export type Answer = {
	rows: Cell[][];
	other?: Cell[][];
	totals?: Cell[][];
	/** With `time.whole`: the answer of the query without its grain. */
	whole?: Whole;
	compare?: {
		rows: Cell[][];
		totals?: Cell[][];
		segmentOther?: Cell[][];
		range: { from: string; to: string };
		/** With `time.whole`: the comparison's whole, cut to the groups the main whole has. */
		whole?: Omit<Whole, "other">;
	};
	/** With a dimension's `other`: the values its limit left out. */
	segmentOther?: Cell[][];
	/** Set when the principal can read no row of the fact source: no rows, not zeros. */
	unreadable?: true;
	/** Set when the answer hit `maxRows` and is not every row. */
	truncated?: true;
	/** Stored values left out because they do not read as their column's storage, by column. */
	unread?: readonly Unread[];
};

/** An answer, and what was read to give it: every source the plan touched and the resolved range. */
export type Ran = {
	answer: Answer;
	sources: readonly SourceName[];
	range?: ResolvedRange;
	/** What each dimension's own limit kept; absent when no dimension has one. */
	cuts?: Cuts;
};
