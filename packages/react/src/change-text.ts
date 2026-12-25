import { currencyOf, type ResultCell, type ResultColumn, signOf } from "@derive-to/dashboards-core";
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

/** The least move in points written to a tenth: under it a tenth would read as no move at all. */
const LEAST_TENTH = 0.05;

/** The least move in points written at all: under it a hundredth would read as none, too. */
const LEAST_HUNDREDTH = 0.005;

/** A rate's change in points: `size` is as the rate's column holds its values, a fraction of one or points. */
const pointsOf = (size: number, column: Pick<ResultColumn, "fraction">) =>
	Math.abs(size) * (column.fraction === true ? 100 : 1);

/** The digits of a number written to at most so many places after the point. */
const upTo = (most: number): Intl.NumberFormatOptions => ({
	minimumFractionDigits: 0,
	maximumFractionDigits: most,
});

/** A number of points written by some rule of digits ("2.2 pts"). */
const pointsTo = (digits: Intl.NumberFormatOptions, points: number | `${number}`, format: Format) =>
	format.messages.changePoints(writerIn(format.locale).styled(digits, points));

/**
 * The size of a rate's change in points as a reader takes it in ("4.1 pts"): to a tenth of a
 * point, a smaller move to a hundredth (0.04 pts), and one smaller than that as less than a
 * hundredth, never as none and never in the figures of a float (1E−7 pts). The number writer
 * does the rounding. The `places` a person asked for are written instead, all of them.
 */
export function pointsText(
	size: number,
	column: Pick<ResultColumn, "fraction">,
	format: Format,
	places?: number,
): string {
	const points = pointsOf(size, column);
	if (places !== undefined) return placedPoints(points, places, format);
	if (points >= LEAST_TENTH) return pointsTo(upTo(1), points, format);
	return finePoints(points, points, format);
}

/** Points to the places asked for ("2.00 pts"); a move too small for them, as less than their last unit. */
function placedPoints(points: number, places: number, format: Format): string {
	const digits = { minimumFractionDigits: places, maximumFractionDigits: places };
	const least = 10 ** -places;
	return points < least / 2
		? format.messages.changeUnder(pointsTo(digits, least, format))
		: pointsTo(digits, points, format);
}

/** The detailed change in points, with a lower bound when rounding would write zero. */
function finePoints(points: number, digits: number | `${number}`, format: Format): string {
	return points < LEAST_HUNDREDTH
		? format.messages.changeUnder(pointsTo(upTo(2), 0.01, format))
		: pointsTo(upTo(2), digits, format);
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
	return finePoints(points, amount as number | `${number}`, format);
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
 * points, every row a number and none words: to a tenth, and a smaller one to its first figure
 * (0.04 pts, 0.001 pts), never in the figures of a float (1E−7 pts). The sign is the number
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
	const digits = points >= LEAST_TENTH ? upTo(1) : { maximumSignificantDigits: 1 };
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
