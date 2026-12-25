import {
	currencyOf,
	type ResultCell,
	type ResultColumn,
	signOf,
	wholePlaces,
} from "@derive-to/dashboards-core";
import { formatCell, plotValue, writerIn } from "./format";
import type { CellFormat, Messages } from "./messages";
import { exactDigits } from "./renderers/exact";

// How a change is written, by what it is a change of: under a headline number and in a drill's
// Breakdown of the change alike. A rate's change is in points, since the difference of two
// percents is no percent of anything and no fraction either. Any other change is written as
// the value itself is. A change is written twice: as a reader takes it in at a glance,
// rounded, and as it is, for whoever asks.

type Format = CellFormat & { messages: Messages };

/** How a change is written as it is: `float` where it is two floats' change, not exact digits'. */
type AsItIs = Format & { float?: boolean };

/** A rate's change in points: `size` is as the rate's column holds its values, a fraction of one or points. */
const pointsOf = (size: number, column: Pick<ResultColumn, "fraction">) =>
	Math.abs(size) * (column.fraction === true ? 100 : 1);

type Sized = { points: number; exact?: number | `${number}`; places?: number | undefined };

/** The digits of points: the places asked for, all of them, or a hundredth at most. */
const digitsOf = (places: number | undefined): Intl.NumberFormatOptions => ({
	minimumFractionDigits: wholePlaces(places ?? 0),
	maximumFractionDigits: wholePlaces(places ?? 2),
});

/** A number of points written by some rule of digits ("2.2 pts"). */
const pointsTo = (digits: Intl.NumberFormatOptions, points: number | `${number}`, format: Format) =>
	format.messages.changePoints(writerIn(format.locale).styled(digits, points));

/**
 * The size of a rate's change in points as a reader takes it in ("4.1 pts", "0.04 pts"): to a
 * hundredth, and a smaller move as less than one, never as none and never in the figures of a
 * float (1E−7 pts). The `places` a person asked for are written instead, all of them.
 */
export function pointsText(
	size: number,
	column: Pick<ResultColumn, "fraction">,
	format: Format,
	places?: number,
): string {
	return sizedPoints({ points: pointsOf(size, column), places }, format);
}

/**
 * Points to the places asked for ("2.00 pts"), or to a hundredth ("2.1 pts"); a move too small
 * for them, as less than their last unit. `exact` is the same number as decimal text.
 */
function sizedPoints({ points, exact = points, places }: Sized, format: Format): string {
	const least = 1 / 10 ** wholePlaces(places ?? 2);
	return points > 0 && points < least / 2
		? format.messages.changeUnder(pointsTo(digitsOf(places), least, format))
		: pointsTo(digitsOf(places), exact, format);
}

/**
 * The figures a float's change keeps when it is written as it is: two floats that agree to
 * this many are one number (`FLOAT_NOISE`), so past them only a float's own noise is left.
 */
const FLOAT_FIGURES = { maximumSignificantDigits: 12 };

/** Under this size a float's change is written by its power of ten: a row of zeros is not read. */
const MINUTE = 1e-12;

/**
 * A float's change as it is: to the twelve figures a float keeps, so 0.30000000000000004 less
 * 0.1 is 0.2, and by its power of ten where it is too small to write out (4.94E−324, not 323
 * zeros). `digits` is decimal text or a float; Intl rounds either.
 */
function floatFigures(
	digits: string | number,
	style: Intl.NumberFormatOptions,
	locale: string | undefined,
): string {
	const size = Math.abs(Number(digits));
	const tiny = size !== 0 && size < MINUTE ? { notation: "scientific" as const } : {};
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- decimal text or a float, either of which Intl reads
	const value = digits as number | `${number}`;
	return writerIn(locale).styled({ ...FLOAT_FIGURES, ...tiny, ...style }, value);
}

/** The most places after the point Intl writes: a number of more is written as its own digits. */
const MOST_PLACES = 100;

/** How many places after the point decimal text holds, zeros that end it apart. */
const placesKept = (digits: string) => (digits.split(".")[1] ?? "").replace(/0+$/u, "").length;

type Written = { digits: string; places: number; style?: Intl.NumberFormatOptions };

/**
 * Decimal text written to `places` after the point in the reader's locale: Intl writes the
 * digits, never a float of them. Past what Intl holds or writes, the digits are the truth.
 */
function everyDigit({ digits, places, style }: Written, locale: string | undefined): string {
	if (places > MOST_PLACES) return digits;
	const exact = { minimumFractionDigits: places, maximumFractionDigits: places, ...style };
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- decimal text, which Intl formats exactly
	const written = writerIn(locale).styled(exact, digits as `${number}`);
	return written.includes("∞") ? digits : written;
}

/** A rate's change, in points to two places. Preserve the direction of sub-hundredth changes. */
export function pointsExact(
	size: ResultCell,
	column: Pick<ResultColumn, "fraction">,
	format: AsItIs,
): string {
	const digits = exactDigits(size);
	const value = typeof size === "number" ? size : Number(digits);
	const points = pointsOf(value, column);
	const amount = digits === undefined ? points : `${digits}E${column.fraction === true ? 2 : 0}`;
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Intl rounds decimal text exactly.
	return sizedPoints({ points, exact: amount as number | `${number}` }, format);
}

/** Currency changes use the currency's minor units. Keep exact decimal strings out of floats. */
function currencyChange(amount: string | number, currency: string, format: Format) {
	const writer = writerIn(format.locale);
	const places = writer.places(currency);
	const whole = typeof amount === "number" ? Number.isInteger(amount) : placesKept(amount) === 0;
	const style = {
		style: "currency",
		currency,
		minimumFractionDigits: whole ? 0 : places,
		maximumFractionDigits: places,
	} as const;
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Intl accepts decimal text.
	const text = writer.styled(style, amount as number | `${number}`);
	return !whole && text === writer.styled(style, 0)
		? format.messages.changeUnder(writer.styled(style, 10 ** -places))
		: text;
}

/** A change in the measure's own units, with currency precision and exact integer counts. */
export function amountExact(size: ResultCell, column: ResultColumn, format: AsItIs): string {
	if (column.format === "duration") return formatCell(size, column, format);
	const currency = currencyOf(column.unit);
	const digits = exactDigits(size);
	const amount = digits ?? (typeof size === "number" ? size : undefined);
	if (amount === undefined) return formatCell(size, column, format);
	if (currency !== undefined) return currencyChange(amount, currency, format);
	if (typeof amount === "number" || format.float === true)
		return floatFigures(amount, {}, format.locale);
	return everyDigit({ digits: amount, places: placesKept(amount) }, format.locale);
}

/**
 * A change with its sign, written as the line it is a change of: "−4.1 pts" of a rate,
 * "+$121.50" of an amount, "+6" of a count. No change at all has no sign. A rate's change is in
 * points, every row a number and none words: to a hundredth or the provider's `percentPlaces`,
 * and a smaller one to its first figure (0.001 pts), never in the figures of a float
 * (1E−7 pts). The sign is the number
 * writer's, by the one rule for a change (core's `signOf`), so it stands where the locale puts it.
 */
export function signedChange(
	change: ResultCell,
	line: ResultColumn | undefined,
	format: Format,
): string {
	const size = plotValue(change) ?? undefined;
	// A change that is no number (a float engine may answer NaN, or an infinity) has no points
	// to write: it is written as any cell of no number is.
	if (line?.format !== "percent" || size === undefined || !Number.isFinite(size))
		return formatCell(change, { ...line, signed: true }, format);
	const points = pointsOf(size, line);
	const { percentPlaces: places } = format;
	const digits =
		points === 0 || points >= 0.5 / 10 ** wholePlaces(places ?? 2)
			? digitsOf(places)
			: { maximumSignificantDigits: 1 };
	return pointsTo({ ...digits, ...signOf({ signed: true }) }, Math.sign(size) * points, format);
}

/** Whether a change was for the better or the worse, as `wentFor` says it. */
export type Went = "better" | "worse";

/**
 * How what shows a change is marked for the theme to colour: the good colour for the better,
 * the danger colour for the worse. Nothing where the column does not say which way is better.
 */
export const betterMark = (went: Went | undefined) =>
	went === undefined ? {} : { "data-better": String(went === "better") };

/**
 * Whether a change of a column was for the better or the worse, by which way it went: a rise
 * is better where higher is, a fall where lower is. Nothing where the column does not say
 * which way is better: the library never guesses it, since more revenue is good and more churn
 * is not.
 */
export function wentFor(
	column: Pick<ResultColumn, "better"> | undefined,
	way: "up" | "down",
): Went | undefined {
	const better = column?.better;
	if (better === undefined) return undefined;
	return (way === "up") === (better === "higher") ? "better" : "worse";
}
