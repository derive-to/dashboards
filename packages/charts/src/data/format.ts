import type { Measure, Series } from "./types";

// How numbers are written, and what follows from how they are written. `measure` makes a
// measure for data that comes with no semantic layer (inside Derive Dashboards a measure is
// made from the answer's column instead, which already says its unit, whether it is a rate, and
// how the product formats it). The rest reads numbers as a reader does: a host's own text for
// a value, and which of two written numbers is the larger, so a chart never says of two
// numbers that read alike that one is more.

export type MeasureStyle = {
	/** An ISO 4217 code: the values are money. */
	currency?: string;
	/** The values are fractions of one, read as percents. */
	percent?: boolean;
	whole?: boolean;
	additive?: boolean;
	better?: "up" | "down";
	locale?: string;
};

/** The minus sign a number is written with: the true one, as wide as a plus, not a hyphen. */
const typeset = (text: string) => text.replace("-", "\u2212");

/** What every form of a measure's numbers shares: its unit, and how nothing and whole numbers are written. */
function unitOf(style: MeasureStyle): Intl.NumberFormatOptions {
	const unit: Intl.NumberFormatOptions =
		style.currency === undefined
			? style.percent === true
				? { style: "percent" }
				: {}
			: { style: "currency", currency: style.currency };
	return {
		...unit,
		// A value that rounds to nothing is written as nothing, never as "-0%".
		signDisplay: "negative",
		// Stated outright: some runtimes give money two decimals in the short form unless told.
		minimumFractionDigits: 0,
	};
}

/** How a measure's numbers are written in full: money keeps its cents when it has any ($4.99), and drops them when it has none ($1,200). */
function fullOf(style: MeasureStyle): Intl.NumberFormatOptions {
	if (style.currency !== undefined)
		return {
			minimumFractionDigits: 2,
			maximumFractionDigits: 2,
			trailingZeroDisplay: "stripIfInteger",
		};
	return { maximumFractionDigits: style.percent === true ? 1 : 2 };
}

/** Below this a plain number has no figure left in two decimals: 0.0031 would be written "0". */
const FINE = 0.1;
/** Below this a number's leading zeros run long, and it is written by its power of ten. */
const MINUTE = 1e-6;

/**
 * How a plain number too small for two decimals is written: by its first two figures (0.0031,
 * never "0"), and by its power of ten when even those sit past a run of zeros (5E−324), so a
 * value that is not zero is never written as zero and a fall from 0.0042 to 0.0031 is not
 * called no change. Money keeps its cents and a percent its tenths, by their own conventions,
 * and whole things have no fractions: for those, and for any number a tenth or more, nothing.
 */
function fineOf(style: MeasureStyle, unit: Intl.NumberFormatOptions) {
	const plain = style.currency === undefined && style.percent !== true && style.whole !== true;
	const figures = { ...unit, maximumSignificantDigits: 2 };
	const small = new Intl.NumberFormat(style.locale, figures);
	const minute = new Intl.NumberFormat(style.locale, { ...figures, notation: "scientific" });
	return (value: number): string | undefined => {
		const size = Math.abs(value);
		if (!plain || !(size > 0) || size >= FINE) return undefined;
		return (size < MINUTE ? minute : small).format(value);
	};
}

/** A measure whose values are plain numbers, money or percents, formatted by the locale's rules. */
export function measure(label: string, style: MeasureStyle = {}): Measure {
	const unit = unitOf(style);
	const percent = style.percent === true;
	const compact = new Intl.NumberFormat(style.locale, {
		...unit,
		...(percent ? {} : { notation: "compact" as const }),
		maximumFractionDigits: 1,
	});
	const whole = new Intl.NumberFormat(style.locale, { ...unit, maximumFractionDigits: 0 });
	// Whole percents read cleanly (67%); below 10% one decimal keeps small rates apart (4.5%).
	const short = (value: number) =>
		percent && Math.abs(value) >= 0.1 ? whole.format(value) : compact.format(value);
	const full = new Intl.NumberFormat(style.locale, { ...unit, ...fullOf(style) });
	const fine = fineOf(style, unit);
	return {
		label,
		...(percent ? { share: true } : {}),
		tick: (value) => typeset(fine(value) ?? short(value)),
		text: (value) => typeset(fine(value) ?? full.format(value)),
		...(style.whole === undefined ? {} : { whole: style.whole }),
		// A percent is a rate: it is never summed.
		additive: style.additive ?? !percent,
		...(style.better === undefined ? {} : { better: style.better }),
	};
}

/** Writes a share of a whole as a percent. A chart makes one and hands it to all that say a share. */
export type Percent = (share: number) => string;

/**
 * How a share of a whole is written wherever a chart says one (a step's share of the first, a
 * bin's share of all values, a change): the full form of a percent, 66.7%.
 */
export function percentText(locale?: string): Percent {
	return measure("", { percent: true, ...(locale === undefined ? {} : { locale }) }).text;
}

/**
 * A series' value at a place as it is written: the host's own text for it when it gave one,
 * else the measure's. Nothing where there is no value.
 */
export function textAt(series: Series, index: number): string | undefined {
	const value = series.values[index] ?? null;
	if (value === null) return undefined;
	return said(series.texts?.[index]) ?? series.measure.text(value);
}

/**
 * How a host writes a number of points: "4 pts" for 4. It is given a size, never below zero:
 * each kind says which way the change went itself (a sign, an arrow, a word), so one writer
 * serves every kind.
 */
export type Points = (size: number) => string;

/** A size with the sign of the way it went: "+4 pts", "−4 pts", and as it is for no change. */
export const signed = (sign: number, size: string) =>
	sign > 0 ? `+${size}` : sign < 0 ? `−${size}` : size;

/** A change as it is written, with no sign, and which way it reads as having gone: above zero up, below it down, zero for no change. */
export type Written = { text: string | undefined; sign: number };

/**
 * How far something changed between two values, as it may be written, and which way it reads
 * as having gone: the one rule every kind that writes a change goes by. A change in a share is
 * written in points when the host says how, and it went the way it moved unless its points
 * read as the points of none or its two values read alike. With no points writer it is not
 * written at all (40% to 46% is not "6%"): the kind says it another way (an arrow alone, its
 * two values), and it went the way its two values read. Any other measure's change is the
 * kind's `own` to write and read.
 */
export function changeWritten(
	ends: { from: number; to: number },
	reads: Pick<Measure, "share" | "text">,
	how: { points: Points | undefined; own: () => Written },
): Written {
	if (reads.share !== true) return how.own();
	const went = orderAsWritten(ends.to, ends.from, reads.text);
	if (how.points === undefined) return { text: undefined, sign: went };
	const size = how.points(Math.abs(ends.to - ends.from));
	return { text: size, sign: size === how.points(0) ? 0 : went };
}

/** The arrow that says which way a change went, beside the colour that says it too: none for no change. */
export const arrowOf = (sign: number) => (sign > 0 ? "↑" : sign < 0 ? "↓" : "");

/** A text with the arrow of the way it went before it ("↑ 88%"), in every kind; the text alone for no change. */
export const arrowed = (sign: number, text: string) =>
	sign === 0 ? text : `${arrowOf(sign)} ${text}`;

/** A host's own text for a value, when it gave one that says something: an empty text is none. */
export const said = (text: string | undefined) =>
	text === undefined || text === "" ? undefined : text;

/**
 * The sign of a change as it is written: nothing when its text is the text of no change. A
 * chart colours, arrows and names a change by this, so it never calls a rise what its own
 * number shows as zero.
 */
export function signAsWritten(change: number, text: (value: number) => string): -1 | 0 | 1 {
	if (!(Math.abs(change) > 0) || text(Math.abs(change)) === text(0)) return 0;
	return change > 0 ? 1 : -1;
}

/** Which way one written number stands to another: 0 when the two are written alike. */
export function orderAsWritten(a: number, b: number, text: (value: number) => string): -1 | 0 | 1 {
	if (text(a) === text(b) || a === b) return 0;
	return a > b ? 1 : -1;
}

/**
 * Which way a value moved from another, as the two are written: 0 when they read alike, or
 * when the change between them reads as none. What a chart calls a rise or a fall.
 */
export function movedAsWritten(
	from: number,
	to: number,
	text: (value: number) => string,
): -1 | 0 | 1 {
	return orderAsWritten(to, from, text) === 0 ? 0 : signAsWritten(to - from, text);
}

/**
 * The one of some things with the largest value, as the values are written; nothing when there
 * are fewer than two things, or when the largest two that may be named read alike: a chart
 * names no "highest" of one thing alone, and none among equals. `counts` says which of the
 * things may be named (a waterfall's rises among its changes, a funnel's drops among its
 * rates): the others only make up the two it takes to compare. Every kind's "highest",
 * "largest" and "moved most" is picked here.
 */
export function topAsWritten<T>(
	things: readonly T[],
	value: (thing: T) => number,
	text: (value: number) => string,
	counts: (thing: T) => boolean = () => true,
): T | undefined {
	if (things.length < 2) return undefined;
	const [first, second] = topTwo(things.filter((thing) => counts(thing)).map((t) => [t, value(t)]));
	if (first === undefined) return undefined;
	const tied = second !== undefined && orderAsWritten(first[1], second[1], text) === 0;
	return tied ? undefined : first[0];
}

/**
 * The two largest of some valued things in one pass, each value read once: the first of equals
 * first, as a stable sort from the largest down would put them.
 */
function topTwo<T>(valued: readonly (readonly [T, number])[]) {
	let first: readonly [T, number] | undefined;
	let second: readonly [T, number] | undefined;
	for (const one of valued) {
		if (first === undefined || one[1] > first[1]) {
			second = first;
			first = one;
		} else if (second === undefined || one[1] > second[1]) second = one;
	}
	return [first, second] as const;
}

/**
 * Whether a change went its measure's better way: 1 the better way, -1 the worse, 0 for a change
 * that reads as none or a measure that says neither way is better. The colour of a change and
 * the words about it both go by this, so they cannot disagree.
 */
export function betterWay(sign: number, reads: Pick<Measure, "better">): -1 | 0 | 1 {
	if (reads.better === undefined || sign === 0) return 0;
	return sign > 0 === (reads.better === "up") ? 1 : -1;
}
