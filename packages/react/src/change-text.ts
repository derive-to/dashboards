import { currencyOf, MINUS, type ResultCell, type ResultColumn } from "@derive-to/dashboards-core";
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

/** A number of points to at most so many places after the point ("2.2 pts"). */
const pointsTo = (places: number, points: number, { locale, messages }: Format) =>
	messages.changePoints(
		writerIn(locale).styled({ minimumFractionDigits: 0, maximumFractionDigits: places }, points),
	);

/**
 * The size of a rate's change in points as a reader takes it in ("4.1 pts"): to a tenth of a
 * point, a smaller move to a hundredth (0.04 pts), and one smaller than that as less than a
 * hundredth, never as none and never in the figures of a float (1E−7 pts). The number writer
 * does the rounding.
 */
export function pointsText(
	size: number,
	column: Pick<ResultColumn, "fraction">,
	format: Format,
): string {
	const points = pointsOf(size, column);
	if (points >= LEAST_TENTH) return pointsTo(1, points, format);
	if (points >= LEAST_HUNDREDTH) return pointsTo(2, points, format);
	return format.messages.changeUnder(pointsTo(2, 0.01, format));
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

/**
 * The size of a rate's change in points as it is, for whoever asks: 2.2345 pts where the line
 * says 2.2. Exact digits keep every one, their point moved by the two places of a percent; two
 * floats' change keeps the figures a float holds.
 */
export function pointsExact(
	size: ResultCell,
	column: Pick<ResultColumn, "fraction">,
	format: AsItIs,
): string {
	const digits = exactDigits(size);
	const shift = column.fraction === true ? 2 : 0;
	if (digits === undefined) {
		const points = pointsOf(typeof size === "number" ? size : Number.NaN, column);
		return format.messages.changePoints(floatFigures(points, {}, format.locale));
	}
	const moved = `${digits}E${String(shift)}`;
	const places = Math.max(0, placesKept(digits) - shift);
	const points =
		format.float === true
			? floatFigures(moved, {}, format.locale)
			: everyDigit({ digits: moved, places }, format.locale);
	return format.messages.changePoints(points);
}

/**
 * The size of an amount's change as it is, for whoever asks: exact digits with every one they
 * hold (1.23456789 where a cell would write 1.23), money with cents to its currency's places
 * ($27,000.50), and two floats' change to the figures a float keeps. A length of time is
 * written as its cell is.
 */
export function amountExact(size: ResultCell, column: ResultColumn, format: AsItIs): string {
	if (column.format === "duration") return formatCell(size, column, format);
	const currency = currencyOf(column.unit);
	const style = currency === undefined ? {} : { style: "currency" as const, currency };
	const digits = exactDigits(size);
	if (digits === undefined)
		return typeof size === "number"
			? floatFigures(size, style, format.locale)
			: formatCell(size, column, format);
	if (format.float === true) return floatFigures(digits, style, format.locale);
	const kept = placesKept(digits);
	const places = kept === 0 ? 0 : Math.max(kept, writerIn(format.locale).places(currency));
	return everyDigit({ digits, places, style }, format.locale);
}

/**
 * The size of a rate's change in points for a column of changes, where every row is a number
 * and none is words: to a tenth, and a smaller one to its first figure (0.04 pts, 0.001 pts),
 * never in the figures of a float (1E−7 pts). None at all is "0 pts".
 */
function pointsFigure(size: number, column: Pick<ResultColumn, "fraction">, format: Format) {
	const points = pointsOf(size, column);
	const digits =
		points >= LEAST_TENTH
			? { minimumFractionDigits: 0, maximumFractionDigits: 1 }
			: { maximumSignificantDigits: 1 };
	return format.messages.changePoints(writerIn(format.locale).styled(digits, points));
}

/**
 * A change with its sign, written as the line it is a change of: "−4.1 pts" of a rate,
 * "+$121.50" of an amount, "+6" of a count. No change at all has no sign.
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
	const text = pointsFigure(size, line, format);
	return size === 0 ? text : `${size > 0 ? "+" : MINUS}${text}`;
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
