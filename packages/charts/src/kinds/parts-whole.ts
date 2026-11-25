import { digitsSum, exactText, type Reading, readingOf } from "../data/digits";
import { foldedOf, otherNamed, tintOf } from "../data/fold";
import type { Percent } from "../data/format";
import { isOther, keyOf, keyOrder, ranked } from "../data/rows";
import { type Share, shareOf } from "../data/shares";
import { addUp } from "../data/sum";
import { type Measure, whyNoMark } from "../data/types";
import type { AllWords } from "../data/words";
import {
	type Part,
	type PartRow,
	type PartSort,
	partText,
	type Slice,
	type Whole,
} from "./parts-data";

// A whole and its parts, worked out before anything is drawn: each part's share of the whole,
// the order they are drawn in, and which are folded into Other. A part is drawn only when it
// has a length: a missing value is not zero, a value below zero has no length in a whole, and
// a zero has none either. Those are kept aside, by why, so the chart can name them.

/** What folding is decided by: the least share a pointer can find, and the order of the parts. */
export type Fold = { least: number; sort: PartSort | undefined; words: AllWords };

/** A part with its value, which is above zero, read as a reader reads it. */
type Valued = Reading & { part: Part };

/**
 * The parts to fold into Other: those past the palette's colours (the smallest go, `foldedOf`),
 * and those too thin for a pointer to find, when two or more are, or there is an Other to take
 * them. A lone part that thin keeps its segment: a pointer finds it by a band wide enough to
 * find (`parts-words.ts`).
 */
function partsFolded(
	own: readonly Valued[],
	at: Fold & { share: Share; others: number },
): Set<PartRow> {
	const bySize = own
		.toSorted((a, b) => b.value - a.value || keyOrder(a.part, b.part))
		.map((v) => v.part);
	const thin = own
		.filter((v) => {
			const share = at.share(v);
			return share !== null && share < at.least;
		})
		.map((v) => v.part);
	const folds = thin.length >= 2 || (thin.length === 1 && at.others > 0);
	return foldedOf(bySize, { others: at.others, also: folds ? thin : [] });
}

/** A plain part's segment. */
const sliceOf = (one: Valued, measure: Measure): Omit<Slice, "share" | "percent"> => ({
	key: keyOf(one.part),
	label: one.part.label,
	value: one.value,
	digits: one.digits,
	text: partText(one.part, one.value, measure),
	other: false,
	holds: [],
	tint: tintOf(one.part),
});

/**
 * Other's segment: the host's first Other with the parts folded into it (a host's second Other
 * among them), as one, its value theirs added up, named and keyed as `otherNamed` says.
 */
function otherOf(
	first: Valued | undefined,
	folded: readonly Valued[],
	at: Fold & { measure: Measure },
): Omit<Slice, "share" | "percent"> {
	const sum = readingOf([...(first === undefined ? [] : [first]), ...folded]);
	const plain = folded.length === 0 && first !== undefined;
	const { key, label, tint } = otherNamed(first?.part, folded.length, at.words);
	return {
		key,
		label,
		value: sum.value,
		digits: sum.digits,
		seen: sum.seen,
		text: plain
			? partText(first.part, sum.value, at.measure)
			: exactText(sum.value, sum.digits, at.measure),
		other: true,
		holds: folded.map((v) => v.part),
		tint,
	};
}

/**
 * What the parts drawn add up to: with their digits added exactly when each came as decimal
 * text, so the total says what its parts say; none when it is too large for a number and has
 * no digits to write it by.
 */
function totalOf(valued: readonly Valued[]): Reading | null {
	const total = {
		value: addUp(valued, (v) => v.value),
		digits: digitsSum(valued),
	};
	return Number.isFinite(total.value) || total.digits !== undefined ? total : null;
}

/**
 * Some of the parts, each by `part`, in the order they are drawn and named: as given, or by
 * value, largest first (zero, then below zero, then none), ties by key, so the same parts in
 * any order draw alike.
 */
const inOrder = <T>(list: readonly T[], part: (one: T) => Part, sort: PartSort | undefined) =>
	ranked(list, {
		value: (one) => part(one).value,
		given: sort !== "value",
		tie: (a, b) => keyOrder(part(a), part(b)),
	});

/**
 * The whole as drawn from parts given in order: each part with a length is a segment, in the
 * order given or by value, the smallest folded into Other as `Fold` says, Other last; each
 * part with none is kept aside by why. What Other holds, and the parts with none, are in that
 * order too. Shares are of the parts drawn, as a reader works them out from the digits they
 * read (`shareOf`), so a total past what a number holds still parts them truly.
 */
export function wholeOf(
	parts: readonly Part[],
	at: Fold & { measure: Measure; percent: Percent },
): Whole {
	const unseen = inOrder(
		parts.flatMap((part) => {
			const why = whyNoMark(part.value);
			return why === undefined ? [] : [{ part, why }];
		}),
		(one) => one.part,
		at.sort,
	);
	const valued = parts.flatMap((part) =>
		part.value !== null && part.value > 0 ? [{ part, value: part.value, digits: part.digits }] : [],
	);
	const share = shareOf(valued);
	const given = valued.filter((v) => isOther(v.part, at.words.other));
	const own = valued.filter((v) => !isOther(v.part, at.words.other));
	const fold = partsFolded(own, { ...at, share, others: given.length });
	const kept = ranked(
		own.filter((v) => !fold.has(v.part)),
		{ value: (v) => v.value, given: at.sort !== "value", tie: (a, b) => keyOrder(a.part, b.part) },
	);
	// A host's Others past the first fold into it, as the smallest parts do.
	const folded = inOrder(
		valued.filter((v) => fold.has(v.part) || given.indexOf(v) > 0),
		(v) => v.part,
		at.sort,
	);
	const raw = [
		...kept.map((v) => sliceOf(v, at.measure)),
		...(given.length + folded.length === 0 ? [] : [otherOf(given[0], folded, at)]),
	];
	// Every segment is of parts above zero, so the parts have a whole and each a share.
	const slices = raw.flatMap((s) => {
		const part = share(s);
		return part === null ? [] : [{ ...s, share: part, percent: at.percent(part) }];
	});
	return {
		given: parts,
		slices,
		unseen,
		folded: folded.map((v) => v.part),
		total: totalOf(valued),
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
