import { isOther, keyOf, keyOrder, ranked } from "../data/rows";
import { type Share, type SharesOf, shareOf, sharesOfParts } from "../data/shares";
import { tailSums } from "../data/sum";
import { type Unseen, whyNoMark } from "../data/types";
import type { UnseenThing } from "../marks/more";
import type { PartRow, Part as Row, UnseenPart } from "./parts-data";

// A treemap's rows before any of them is drawn, cleaned as a parts chart's parts are
// (`parts-data.ts`), sorted by what can be drawn of each. Only a value above zero has an area. A
// value that is missing is not zero and has no cell; a value of zero is a part with no area; a
// value below zero is no part of a whole at all. Each of the three is kept apart, so the chart
// can say what it did not draw and why. A host's own Other (what a query with a limit returns
// for its rest) is kept apart too: it is never a cell of its own, only the Other cell.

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
export const undrawable = (data: Parted): PartRow[] =>
	data.rows.filter((row) => row.value === null || row.value <= 0);

/**
 * The rows with no cell, each with why: those with no area to draw (no value, below zero, at
 * zero) in the order given, then the parts left out as too small to find, in the order they are
 * laid (largest first, ties by key), so the same parts in any order name alike.
 */
export function unseenParts(data: Parted, small: readonly Part[]): UnseenPart[] {
	const none = data.rows.flatMap((part) => {
		const why = whyNoMark(part.value);
		return why === undefined ? [] : [{ part, why }];
	});
	return [...none, ...small.map((part) => ({ part, why: "small" as const }))];
}

/** The rows the line under the plot names, each with why (`unseenParts`). */
export const notDrawn = (data: Parted, small: readonly Part[]): UnseenThing[] =>
	unseenParts(data, small).map(({ part, why }) => ({ key: keyOf(part), label: part.label, why }));

/** What the shares the cells write are of: every part, those with a value, or those above zero. */
export const treemapShares = (data: Parted): SharesOf =>
	sharesOfParts([...data.none.map((): Unseen => "none"), ...data.below.map((): Unseen => "below")]);
