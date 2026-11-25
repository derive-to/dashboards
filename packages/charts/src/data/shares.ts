import { decimalPlaces, parseExact } from "@derive-to/dashboards-core";
import { finiteOrNone } from "./clean";
import { isCount, type Reading, readDigits } from "./digits";
import { measure } from "./format";
import { nearest } from "./ratio";
import { otherLast } from "./rows";
import { addUp } from "./sum";
import type { Reference, Series, Unseen, Value } from "./types";
import type { AllWords } from "./words";

// What may be added up, and shares of a whole. Only values that add up are stacked: a rate or
// an average on top of another is a height that means nothing, so a chart asked to stack them
// draws them apart instead: columns side by side, and an area as lines.

/** A part's share of one whole: none when there is no whole. */
export type Share = (part: Reading) => number | null;

/** A value's digits as whole units of its last place, and how many places that is; none for no number. */
function unitsOf(one: Reading): { units: bigint; places: number } | undefined {
	const read = readDigits(one);
	if (read === undefined) return undefined;
	const places = decimalPlaces(read);
	const units = parseExact(read, places);
	return units === undefined ? undefined : { units, places };
}

/** Digits read as whole units of their last place, as units of a finer place. */
const unitsAt = (one: { units: bigint; places: number }, places: number) =>
	one.units * 10n ** BigInt(places - one.places);

/** The largest share under the whole a number holds: what a part under it nearest the whole is. */
const UNDER_WHOLE = 1 - Number.EPSILON / 2;

/**
 * A part's share of a whole, from both as whole units: the number nearest it, rounded once; and
 * a part under the whole that rounds to it stays under it, so it is never written as the whole
 * beside a part that is not nothing (1 beside 1e-21).
 */
function shareIn(part: bigint, whole: bigint): number {
	const share = nearest(part, whole);
	return share === 1 && part < whole ? UNDER_WHOLE : share;
}

/**
 * Each part's share of a whole, from the digits each is read by, added and divided exactly. A
 * part that is one of the whole's values is read once, with the whole.
 */
function exactShares(whole: readonly Reading[]): (part: Reading) => number {
	const read = whole.map((one) => unitsOf(one));
	// Not a spread: a long list would not fit on the stack.
	const scale = read.reduce((most, one) => Math.max(most, one?.places ?? 0), 0);
	const scaled = read.map((one) => (one === undefined ? undefined : unitsAt(one, scale)));
	const units = scaled.filter((one) => one !== undefined);
	if (units.length < whole.length) return () => Number.NaN;
	const sum = units.reduce((all, one) => all + one, 0n);
	const own = new Map(whole.map((one, i) => [one, scaled[i]]));
	return (part) => {
		const given = own.get(part);
		if (given !== undefined) return shareIn(given, sum);
		const other = unitsOf(part);
		if (other === undefined) return Number.NaN;
		const finest = Math.max(other.places, scale);
		return shareIn(unitsAt(other, finest), sum * 10n ** BigInt(finest - scale));
	};
}

/**
 * Each part's share of a whole of counts whose sum a float holds exactly: divided as floats,
 * so rounded once, and never to the whole for a part under it (a count under a whole a float
 * holds is at least one under it, far more than the step under one); a part that is not a
 * count, exactly. None when the whole is not such.
 */
function countShares(whole: readonly Reading[]): ((part: Reading) => number) | undefined {
	if (!whole.every((one) => isCount(one))) return undefined;
	const sum = addUp(whole, (one) => one.value);
	if (!Number.isSafeInteger(sum)) return undefined;
	// A part that is not a count is worked out exactly, against the whole read once.
	let exact: ((part: Reading) => number) | undefined;
	return (part) => {
		if (isCount(part)) return part.value / sum;
		exact ??= exactShares(whole);
		return exact(part);
	};
}

/**
 * Shares of one whole, what some values add up to: a value's share is it over their sum, as a
 * reader works it out from the digits they read (`readDigits`: a host's decimal text, else the
 * shortest digits that read back as the number), added and divided exactly and rounded once.
 * So $4.02 of $10.72 is 37.5% as 9 of 24 is, never a hair under, and values whose sum is past
 * what a number holds still share it truly. There is no whole, and so no share, when the values
 * add up to nothing, or when one is below zero or not a finite number: a whole with a negative
 * part has no parts to speak of. A share above zero too small for a number stays above zero, so
 * it is never written as none; and a share under the whole stays under it, so it is written as
 * the whole only when no other part is above zero. Every chart that says a share of a whole takes it from here; a
 * part that is several values (Other) is read as their sum (`readingOf`).
 */
export function shareOf(whole: readonly Reading[]): Share {
	// Not a spread: a long list would not fit on the stack.
	const most = whole.reduce((top, one) => Math.max(top, one.value), 0);
	const any = most > 0 && Number.isFinite(most) && whole.every((one) => one.value >= 0);
	if (!any) return () => null;
	const of = countShares(whole) ?? exactShares(whole);
	return (part) => {
		const share = of(part);
		return share === 0 && part.value > 0 ? Number.MIN_VALUE : finiteOrNone(share);
	};
}

/**
 * Each value as its share of its place's total, missing values counted as none. A place has
 * no shares when its values have no whole (`shareOf`): drawing a negative as nothing would be
 * drawing a number that is not there.
 */
function shares(series: readonly (readonly Value[])[], places: number): Value[][] {
	const at = (values: readonly Value[], i: number) => values[i] ?? null;
	const wholes = Array.from({ length: places }, (_v, i) =>
		shareOf(series.map((values) => ({ value: at(values, i) ?? 0 }))),
	);
	return series.map((values) =>
		Array.from({ length: places }, (_v, i) => {
			const value = at(values, i);
			const share = wholes[i];
			return value === null || share === undefined ? null : share({ value });
		}),
	);
}

/**
 * What the shares a chart of a whole writes are of: every part given, those with a value (a
 * part has none), or those above zero (a part is below zero, with or without one that has none).
 * A part of zero is in the shares, at none of them. Wherever a share is written of fewer than
 * every part, the chart says which (`shareLabel`, `shareAside`, and the summary).
 */
export type SharesOf = "all" | "valued" | "above";

/** What a whole's shares are of, by why each part given that is not in them is not. */
export const sharesOfParts = (whys: readonly Unseen[]): SharesOf => {
	if (whys.includes("below")) return "above";
	return whys.includes("none") ? "valued" : "all";
};

/** What a share is called in a tooltip and the table, by what the shares are of. */
export const shareLabel = (
	of: SharesOf,
	words: Pick<AllWords, "share" | "shareOfValued" | "shareOfAbove">,
) => ({ all: words.share, valued: words.shareOfValued, above: words.shareOfAbove })[of];

/** A share as a stack's tooltip writes it beside a value, saying what it is of when that is not every part. */
export const shareAside =
	(of: SharesOf, words: Pick<AllWords, "ofValued" | "ofAbove">) =>
	(percent: string): string =>
		of === "all" ? percent : (of === "valued" ? words.ofValued : words.ofAbove)(percent);

/** Whether every series' values may be added to the others'. */
export const addsUp = (series: readonly Series[]) =>
	series.every((s) => s.measure.additive !== false);

/**
 * How a share of a whole reads: a percent, named as a share of its measure, so a reader who
 * cannot see the picture does not take 25% for the amount. Shares of one whole add up. Every
 * chart that draws shares (areas and columns as shares, a stack of shares) names them by this.
 */
export const shareMeasure = (label: string, locale?: string) =>
	measure(`${label}, share of total`, {
		percent: true,
		additive: true,
		...(locale === undefined ? {} : { locale }),
	});

/** The series as shares of each place's total, read as percents. */
export function asShares(series: readonly Series[], places: number, locale?: string): Series[] {
	const parts = shares(
		series.map((s) => s.values),
		places,
	);
	return series.map((s, i) => {
		// A share is a new number: the series' own texts and comparison period do not go with it.
		const { previous: _previous, texts: _texts, ...rest } = s;
		return { ...rest, values: parts[i] ?? [], measure: shareMeasure(s.measure.label, locale) };
	});
}

/** The series in the order they are stacked or stood side by side: as given, with Other last, so it is on top. */
export const stackOrder = (series: readonly Series[]): Series[] => otherLast(series);

/**
 * The levels a chart of shares is read against: each a share of the whole, from none of it to
 * all of it. A level outside that has no place on a scale that ends at the whole, so it is not
 * drawn: the stack fills the plot, whatever a host asks to mark.
 */
export const levelsOfShares = (references: readonly Reference[] | undefined): Reference[] =>
	(references ?? []).filter((level) => level.value >= 0 && level.value <= 1);
