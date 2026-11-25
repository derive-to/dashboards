import { exactText } from "../data/digits";
import { topAsWritten } from "../data/format";
import { keyOf, rankable } from "../data/rows";
import { shareLabel } from "../data/shares";
import type { Unseen } from "../data/types";
import type { AllWords } from "../data/words";
import { counted, firstFew, summary, whySaid } from "../describe";
import { lazyRow } from "../scene/lazy";
import type { HoverColumn, HoverStop, UnseenRow } from "../scene/types";
import { type PartRow, partText, type Slice, type Whole, wholeShares } from "./parts-data";
import { bandOf, type Segment } from "./parts-layout";
import { colorOf, type PartsAt } from "./parts-marks";
import { type Says, wordsOf } from "./parts-table";

// What a parts chart says: the summary for a reader who cannot see it, what a pointer finds on
// a segment, and the table a screen reader reads, whose rows are the segments and then the parts
// with none, each with why. The summary speaks of every part given, drawn or not, from the same
// whole as the picture. The words the picture draws are the shared table's (`Words`).

/** The most parts an Other's tooltip names one by one; the rest are counted. */
const HELD = 6;

/** What Other holds, by name and value, the first few and a count of the rest. */
function heldOf(slice: Slice, at: Pick<Says, "measure" | "words">): string | undefined {
	if (slice.holds.length === 0) return undefined;
	const named = (part: PartRow) => `${part.label} ${partText(part, part.value ?? 0, at.measure)}`;
	return firstFew(slice.holds, named, { most: HELD, more: at.words.more });
}

/**
 * What a share is labelled in a tooltip and the table: of the total, or, when the shares leave
 * out a part with no value or one below zero, of the parts with a value or above zero.
 */
const labelOfShare = (whole: Whole, words: AllWords) => shareLabel(wholeShares(whole), words);

/** The columns of a parts chart's table: each part's value and its share. */
export const columnsOf = (whole: Whole, at: Pick<Says, "measure" | "words">): HoverColumn[] => [
	{ key: "value", label: at.measure.label },
	{ key: "share", label: labelOfShare(whole, at.words) },
];

/**
 * The parts with no segment as rows of the table, after the segments, in the order given: each
 * with its value where it has one, and why it has none where its share would be, as the rows
 * under the bar write them, written when the row is first read (`lazyRow`).
 */
export function unseenRows(whole: Whole, says: Says): UnseenRow[] {
	const item = (key: string, value: string) => (value === "" ? [] : [{ key, value }]);
	return whole.unseen.map((unseen) =>
		lazyRow({ key: keyOf(unseen.part), title: unseen.part.label }, () => {
			const words = wordsOf({ unseen }, says, whole.slices.length > 0);
			return [...item("value", words.value.text), ...item("share", words.share.text)];
		}),
	);
}

/**
 * What a pointer finds on a segment: the part's name, its value, and its share; for Other, what
 * it holds. It is found in its band: the segment, or a band wide enough to find around a thin one;
 * the segment itself is what lights.
 */
export function stopOf(segment: Segment, at: PartsAt): HoverStop {
	const { slice } = segment;
	const { plot } = at.layout;
	const x = segment.x + segment.width / 2;
	const y = plot.y + plot.height / 2;
	const bounds = { x: segment.x, y: plot.y, width: segment.width, height: plot.height };
	const held = heldOf(slice, at);
	const item = { color: colorOf(slice, at), x, y, bounds };
	return {
		key: slice.key,
		x,
		y,
		title: slice.label,
		band: bandOf(segment, plot),
		mark: bounds,
		items: [
			{
				...item,
				key: "value",
				label: at.measure.label,
				value: slice.text,
				...(held === undefined ? {} : { aside: held }),
			},
			{ ...item, key: "share", label: labelOfShare(at.whole, at.words), value: slice.percent },
		],
	};
}

/** What a parts chart's words are written with: its measure, its percent writer and its words. */
export type Wording = Says & {
	/** Whether the measure's values add up: a rate's parts make no whole. */
	adds: boolean;
};

/** A part by its name. */
const labelOf = (part: PartRow) => part.label;

/** "Discount, 1,240, 46%": a slice as the summary says it. */
const sliceSaid = (slice: Slice) => `${slice.label}, ${slice.text}, ${slice.percent}`;

/** The largest part, as written; none of one part alone, of Other, or among two that read alike. */
function largestOf(whole: Whole, at: Wording): string | undefined {
	const top = topAsWritten(rankable(whole.slices), (s) => s.value, at.measure.text);
	return top === undefined ? undefined : `Largest: ${sliceSaid(top)}`;
}

/** Every segment in the bar's order, as the summary says them. */
const splitOf = (whole: Whole) =>
	whole.slices.length === 0
		? undefined
		: `Parts: ${whole.slices.map((slice) => sliceSaid(slice)).join("; ")}`;

/** What Other holds: "Other holds 16 parts: A, B, C, D, and 12 more". */
const foldedOf = (whole: Whole) =>
	whole.folded.length === 0
		? undefined
		: `Other holds ${counted(whole.folded.length, "part")}: ${firstFew(whole.folded, labelOf)}`;

/** The parts given with no segment for one reason. */
const unseenFor = (whole: Whole, why: Unseen) =>
	whole.unseen.filter((u) => u.why === why).map((u) => u.part);

/**
 * The parts below zero, which have no length in a whole and are not drawn, with their values;
 * where shares are written, said to be left out of them, as they are.
 */
function belowOf(whole: Whole, at: Wording): string | undefined {
	const below = unseenFor(whole, "below");
	const said = (part: PartRow) => `${part.label}, ${partText(part, part.value ?? 0, at.measure)}`;
	const head = whySaid("below", whole.slices.length > 0);
	return below.length === 0 ? undefined : `${head}: ${firstFew(below, said)}`;
}

/**
 * The parts with no value, by name: a missing value is not zero, so it is named as missing, and
 * the shares, which are of the parts with a value, are said to leave it out.
 */
function missingOf(whole: Whole): string | undefined {
	const none = unseenFor(whole, "none");
	const head = whySaid("none", whole.slices.length > 0);
	return none.length === 0 ? undefined : `${head}: ${firstFew(none, labelOf)}`;
}

/** The parts of zero, which have no length. */
function zeroOf(whole: Whole): string | undefined {
	const zero = unseenFor(whole, "zero");
	return zero.length === 0 ? undefined : `${whySaid("zero")}: ${firstFew(zero, labelOf)}`;
}

/** The total, when every part given has a value of zero or more. */
const totalOf = (whole: Whole, at: Wording) =>
	whole.total === null || !whole.complete || whole.slices.length === 0
		? undefined
		: `Total: ${exactText(whole.total.value, whole.total.digits, at.measure)}`;

/**
 * The chart in words: what it is of and how many parts, the total, the largest part, every
 * part with its value and share, what Other holds, and what is not drawn and why. A measure
 * whose values do not add up has no parts to speak of, and says so.
 */
export function describeParts(parts: readonly PartRow[], at: Wording & { whole: Whole }): string {
	const opening = [`Parts of ${at.measure.label}`, counted(parts.length, "part")];
	if (!at.adds)
		return summary(opening, ["Its values do not add up to a whole, so no part is drawn"]);
	const { whole } = at;
	return summary(opening, [
		totalOf(whole, at),
		largestOf(whole, at),
		splitOf(whole),
		foldedOf(whole),
		belowOf(whole, at),
		zeroOf(whole),
		missingOf(whole),
	]);
}
