import type { DimensionName } from "../types/primitives";

// Hints a model may give about how its rows read to a person: all optional, all data. Nothing
// here changes which rows anyone reads or what a number is; a drill and its Items use them.

/** The rows behind a tile or a drill: which fields show, in what order, and how a row is named. */
export type RecordsHint = {
	/** SQL record pages can show a time as the exact member a filter takes. Order stays chronological. */
	time?: "member";
	/** How rows are ordered; newest first by the source's time when left out. */
	order?: readonly (readonly [DimensionName, "asc" | "desc"])[];
	/** The fields a row shows; the safe default fields when left out. */
	columns?: readonly DimensionName[];
	/** The field that names a row in a list ("name", "subject"). */
	title?: DimensionName;
	/**
	 * Whether an item carries its source key (`item.key`), for a link to its page. Exposed by
	 * default; never shown as a column either way.
	 */
	key?: "expose" | "hide";
	/**
	 * `false` when a row does not carry a measure's own value (a host whose records are not the
	 * rows its measures read): a drill's items then list in this order, with no value column and
	 * no ranking by it.
	 */
	values?: false;
};

/** What one row of a source is called: `{ one: "order", other: "orders" }`. */
export type Noun = { one: string; other: string };

/** How a number field reads: a currency or unit, and whether it is stored in minor units. */
export type NumberFormat = { unit?: string; minor?: true };

/** A word's tone when a field shows as a badge: always shown as text, never as color alone. */
export type Tone = "positive" | "negative" | "warning" | "neutral";

/** The hints a dimension may carry: drill offers, number format, value tones. */
export type DimensionHints = {
	/** `false` never offers the field in a drill's Breakdown, nor shows it in default Items. */
	drill?: false;
	/**
	 * `false` where the field's values have no total that adds up (a row counts under several
	 * values, or some rows are left out of its groups): a builder asks no Total row by it.
	 */
	total?: false;
	format?: NumberFormat;
	/** A number's bucket edges, ascending: Breakdown offers the number by these buckets. */
	buckets?: readonly number[];
	tones?: Readonly<Record<string, Tone>>;
};
