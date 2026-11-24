import { finiteOrNone } from "../data/clean";
import type { Percent } from "../data/format";
import { isOther, keyOf, pairKey, ranked } from "../data/rows";
import type { Measure, Value } from "../data/types";
import type { AllWords } from "../data/words";
import { PALETTE } from "../theme";
import {
	type PartRow,
	type PartSort,
	partText,
	type Slice,
	type Unseen,
	type Whole,
} from "./parts-data";

// A whole and its parts, worked out before anything is drawn: each part's share of the whole,
// the order they are drawn in, and which are folded into Other. A part is drawn only when it
// has a length: a missing value is not zero, a value below zero has no length in a whole, and
// a zero has none either. Those are kept aside, by why, so the chart can name them.

/** Why a part has no segment, or nothing when it has one. */
function unseenOf(value: Value): Unseen | undefined {
	if (value === null) return "none";
	if (value < 0) return "below";
	return value === 0 ? "zero" : undefined;
}

/** The sum of some values. */
const sumOf = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0);

/**
 * A value's share of some values' sum: the value over the sum, as a reader works it out; over
 * the largest first when the sum is too large for a number, so parts past what a number holds
 * still share the whole truly.
 */
function sharesOf(values: readonly number[]): (value: number) => number {
	const total = sumOf(values);
	if (Number.isFinite(total)) return (value) => (total > 0 ? value / total : 0);
	const most = Math.max(...values);
	const scaled = sumOf(values.map((v) => v / most));
	return (value) => value / most / scaled;
}

/** What folding is decided by: the least share a pointer can find, and the order of the parts. */
export type Fold = { least: number; sort: PartSort | undefined; words: AllWords };

/** A part with its value, which is above zero. */
type Valued = { part: PartRow; value: number };

/**
 * The parts to fold into Other: those past the palette's colours (the smallest go), and those
 * too thin for a pointer to find, when two or more are, or there is an Other to take them. A
 * fold of one part alone into an Other of its own would only rename it, so the next smallest
 * goes with it.
 */
function foldedOf(
	own: readonly Valued[],
	at: Fold & { share: (value: number) => number; others: number },
): Set<PartRow> {
	const bySize = own.toSorted((a, b) => b.value - a.value);
	const past = new Set(bySize.slice(PALETTE).map((v) => v.part));
	const thin = own.filter((v) => at.share(v.value) < at.least).map((v) => v.part);
	if (thin.length >= 2 || (thin.length === 1 && at.others > 0)) for (const p of thin) past.add(p);
	if (past.size === 1 && at.others === 0) {
		const next = bySize.findLast((v) => !past.has(v.part));
		if (next !== undefined && bySize.length > 2) past.add(next.part);
		else past.clear();
	}
	return past;
}

/** A plain part's segment. */
const sliceOf = (one: Valued, measure: Measure): Omit<Slice, "share" | "percent"> => ({
	key: keyOf(one.part),
	label: one.part.label,
	value: one.value,
	text: partText(one.part, one.value, measure),
	other: false,
	holds: [],
	tint: {
		...(one.part.slot === undefined ? {} : { slot: one.part.slot }),
		...(one.part.color === undefined ? {} : { color: one.part.color }),
	},
});

/**
 * Other's segment: the host's first Other with the parts folded into it (a host's second Other
 * among them), as one. Its name says how many it holds; its key is the host's Other's, else one
 * made from what it holds, so it is never a part's own key.
 */
function otherOf(
	first: Valued | undefined,
	folded: readonly Valued[],
	at: Fold & { measure: Measure },
): Omit<Slice, "share" | "percent"> {
	const value = [...(first === undefined ? [] : [first]), ...folded].reduce(
		(sum, v) => sum + v.value,
		0,
	);
	const label =
		first === undefined
			? at.words.holds(folded.length)
			: folded.length === 0
				? first.part.label
				: at.words.otherPlus(first.part.label, folded.length);
	const plain = folded.length === 0 && first !== undefined;
	return {
		key:
			first === undefined
				? pairKey(at.words.other, folded.map((v) => keyOf(v.part)).join(","))
				: keyOf(first.part),
		label,
		value,
		text: plain ? partText(first.part, value, at.measure) : at.measure.text(value),
		other: true,
		holds: folded.map((v) => v.part),
		tint: { other: true, ...(first?.part.color === undefined ? {} : { color: first.part.color }) },
	};
}

/**
 * The whole as drawn from parts given in order: each part with a length is a segment, in the
 * order given or by value, the smallest folded into Other as `Fold` says, Other last; each
 * part with none is kept aside by why. Shares are of the parts drawn, worked out over the
 * largest so a total past what a number holds still parts them truly.
 */
export function wholeOf(
	parts: readonly PartRow[],
	at: Fold & { measure: Measure; percent: Percent },
): Whole {
	const unseen = parts.flatMap((part) => {
		const why = unseenOf(part.value);
		return why === undefined ? [] : [{ part, why }];
	});
	const valued = parts.flatMap((part) =>
		part.value !== null && part.value > 0 ? [{ part, value: part.value }] : [],
	);
	const share = sharesOf(valued.map((v) => v.value));
	const given = valued.filter((v) => isOther(v.part, at.words.other));
	const own = valued.filter((v) => !isOther(v.part, at.words.other));
	const fold = foldedOf(own, { ...at, share, others: given.length });
	const kept = ranked(
		own.filter((v) => !fold.has(v.part)),
		{ value: (v) => v.value, given: at.sort !== "value" },
	);
	// A host's Others past the first fold into it, as the smallest parts do.
	const folded = valued.filter((v) => fold.has(v.part) || given.indexOf(v) > 0);
	const raw = [
		...kept.map((v) => sliceOf(v, at.measure)),
		...(given.length + folded.length === 0 ? [] : [otherOf(given[0], folded, at)]),
	];
	const slices = raw.map((s) => ({
		...s,
		share: share(s.value),
		percent: at.percent(share(s.value)),
	}));
	return {
		given: parts,
		slices,
		unseen,
		folded: folded.map((v) => v.part),
		total: finiteOrNone(sumOf(valued.map((v) => v.value))),
		complete: unseen.every((u) => u.why === "zero"),
	};
}

/**
 * The parts given that a segment of their own stands for: every part with a length, less those
 * folded into Other. A host's own Other is drawn as Other's segment, so it is one of them.
 */
export const drawnOf = (whole: Whole): PartRow[] => {
	const folded = new Set(whole.folded);
	const unseen = new Set(whole.unseen.map((u) => u.part));
	return whole.given.filter((part) => !folded.has(part) && !unseen.has(part));
};
