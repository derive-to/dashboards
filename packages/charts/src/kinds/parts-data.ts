import { digitsOf, drawable, writtenOf } from "../data/clean";
import type { Reading } from "../data/digits";
import { said } from "../data/format";
import { byKey, type Named, refuseTwins } from "../data/rows";
import { type SharesOf, sharesOfParts } from "../data/shares";
import type { Measure, NoMark, Toned, Value, ValueIn } from "../data/types";

// The parts of a whole as a parts chart and a treemap take them: what a part is, cleaned; what
// the whole they make is drawn as in a parts chart (its segments, and the parts with none). Its
// words are the shared table's. How the whole is worked out from the parts is `parts-whole.ts`.

/** A part of a whole as a host gives it, or as cleaned: its value a number, decimal text, or null. */
export type PartRow<V extends ValueIn = Value> = Named &
	Toned & {
		value: V;
		/** The value as the host writes it, when it has its own text for it. */
		text?: string;
	};

/** A part as the chart reads it: cleaned, with the decimal text its value came as, when it did. */
export type Part = PartRow & { digits?: string | undefined };

/** How parts are ordered along the bar: as given (the default), or by value, largest first. */
export type PartSort = "given" | "value";

/** Where the parts are named: over the bar (the default), or under it. */
export type PartNames = "over" | "under";

/** A part with no mark, and why: in a treemap, also a part too small to draw beside the others. */
export type UnseenPart = { part: PartRow; why: NoMark | "small" };

/**
 * A segment of the bar: one part, or Other holding the parts folded into it. Its value is read
 * as a reader reads it (`Reading`): Other's as its parts' added up.
 */
export type Slice = Reading & {
	key: string;
	label: string;
	/** The value as written: the host's own text, else the measure's. */
	text: string;
	/** Its share of the parts drawn, and that share as written. */
	share: number;
	percent: string;
	/** Whether it is Other: a part the host called so, or the parts folded together. */
	other: boolean;
	/** The parts folded into it, in the parts' order (none for a plain part). */
	holds: readonly PartRow[];
	/** The colour it asks for: a host's own slot or colour, or Other's grey. */
	tint: Toned;
};

/** A whole as drawn: its segments in order, Other last, and the parts given that have none. */
export type Whole = {
	/** The parts given, cleaned, in the order given. */
	given: readonly PartRow[];
	slices: readonly Slice[];
	/** The parts given with no segment, in the order given, or by value and key when sorted by value. */
	unseen: readonly UnseenPart[];
	/** The parts folded into Other, in the order given, or by value and key when sorted by value. */
	folded: readonly PartRow[];
	/**
	 * The sum of the parts drawn, with its digits added exactly when each came as decimal text;
	 * none when it is too large for a number and has no digits.
	 */
	total: Reading | null;
	/**
	 * Whether that sum is the whole: every part given has a value of zero or more. With one
	 * missing or below zero, the parts drawn are not all there is, and no total is written.
	 */
	complete: boolean;
};

/**
 * What a whole's shares are of: the parts drawn, which are every part given unless one has no
 * value or is below zero (`sharesOfParts`); with no part drawn it writes none. The chart says so
 * wherever it labels a share, and names the parts left out of the shares as such.
 */
export const wholeShares = (whole: Whole): SharesOf =>
	whole.slices.length === 0 ? "all" : sharesOfParts(whole.unseen.map((u) => u.why));

/** How a part's value is written: the host's own text for it, else the measure's. */
export const partText = (part: PartRow, value: number, measure: Measure) =>
	said(part.text) ?? measure.text(value);

/**
 * The parts as they can be drawn: a value that is not a finite number is none, and one given
 * as decimal text keeps its digits, written in full and read by its share. Two parts of one
 * key are refused: a part is found by its key (its segment, its stop, a host's `onSelect`), so
 * a key names one part.
 */
export function cleaned(rows: readonly PartRow<ValueIn>[], measure: Measure): Part[] {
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
