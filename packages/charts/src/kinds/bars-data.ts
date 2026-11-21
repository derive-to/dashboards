import { drawable, writtenOf } from "../data/clean";
import { said } from "../data/format";
import { keyOf, type Named, ranked } from "../data/rows";
import type { Measure, Toned, Value, ValueIn } from "../data/types";

// The rows of a ranked bar chart before any is drawn: what a row is, cleaned and put in order.

export type BarRow<V extends ValueIn = Value> = Named &
	Toned & {
		value: V;
		/** The value as the host writes it, when it has a more exact way than the measure's. */
		text?: string;
		/** What this row is read against: drawn as a tick on its bar. */
		against?: number;
	};

/** How a row's value is written: the host's own text for it, else the measure's. */
export const textOf = (row: BarRow, value: number, measure: Measure) =>
	said(row.text) ?? measure.text(value);

/** How rows are ordered: by their values, largest first (the default), or as given. */
export type BarSort = "value" | "given";

/**
 * The rows in drawing order: by value, largest first, with rows that have none after them;
 * or in the order given. Other is last either way.
 */
export const ordered = (rows: readonly BarRow[], sort: BarSort | undefined): BarRow[] =>
	ranked(rows, {
		value: (row) => row.value,
		given: sort === "given",
		last: (row) => row.other === true,
	});

/** Whether a row is one the chart is about: every row, or with a focus only the rows in it. */
export const inFocus = (row: BarRow, focus: readonly string[] | undefined) =>
	focus === undefined || focus.includes(keyOf(row));

/**
 * The rows as they can be drawn: a value or a tick that is not a finite number is none, and a
 * value given as decimal text is written with every digit.
 */
export function cleaned(rows: readonly BarRow<ValueIn>[], measure: Measure): BarRow[] {
	return rows.map((row, i) => {
		const { against, ...rest } = row;
		const mark = against === undefined ? null : drawable(against, "rows[#].against", i);
		const value = drawable(row.value, "rows[#].value", i);
		const text = row.text ?? writtenOf(row.value, measure);
		return {
			...rest,
			value,
			...(text === undefined ? {} : { text }),
			...(mark === null ? {} : { against: mark }),
		};
	});
}
