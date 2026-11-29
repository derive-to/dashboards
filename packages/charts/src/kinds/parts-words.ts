import { exactText } from "../data/digits";
import { topAsWritten } from "../data/format";
import { keyOf, rankable } from "../data/rows";
import { shareLabel } from "../data/shares";
import type { Measure, Unseen } from "../data/types";
import type { AllWords } from "../data/words";
import { counted, firstFew, notWholeSaid, otherHolds, summary, whyListed } from "../describe";
import { lazyRow } from "../scene/lazy";
import type { HoverColumn, HoverStop, UnseenRow } from "../scene/types";
import {
	type PartRow,
	partText,
	type Slice,
	type UnseenPart,
	type Whole,
	wholeShares,
} from "./parts-data";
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
export const labelOfShare = (whole: Whole, words: AllWords) =>
	shareLabel(wholeShares(whole), words);

/** The columns of a whole's table, a parts chart's or a treemap's: each part's value and share. */
export const columnsOf = (measure: Measure, share: string): HoverColumn[] => [
	{ key: "value", label: measure.label },
	{ key: "share", label: share },
];

/**
 * The parts with no mark as rows of the table, after the marks' rows, in the order given: each
 * with its value where it has one, and why it has none where its share would be, as the rows
 * under a parts chart's bar write them (`shared` when some part has a share), written when the
 * row is first read (`lazyRow`).
 */
export function unseenRows(
	unseen: readonly UnseenPart[],
	says: Says,
	shared: boolean,
): UnseenRow[] {
	const item = (key: string, value: string) => (value === "" ? [] : [{ key, value }]);
	return unseen.map((one) =>
		lazyRow({ key: keyOf(one.part), title: one.part.label }, () => {
			const words = wordsOf({ unseen: one }, says, shared);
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
		...(slice.holds.length > 0 ? { combined: true as const } : {}),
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

/** The parts given with no segment for one reason. */
const unseenFor = (whole: Whole, why: Unseen) =>
	whole.unseen.filter((u) => u.why === why).map((u) => u.part);

/** The total, when every part given has a value of zero or more. */
const totalOf = (whole: Whole, at: Wording) =>
	whole.total === null || !whole.complete || whole.slices.length === 0
		? undefined
		: `Total: ${exactText(whole.total.value, whole.total.digits, at.measure)}`;

/**
 * The chart in words: what it is of and how many parts, the total, the largest part, every
 * part with its value and share, what Other holds, and what is not drawn and why: below zero
 * with its value, zero, and no value. Where shares are written, a part below zero or with no
 * value is said to be left out of them. A measure whose values do not add up has no parts to
 * speak of, and says so.
 */
export function describeParts(parts: readonly PartRow[], at: Wording & { whole: Whole }): string {
	const opening = [`Parts of ${at.measure.label}`, counted(parts.length, "part")];
	if (!at.adds) return summary(opening, [notWholeSaid("part")]);
	const { whole } = at;
	const shared = whole.slices.length > 0;
	const valued = (part: PartRow) => `${part.label}, ${partText(part, part.value ?? 0, at.measure)}`;
	return summary(opening, [
		totalOf(whole, at),
		largestOf(whole, at),
		splitOf(whole),
		otherHolds(whole.folded),
		whyListed("below", unseenFor(whole, "below"), valued, shared),
		whyListed("zero", unseenFor(whole, "zero"), labelOf),
		whyListed("none", unseenFor(whole, "none"), labelOf, shared),
	]);
}
