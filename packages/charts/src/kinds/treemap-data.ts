import { digitsOf, drawable, writtenOf } from "../data/clean";
import { said } from "../data/format";
import { byKey, isOther, keyOf, keyOrder, type Named, ranked, refuseTwins } from "../data/rows";
import { type Share, type SharesOf, shareOf, sharesOfParts } from "../data/shares";
import { tailSums } from "../data/sum";
import type { Measure, Toned, Unseen, Value, ValueIn } from "../data/types";
import type { UnseenThing } from "../marks/more";

// A treemap's rows before any of them is drawn: what a row is, cleaned, and sorted by what can
// be drawn of it. Only a value above zero has an area. A value that is missing is not zero and
// has no cell; a value of zero is a part with no area; a value below zero is no part of a whole
// at all. Each of the three is kept apart, so the chart can say what it did not draw and why. A
// host's own Other (what a query with a limit returns for its rest) is kept apart too: it is
// never a cell of its own, only the Other cell.

/** A part of a whole, as a host gives it: its name and its value, and whether it is Other. */
export type TreemapRow<V extends ValueIn = Value> = Named &
	Pick<Toned, "other"> & {
		value: V;
		/** The value as the host writes it, when it has a more exact way than the measure's. */
		text?: string;
	};

/** A row as the chart reads it: cleaned, with the decimal text its value came as, when it did. */
export type Row = TreemapRow & { digits?: string | undefined };

/** A row with a value above zero, and its share of the whole. */
export type Part = Row & {
	value: number;
	/** Its value as a share of every part's together, from 0 to 1. */
	share: number;
	/** Its place among the rows given. */
	at: number;
};

/** The rows, sorted by what can be drawn of each. */
export type Parted = {
	/** Every row, cleaned, in the order given. */
	rows: readonly Row[];
	/** A part's share of the whole, or of several added up (`readingOf`). */
	share: Share;
	/** The rows above zero that are not Other, largest first; ties by key, so their order draws alike. */
	parts: readonly Part[];
	/** The rows above zero that are the host's own Other, in the order given: only Other holds them. */
	hosted: readonly Part[];
	/**
	 * What Other weighs when the first i parts keep cells of their own: the shares of the host's
	 * Others and of every part from the i-th on, added up (`tailSums`), the i-th for each i up to
	 * one past the last part. Worked out once a list, so a layout's every try at how many parts
	 * keep cells adds up none of them again.
	 */
	rest: readonly number[];
	/** The rows at zero, below zero, and with no value, each in the order given. */
	zero: readonly Row[];
	below: readonly Row[];
	none: readonly Row[];
};

/** How a row's value is written: the host's own text for it, else the measure's. */
export const textOf = (row: TreemapRow, value: number, measure: Measure) =>
	said(row.text) ?? measure.text(value);

/**
 * The rows as they can be drawn: a value that is not a finite number is none, and a value given
 * as decimal text is written with every digit. Two rows of one key are refused: a part is found
 * by its key (its cell, its stop, a host's `onSelect`), so a key names one part.
 */
export function cleaned(rows: readonly TreemapRow<ValueIn>[], measure: Measure): Row[] {
	refuseTwins(rows, byKey("rows", "part"));
	return rows.map((row, i) => {
		const value = drawable(row.value, "rows[#].value", i);
		const text = row.text ?? writtenOf(row.value, measure);
		const digits = digitsOf(row.value);
		return {
			...row,
			value,
			...(text === undefined ? {} : { text }),
			...(digits === undefined ? {} : { digits }),
		};
	});
}

/**
 * The rows sorted by what can be drawn of each: parts above zero, largest first, the host's own
 * Others (by its flag, else by its name, `isOther`), and the rest. `other` is the host's word
 * for Other.
 */
export function partedOf(rows: readonly Row[], other: string): Parted {
	const valued = rows.flatMap((row, at) =>
		row.value === null ? [] : [{ ...row, value: row.value, at }],
	);
	const above = valued.filter((row) => row.value > 0);
	const share = shareOf(above);
	// Every part is above zero, so the parts have a whole and each a share.
	const shared = (list: typeof above) =>
		list.flatMap((row) => {
			const part = share(row);
			return part === null ? [] : [{ ...row, share: part }];
		});
	const own = above.filter((row) => !isOther(row, other));
	const parts = shared(ranked(own, { value: (row) => row.value, given: false, tie: keyOrder }));
	const hosted = shared(above.filter((row) => isOther(row, other)));
	return {
		rows,
		share,
		parts,
		hosted,
		rest: tailSums(parts, (part) => part.share, hosted),
		zero: rows.filter((row) => row.value === 0),
		below: rows.filter((row) => row.value !== null && row.value < 0),
		none: rows.filter((row) => row.value === null),
	};
}

/** The rows that have no area to draw: at zero, below zero, or with no value, in the order given. */
export const undrawable = (data: Parted): TreemapRow[] =>
	data.rows.filter((row) => row.value === null || row.value <= 0);

/** Why a row has no area to draw: none for one above zero. */
function whyNot(row: TreemapRow): Unseen | undefined {
	if (row.value === null) return "none";
	if (row.value < 0) return "below";
	return row.value === 0 ? "zero" : undefined;
}

/**
 * The rows a line under the plot names, each with why: those with no area to draw (no value,
 * below zero, at zero) in the order given, then the parts left out as too small to find, in the
 * order they are laid (largest first, ties by key), so the same parts in any order name alike.
 */
export function notDrawn(data: Parted, small: readonly Part[]): UnseenThing[] {
	const none = data.rows.flatMap((row) => {
		const why = whyNot(row);
		return why === undefined ? [] : [{ key: keyOf(row), label: row.label, why }];
	});
	const left = small.map((part) => ({
		key: keyOf(part),
		label: part.label,
		why: "small" as const,
	}));
	return [...none, ...left];
}

/** What the shares the cells write are of: every part, those with a value, or those above zero. */
export const treemapShares = (data: Parted): SharesOf =>
	sharesOfParts([...data.none.map((): Unseen => "none"), ...data.below.map((): Unseen => "below")]);
