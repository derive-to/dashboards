import type { ListCan } from "../engine/record-layout";
import type { DrillReason } from "../error/codes";
import type { Noun, NumberFormat, Tone } from "../model/hints";
import type { ItemsOrder } from "../query/drill/items";
import type { DrillCan, DrillField, DrillSemantics, DrillState } from "../query/drill/types";
import type { Cell, Grain, ResolvedRange } from "../query/types";
import type { Receipt, RecordColumn, Result, ResultColumn, TimeBucket } from "../result/types";
import type { Primitive } from "./primitives";

/** Rows of an answer that do not open, each with why (a code a host can translate, and its text). */
export type ClosedRow = { row: number; code: DrillReason; reason: string };

/** One answer as a drill reads it: sealed once, so a click names one of its rows. */
export type SealedAnswer = {
	/** The answer's rows as drawn (their groups, buckets and the kept sets of Other), sealed. */
	answer: string;
	/** The rows that do not open, with why; every other row opens. */
	closed?: ClosedRow[];
};

/**
 * What an answer gives a client to drill with: the execution it ran under (its range, calendar
 * and version, sealed), and the answer itself sealed once (`SealedAnswer`). A click sends back
 * the answer and a row's place (`drillFrom` writes it); the server reads the row's selection
 * from it and answers with the path normalized to one sealed selection per step.
 */
export type AnswerDrill = SealedAnswer & {
	execution: string;
	/** Lines whose individual rows cannot be listed. */
	withoutItems?: string[];
	/** A split line's sealed groups and a representative answer row for each. */
	series?: SealedAnswer & { first: number[] };
	/** The comparison period's rows (`compare.rows`), when there is one. */
	previous?: SealedAnswer;
	/**
	 * With `time.whole`: the answer's whole (`whole.rows`), sealed under the same execution. A
	 * whole row opens the rows its row in the answer without the grain opens: its groups over
	 * the whole range.
	 */
	whole?: SealedAnswer;
	/** The comparison period's whole (`compare.whole.rows`), when there is one. */
	previousWhole?: SealedAnswer;
	/** Why some rows do not open (`code` for a client to word it, `reason` in English). */
	code?: DrillReason;
	reason?: string;
};

/**
 * A drill request: the drill, and for Items the page asked for. `summary: false` says the
 * client already has this path's summary (another view, the next page), so it is not read again.
 */
export type DrillBody = {
	state: DrillState;
	page?: { after?: string; limit?: number };
	summary?: false;
};

/** Whether a drill can show each view, and why not. */
export type DrillAbilities = {
	breakdown: DrillCan;
	trend: DrillCan;
	items: DrillCan;
	explanation: DrillCan;
};

/**
 * The numbers a drill keeps apart: its line's value now (`value`), its value when the chart
 * was drawn (`clicked`, only for the viewer who drew it), how many rows are behind it
 * (`itemCount`), what those rows are, and its share of the step before when its line adds up
 * and no row can be negative.
 */
export type DrillSummary = {
	value: Cell;
	clicked?: Cell;
	itemCount?: Cell;
	/**
	 * For a line that counts only rows whose field is set (an average, a sum): the rows behind
	 * the mark whether or not it is set, so "396 tasks with hours (57 without)" can be said.
	 */
	rows?: Cell;
	/** The field those rows have set, by its label ("Hours"). */
	operand?: string;
	semantics: DrillSemantics;
	/** The line counts rows (a count, not a sum that may equal one): its value is its rows. */
	counted?: true;
	/**
	 * That count has a condition of its own ("Times picked": the offers that were picked), so
	 * it counts some of the source's rows. The source's noun names all of them, and the rows
	 * behind the line are named by the line's own label instead.
	 */
	conditional?: true;
	/** `parent`: of the step before; `tile`: of the whole chart. */
	share?: { value: number; of: "parent" | "tile"; total?: Cell };
	can: DrillAbilities;
	/** The fields Breakdown may group by at this step, first the one it opens on. */
	offered: DrillField[];
	receipt: Receipt;
	/** The line's column: its label, type and unit, to format the value. */
	column?: ResultColumn;
	/** What one row of the source is called, to say how many there are. */
	noun?: Noun;
	/** The window read: the tile's range, or the period before for a mark of it (`previous`). */
	range?: ResolvedRange;
	/** The current tile range when reading its comparison, for naming contiguous periods. */
	followingRange?: ResolvedRange;
	previous?: true;
	/**
	 * The link was drawn by another viewer: nothing it saw travels (no clicked value), and the
	 * counts are of the rows this viewer can see.
	 */
	foreign?: true;
	/** Part of the link was left out: a step this viewer may not open. Never how many rows. */
	omitted?: true;
};

/**
 * One selection of the path as a breadcrumb reads it: its fields and its values. A total (the
 * whole tile, a row's or a column's) is `total`, with no label of its own. A selection of more
 * than one field (a row of several fields, a segment and its Other) lists each in `parts`, one
 * level deep, each with its own label and value; the crumb itself then has `value: null` and a
 * label that joins its parts' ("Offer type · Coupon"). Read `parts` where there are any.
 */
export type DrillCrumb = {
	label: string;
	value: Cell;
	kind?: "group" | "time" | "other" | "total" | "search";
	/** A time step's grain, to name it as the chart does ("Week of Nov 9"). */
	grain?: Grain;
	/** A time step's part read: its own range, marked `partial` as `TimeBucket`s are ("so far"). */
	bucket?: ResolvedRange & Pick<TimeBucket, "partial">;
	parts?: DrillCrumb[];
	/** A mark of the period before. */
	previous?: true;
	/**
	 * A group's value is a moment: a time field read whole, with no grain. The page writes it as a
	 * date and time in the dashboard's zone, as the tile it was opened from does.
	 */
	instant?: true;
};

/** One row behind a drill: its source, an opaque stable id, its key (unless the model hides it) and its values by member. */
export type DrillItem = {
	source: string;
	id: string;
	key?: Record<string, Primitive>;
	values: Record<string, Cell>;
	/** Where it opens in the host's app, from the server's `itemLinks`. */
	link?: string;
};

/** A Breakdown or Over time: an answer, sealed once for its clicks, and the fields offered. */
export type DrillGroupedView = {
	by: "breakdown" | "trend";
	answer: Result & { unreadable?: true };
	drill: SealedAnswer;
	offered: DrillField[];
	member?: string;
	grain?: Grain;
	/** Over time: the range it draws, and the grains it may be drawn at. */
	range?: ResolvedRange;
	grains?: Grain[];
	/** A rolling trend ends at the reporting cutoff, which can precede the receipt's timestamp. */
	throughNow?: boolean;
	/** A Breakdown of the change: each group now (the line), before (`c1`) and its change (`c2`). */
	change?: true;
	/** The field has more values than a Breakdown draws: a search narrows them. */
	searchable?: true;
	search?: string;
	/** A Breakdown of a line that does not add up ranks its groups by their rows (`m<n>`). */
	rankedBy?: string;
};

/** The tile's measures grouped together within a sealed selection. */
export type DrillComparisonView = {
	by: "comparison";
	drill: SealedAnswer;
	thenBy?: DrillField;
	omitted?: true;
} & (
	| { foreign?: never; answer: Result & { unreadable?: true } }
	| {
			foreign: true;
			answer: Omit<Result, "receipt"> & {
				receipt: Omit<Receipt, "queryHash" | "filter">;
				unreadable?: true;
			};
	  }
);

/** A record column as Items show it: with its number format when the model gives one. */
/**
 * A column of Items. `labels` names the values of a field shown as another (a plan id by its
 * plan's name), for the values on this page; a value with no name shows as itself.
 */
export type ItemColumn = RecordColumn & {
	format?: NumberFormat;
	unit?: string;
	labels?: Record<string, string>;
};

/**
 * A page of Items: the columns each item has, labelled and typed; the items; the page after;
 * the field each item shows as its value (a sum's, an average's) and how they are sorted.
 */
export type DrillItemsView = {
	by: "items";
	source: string;
	columns: ItemColumn[];
	items: DrillItem[];
	next?: string;
	value?: string;
	sort: "records" | "value" | "count";
	/** The records order, when `sort` is `records`: "newest first", "by priority". */
	sorted?: ItemsOrder;
	/** The fields the path fixes: the same on every item, so a list does not repeat them. */
	fixed?: string[];
	/** The field that names each item in a list. */
	title?: string;
	/** The field shown as each item's badge, and the tone of each of its values. */
	badge?: { member: string; tones?: Readonly<Record<string, Tone>> };
	/**
	 * A ratio's numerator: its label, how many of the rows it counts, the field that marks each row
	 * it counts, and whether the list shows only those (`only`). Without `flag`, rows carry no
	 * mark, and `unmarked` is set (its reason is `DRILL_REASONS.RATIO_UNMARKED`).
	 */
	numerator?: { label: string; count?: Cell; flag?: string; only?: true; unmarked?: true };
	/** A percentile's fraction (90 for p90), for the marker row. */
	percentile?: number;
	/** A list cut at the row cap: more values exist than it can page through. */
	truncated?: true;
	/** What the whole list can be asked: a search, and a sort by a listed field. */
	can?: ListCan;
};

/** One part of a formula, in its own scope: its value, and its own drill when it has one. */
export type DrillOperand = {
	entry: string;
	scope: "row" | "total" | "bucket" | "previous";
	label: string;
	value: Cell;
	/** The part's own column: its type, unit and format, so its value is written as its tile writes it (a rate as a percent). */
	column?: ResultColumn;
	/** The drill that opens this part on its own, already sealed; absent when it cannot open. */
	state?: DrillState;
	can: DrillCan;
};

/** A formula's parts: each operand with its own scope and value, each drillable on its own. */
export type DrillExplanationView = { by: "explanation"; operands: DrillOperand[] };

/** A drill's answer: its summary, its path as breadcrumbs, its state normalized, and its view. */
export type DrillAnswer = {
	/** Absent for a group comparison or when the request said it already has it (`summary: false`). */
	summary?: DrillSummary;
	path: DrillCrumb[];
	state: DrillState;
	view: DrillGroupedView | DrillComparisonView | DrillItemsView | DrillExplanationView;
};
