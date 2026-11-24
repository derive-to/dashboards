import { drawable, writtenOf } from "../data/clean";
import { said } from "../data/format";
import { ChartInputError } from "../data/input-error";
import { type Named, ranked } from "../data/rows";
import type { Measure, Value, ValueIn } from "../data/types";

// A treemap's rows before any of them is drawn: what a row is, cleaned, and sorted by what can
// be drawn of it. Only a value above zero has an area. A value that is missing is not zero and
// has no cell; a value of zero is a part with no area; a value below zero is no part of a whole
// at all. Each of the three is kept apart, so the chart can say what it did not draw and why.

/** A part of a whole, as a host gives it: its name and its value. */
export type TreemapRow<V extends ValueIn = Value> = Named & {
	value: V;
	/** The value as the host writes it, when it has a more exact way than the measure's. */
	text?: string;
};

/** A row with a value above zero, and its share of the whole. */
export type Part = TreemapRow<number> & {
	/** Its value as a share of every part's together, from 0 to 1. */
	share: number;
	/** Its place among the rows given. */
	at: number;
};

/** The rows, sorted by what can be drawn of each. */
export type Parted = {
	/** Every row, cleaned, in the order given. */
	rows: readonly TreemapRow[];
	/** The rows above zero, largest first; ties keep the order given. */
	parts: readonly Part[];
	/** The rows at zero, below zero, and with no value, each in the order given. */
	zero: readonly TreemapRow[];
	below: readonly TreemapRow[];
	none: readonly TreemapRow[];
};

/** How a row's value is written: the host's own text for it, else the measure's. */
export const textOf = (row: TreemapRow, value: number, measure: Measure) =>
	said(row.text) ?? measure.text(value);

/** A host's own text for a value, refused at its path when it is not text. */
function ownText(row: TreemapRow<ValueIn>, i: number): string | undefined {
	const { text } = row;
	if (text === undefined || typeof text === "string") return text;
	throw new ChartInputError(`rows[${String(i)}].text`, "Expected text.");
}

/**
 * The rows as they can be drawn: a value that is not a finite number is none, and a value given
 * as decimal text is written with every digit.
 */
export function cleaned(rows: readonly TreemapRow<ValueIn>[], measure: Measure): TreemapRow[] {
	return rows.map((row, i) => {
		const value = drawable(row.value, "rows[#].value", i);
		const text = ownText(row, i) ?? writtenOf(row.value, measure);
		return { ...row, value, ...(text === undefined ? {} : { text }) };
	});
}

/**
 * Each value as its share of all of them together. They are read over the largest first, so
 * their sum never passes what a float holds: two parts near that limit are each a half.
 */
function sharesOf(values: readonly number[]): number[] {
	// Not a spread: a long list would not fit on the stack.
	const most = values.reduce((top, value) => Math.max(top, value), 0);
	if (most <= 0) return values.map(() => 0);
	const total = values.reduce((sum, value) => sum + value / most, 0);
	return values.map((value) => value / most / total);
}

/** The rows sorted by what can be drawn of each: parts above zero, largest first, and the rest. */
export function partedOf(rows: readonly TreemapRow[]): Parted {
	const valued = rows.flatMap((row, at) =>
		row.value === null ? [] : [{ ...row, value: row.value, at }],
	);
	const above = ranked(
		valued.filter((row) => row.value > 0),
		{ value: (row) => row.value, given: false },
	);
	const shares = sharesOf(above.map((row) => row.value));
	return {
		rows,
		parts: above.map((row, i) => ({ ...row, share: shares[i] ?? 0 })),
		zero: rows.filter((row) => row.value === 0),
		below: rows.filter((row) => row.value !== null && row.value < 0),
		none: rows.filter((row) => row.value === null),
	};
}

/** The rows that have no area to draw: at zero, below zero, or with no value, in the order given. */
export const undrawable = (data: Parted): TreemapRow[] =>
	data.rows.filter((row) => row.value === null || row.value <= 0);
