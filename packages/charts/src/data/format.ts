import {
	MINUS,
	type NumberShape,
	numberWriters,
	PLACES_MOST,
	wholePlaces,
} from "@derive-to/dashboards-core";
import { keysOf, knownKeys } from "./clean";
import { ChartInputError } from "./input-error";
import type { Measure, Series } from "./types";

// How numbers are written, and what follows from how they are written. `measure` makes a
// measure for data that comes with no semantic layer (inside Derive Dashboards a measure is
// made from the answer's column instead, which already says its unit, whether it is a rate, and
// how the product formats it). Both write by core's one writer of numbers, as the React kit
// does. The rest reads numbers as a reader does: a host's own text for a value, and which of two
// written numbers is the larger, so a chart never says of two numbers that read alike that one
// is more.

export type MeasureStyle = {
	/** An ISO 4217 code, in any case: the values are money. */
	currency?: string;
	/** The values are fractions of one, read as percents. A percent never adds up. */
	percent?: boolean;
	/** The values are counts: an axis steps in whole numbers. */
	whole?: boolean;
	/**
	 * Whether the values add up to a whole: true unless `percent`. Say false for an average, a
	 * rate, a median or a distinct count: a chart then never stacks or sums them (a stack draws
	 * them side by side), and a parts chart, a treemap or a flow, which has no whole to cut, draws
	 * no part or path.
	 */
	additive?: boolean;
	/** Which way is good, so a change is read as better or worse. */
	better?: "up" | "down";
	/** The decimal places every value is written to, 0 to 6; without them, as many as it needs. */
	places?: number;
	/** The locale the numbers are written in. */
	locale?: string;
};

/** The keys a measure's style takes: any other is refused, with the one it most likely meant. */
const STYLE = keysOf<MeasureStyle>({
	currency: true,
	percent: true,
	whole: true,
	additive: true,
	better: true,
	places: true,
	locale: true,
});

/** The ISO 4217 codes Intl writes. */
const CURRENCIES = new Set(Intl.supportedValuesOf("currency"));

/** A currency code as Intl writes it, given in any case ("usd"); refused when it names no currency. */
function currencyOf(code: string): string {
	const upper = code.toUpperCase();
	if (!CURRENCIES.has(upper))
		throw new ChartInputError("currency", `Expected an ISO 4217 code such as USD, not "${code}".`);
	return upper;
}

/**
 * A locale as given, refused with a `ChartInputError` at `locale` when it is not one ("en_US"),
 * naming the form to write it in, never the platform's RangeError from the first number written.
 * A measure's locale is checked so, and so is a reader's of a tile's answer.
 */
export function checkLocale(locale: string | undefined): string | undefined {
	if (locale === undefined) return undefined;
	try {
		Intl.getCanonicalLocales(locale);
	} catch {
		throw new ChartInputError("locale", `Expected a locale such as en-US, not "${locale}".`);
	}
	return locale;
}

/** What a measure's style says of how its numbers are written, as core's writer reads a column. */
function shapeOf(style: MeasureStyle): NumberShape {
	const asked = checkPlaces(style.places);
	const places = asked === undefined ? {} : { places: asked };
	if (style.percent === true) return { format: "percent", fraction: true, ...places };
	return style.currency === undefined ? places : { unit: currencyOf(style.currency), ...places };
}

/** Decimal places as given, refused when they are none a number is written to. */
function checkPlaces(places: number | undefined): number | undefined {
	if (places === undefined || (Number.isInteger(places) && places >= 0 && places <= PLACES_MOST))
		return places;
	throw new ChartInputError(
		"places",
		`Expected a whole number from 0 to ${String(PLACES_MOST)}, not ${String(places)}.`,
	);
}

/** A difference of percents, in points: to the places its measure's values have. */
const pointsShape = ({ places }: MeasureStyle): NumberShape =>
	places === undefined ? {} : { places };

/** The charts' number writer for each locale, made once: every chart of a page writes by one. */
export const writerIn = numberWriters();

/**
 * A measure whose values are plain numbers, money or percents, written by core's one writer of
 * numbers, as the React kit writes a cell and a tick: to its places (two, or its currency's own)
 * while they hold the value within a tenth of itself, else by its first figures, so nothing that
 * is not zero reads as zero; every negative with a true minus; a tick in three figures, short.
 */
export function measure(label: string, style: MeasureStyle = {}): Measure {
	knownKeys(style, STYLE);
	const percent = style.percent === true;
	const shape = shapeOf(style);
	const writer = writerIn(checkLocale(style.locale));
	return {
		label,
		...(percent
			? {
					share: true,
					points: (size: number) => `${writer.text(size * 100, pointsShape(style))} pts`,
				}
			: {}),
		tick: (value) => writer.tick(value, shape),
		text: (value) => writer.text(value, shape),
		exact: (digits) => writer.text({ v: digits }, shape),
		...(style.whole === undefined ? {} : { whole: style.whole }),
		// A percent is a rate: it is never summed.
		additive: style.additive ?? !percent,
		...(style.better === undefined ? {} : { better: style.better }),
		...(percent ? { unit: "%" } : shape.unit === undefined ? {} : { unit: shape.unit }),
	};
}

/** Writes a share of a whole as a percent. A chart makes one and hands it to all that say a share. */
export type Percent = (share: number) => string;

/** The places the least share, and one near the whole, are written to: a hundredth of a percent, or finer where asked. */
const finePlaces = (percentPlaces = 2) => Math.max(2, percentPlaces);

/**
 * A share under the whole that its percent would write as the whole, written to as many places
 * as tell the two apart ("99.6%", "99.96%").
 */
function nearWhole(locale: string | undefined, most: number): (share: number) => string {
	const writer = writerIn(locale);
	const at = (share: number, places: number) =>
		writer.styled(
			{ style: "percent", minimumFractionDigits: places, maximumFractionDigits: places },
			share,
		);
	return (share) => {
		const places = Array.from({ length: most }, (_v, i) => i + 1);
		const apart = places.find((count) => at(share, count) !== at(1, count)) ?? most;
		return at(share, apart);
	};
}

/**
 * How a share of a whole is written wherever a chart says one (a step's share of the first, a
 * bin's share of all values, a change): a percent in full, as every percent is written (67%,
 * 4.5%, 0.06%). A share above zero under a hundredth of a percent is written as under that
 * ("<0.01%"): never as none, and never by its power of ten, which a reader of shares does not read.
 * So at the other end: a share under the whole that would be written as the whole is written to
 * as many more places as tell it apart ("99.6%"), and within a hundredth of a percent of the whole,
 * as over what is left (">99.99%"): never as all of it beside a part that is not nothing.
 */
export function percentText(as: PercentStyle = {}): Percent {
	const key = `${as.locale ?? ""}|${String(as.percentPlaces ?? "")}`;
	const known = PERCENTS.get(key);
	if (known !== undefined) return known;
	const made = percentWriter(as);
	PERCENTS.set(key, made);
	return made;
}

/** What a share is written by: the reader's locale, and the decimals asked of every percent. */
export type PercentStyle = { locale?: string; percentPlaces?: number };

/** A share's style as a measure takes it. */
export const percentStyle = ({ locale, percentPlaces }: PercentStyle): MeasureStyle => ({
	percent: true,
	...(locale === undefined ? {} : { locale }),
	...(percentPlaces === undefined ? {} : { places: percentPlaces }),
});

/**
 * Each style's percent writer (`percentText`), made once: a chart drawn again at a new size
 * writes its shares by the very same one, so what it worked out with it is kept.
 */
const PERCENTS = new Map<string, Percent>();

/** A style's percent writer, made. */
function percentWriter(as: PercentStyle): Percent {
	const { locale, percentPlaces } = as;
	const asked = percentPlaces === undefined ? {} : { percentPlaces: wholePlaces(percentPlaces) };
	const write = measure("", percentStyle({ ...as, ...asked })).text;
	const places = finePlaces(asked.percentPlaces);
	const least = 1 / 10 ** (places + 2);
	const under = `<${write(least)}`;
	const whole = write(1);
	const near = nearWhole(locale, places);
	const over = `>${near(1 - least)}`;
	return (share) => {
		if (share > 0 && share < least) return under;
		if (!(share > 0 && share < 1)) return write(share);
		if (share > 1 - least) return over;
		const written = write(share);
		return written === whole ? near(share) : written;
	};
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
export const signed = (sign: number, size: string): string =>
	sign > 0 ? `+${size}` : sign < 0 ? `${MINUS}${size}` : size;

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

/**
 * A difference from a level as written, with no sign, and which way it lies. Around a level the
 * difference itself is what a chart writes, so its way is read from it and not from the two
 * values: 12% and 12% may lie 0.4 pts apart, and a difference written as none lies on neither
 * side. None where no difference can be written (a share with no way to write points, or no
 * finite difference): the kind then reads its way by `changeWritten`.
 */
export function differenceWritten(
	change: number,
	write: ((size: number) => string) | undefined,
): Written | undefined {
	if (write === undefined || !Number.isFinite(change)) return undefined;
	return { text: write(Math.abs(change)), sign: signAsWritten(change, write) };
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
