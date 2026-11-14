import type { Noun, Tone } from "../model/hints";
import type { DrillCan, DrillField, DrillSemantics, DrillState } from "../query/drill/types";
import type { Cell, Grain } from "../query/types";
import type { Receipt, RecordColumn, Result, ResultColumn } from "../result/types";
import type { Primitive } from "./primitives";

/**
 * What an answer gives a client to drill with: the execution it ran under, sealed (its range,
 * calendar and version), and for each row the sealed selection a click on it sends, or null
 * for a row that does not drill.
 */
export type AnswerDrill = {
	execution: string;
	selections: (string | null)[];
	/** A selection for each row of the comparison period (`compare.rows`), when there is one. */
	previous?: (string | null)[];
	/** Why some rows have no selection: the answer is larger than a drill seals row by row. */
	reason?: string;
};

/** A drill request: the drill, and for Items the page asked for. */
export type DrillBody = { state: DrillState; page?: { after?: string; limit?: number } };

/** Whether a drill can show each view, and why not. */
export type DrillAbilities = {
	breakdown: DrillCan;
	trend: DrillCan;
	items: DrillCan;
	explanation: DrillCan;
};

/**
 * The numbers a drill keeps apart: its line's value now (`value`), its value when the chart
 * was drawn (`clicked`), how many rows are behind it (`itemCount`), what those rows are, and
 * its share of the step before when its line adds up and has no negatives.
 */
export type DrillSummary = {
	value: Cell;
	clicked?: Cell;
	itemCount?: Cell;
	semantics: DrillSemantics;
	share?: { value: number; of: "parent" | "tile" };
	can: DrillAbilities;
	receipt: Receipt;
	/** The line's column: its label, type and unit, to format the value. */
	column?: ResultColumn;
	/** What one row of the source is called, to say how many there are. */
	noun?: Noun;
};

/** One step of the path as a breadcrumb reads it: its field and its value. */
/**
 * One selection of the path as a breadcrumb reads it: its fields and its values. A total (the
 * whole tile, a row's or a column's) is `total`, with no label of its own.
 */
export type DrillCrumb = {
	label: string;
	value: Cell;
	kind?: "group" | "time" | "other" | "total";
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

/** A Breakdown or Over time: an answer, a selection per row (as a tile's), the fields offered. */
export type DrillGroupedView = {
	by: "breakdown" | "trend";
	answer: Result & { unreadable?: true };
	selections: (string | null)[];
	offered: DrillField[];
	member?: string;
	grain?: Grain;
	/** A Breakdown of the change: each group now (the line), before (`c1`) and its change (`c2`). */
	change?: true;
	/** The field has more values than a Breakdown draws: a search narrows them. */
	searchable?: true;
	search?: string;
};

/**
 * A page of Items: the columns each item has, labelled and typed; the items; the page after;
 * the field each item shows as its value (a sum's, an average's) and how they are sorted.
 */
export type DrillItemsView = {
	by: "items";
	source: string;
	columns: RecordColumn[];
	items: DrillItem[];
	next?: string;
	value?: string;
	sort: "records" | "value" | "count";
	/** The field that names each item in a list. */
	title?: string;
	/** The field shown as each item's badge, and the tone of each of its values. */
	badge?: { member: string; tones?: Readonly<Record<string, Tone>> };
	/**
	 * A ratio's numerator: its label, how many of the rows it counts, the field that marks each row
	 * it counts, and whether the list shows only those (`only`).
	 */
	numerator?: { label: string; count?: Cell; flag?: string; only?: true };
};

/** A formula's parts: each operand line with its own value, each drillable as its own line. */
export type DrillExplanationView = {
	by: "explanation";
	operands: { entry: string; label: string; value: Cell }[];
};

/** A drill's answer: its summary, its path as breadcrumbs, its state normalized, and its view. */
export type DrillAnswer = {
	summary: DrillSummary;
	path: DrillCrumb[];
	state: DrillState;
	view: DrillGroupedView | DrillItemsView | DrillExplanationView;
};
