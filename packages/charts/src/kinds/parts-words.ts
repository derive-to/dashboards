import { topAsWritten } from "../data/format";
import { rankable } from "../data/rows";
import { counted, summary } from "../describe";
import type { HoverStop } from "../scene/types";
import { type PartRow, partText, type Slice, type Whole } from "./parts-data";
import type { Segment } from "./parts-layout";
import { colorOf, type PartsAt } from "./parts-marks";
import type { Says } from "./parts-table";

// What a parts chart says: the summary for a reader who cannot see it, and what a pointer finds
// on a segment. The summary speaks of every part given, drawn or not, from the same whole as
// the picture. The words the picture draws are the shared table's (`Words`).

/** The most parts an Other's tooltip names one by one; the rest are counted. */
const HELD = 6;

/** What Other holds, by name and value, the first few and a count of the rest. */
function heldOf(slice: Slice, at: Pick<Says, "measure" | "words">): string | undefined {
	if (slice.holds.length === 0) return undefined;
	const named = slice.holds
		.slice(0, HELD)
		.map((part) => `${part.label} ${partText(part, part.value ?? 0, at.measure)}`);
	const rest = slice.holds.length - HELD;
	return [...named, ...(rest > 0 ? [at.words.more(rest)] : [])].join(", ");
}

/** What a pointer finds on a segment: the part's name, its value, and its share; for Other, what it holds. */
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
		band: bounds,
		items: [
			{
				...item,
				key: "value",
				label: at.measure.label,
				value: slice.text,
				...(held === undefined ? {} : { aside: held }),
			},
			{ ...item, key: "share", label: at.words.share, value: slice.percent },
		],
	};
}

/** What a parts chart's words are written with: its measure, its percent writer and its words. */
export type Wording = Says & {
	/** Whether the measure's values add up: a rate's parts make no whole. */
	adds: boolean;
};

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

/** What Other holds: "Other holds 4 parts: A, B, C, D". */
const foldedOf = (whole: Whole) =>
	whole.folded.length === 0
		? undefined
		: `Other holds ${counted(whole.folded.length, "part")}: ${whole.folded.map((p) => p.label).join(", ")}`;

/** The parts below zero, which have no length in a whole and are not drawn. */
function belowOf(whole: Whole, at: Wording): string | undefined {
	const below = whole.unseen.filter((u) => u.why === "below").map((u) => u.part);
	const said = (part: PartRow) => `${part.label}, ${partText(part, part.value ?? 0, at.measure)}`;
	return below.length === 0
		? undefined
		: `Below zero, not drawn: ${below.map((part) => said(part)).join("; ")}`;
}

/** The parts with no value, by name: a missing value is not zero, so it is named as missing. */
function missingOf(whole: Whole): string | undefined {
	const none = whole.unseen.filter((u) => u.why === "none").map((u) => u.part.label);
	return none.length === 0 ? undefined : `No value: ${none.join(", ")}`;
}

/** The parts of zero, which have no length. */
function zeroOf(whole: Whole): string | undefined {
	const zero = whole.unseen.filter((u) => u.why === "zero").map((u) => u.part.label);
	return zero.length === 0 ? undefined : `Zero: ${zero.join(", ")}`;
}

/** The total, when every part given has a value of zero or more. */
const totalOf = (whole: Whole, at: Wording) =>
	whole.total === null || !whole.complete || whole.slices.length === 0
		? undefined
		: `Total: ${at.measure.text(whole.total)}`;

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
