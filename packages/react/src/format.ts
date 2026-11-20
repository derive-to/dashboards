import { isMark, type ResultCell, type ResultColumn } from "@derive-to/dashboards-core";
import { isNumberValue } from "./columns";
import { digitsFor, fine, lost, percentDigits, tickDigits } from "./digits";
import { formatBucket, formatInstant } from "./format-time";
import { type CellFormat, ENGLISH, type Messages } from "./messages";
import { digitsOf, plainOf, plainText } from "./renderers/exact";

export function currencyOf(unit: string | undefined): string | undefined {
	return unit !== undefined && /^[A-Z]{3}$/u.test(unit) ? unit : undefined;
}

/**
 * A number for drawing. Exact values stay strings everywhere else; a chart needs a number
 * for the pixel position only, never for a label.
 */
export function plotValue(cell: ResultCell): number | null {
	if (cell === null || typeof cell === "boolean" || isMark(cell)) return null;
	if (typeof cell === "number") return cell;
	const value = Number(typeof cell === "string" ? cell : cell.v);
	return Number.isFinite(value) ? value : null;
}

/** What formatting reads of a column: its type, and a time bucket's grain or a money unit. */
export type Shape = Pick<
	ResultColumn,
	"id" | "role" | "type" | "grain" | "unit" | "format" | "signed" | "fraction"
>;

/** The unformatted key used for group matching, lexical sorting and template links. */
export function rawCellText(cell: ResultCell | undefined): string | undefined {
	if (cell === undefined || cell === null || isMark(cell)) return undefined;
	return typeof cell === "object" ? cell.v : String(cell);
}

/** A dimension label identifies the missing field in tables and drill selections alike. */
export function groupText(
	cell: ResultCell,
	column: ResultColumn | undefined,
	format: CellFormat & { messages: Messages },
) {
	return cell === null
		? format.messages.drillNone(column?.label ?? "")
		: formatCell(cell, column, format);
}

/**
 * A cell as text for a person, in their locale and words. A renderer can pass its own props as
 * `format`: they carry both.
 */
export function formatCell(
	cell: ResultCell,
	column?: Partial<Shape>,
	format: CellFormat = {},
): string {
	const { locale, messages = ENGLISH } = format;
	if (cell === null) return messages.noValue;
	if (isMark(cell)) return cell.mark === "all" ? messages.total : messages.other;
	if (typeof cell === "boolean") return cell ? messages.drillYes : messages.drillNo;
	if (typeof cell !== "string") return numberText(cell, column, locale);
	const sent = numberSent(cell, column);
	if (sent === undefined) return formatText(cell, column, locale, format.timeZone);
	return numberText(sent, column, locale);
}

/** Decimal text as a driver may write it: a plus before it, a point with no digit before or after it. */
const plain = (text: string) =>
	text
		.trim()
		.replace(/^\+/u, "")
		.replace(/^(-?)\./u, "$10.")
		.replace(/\.$/u, "");

/** A value a driver sent as its text, in a measure or a calc of numbers: its digits, to be written as any number is. */
export function numberSent(
	text: string,
	column: Partial<Shape> | undefined,
): { v: string } | undefined {
	const digits = isNumberValue(column) && /\d/u.test(text) ? digitsOf(plain(text)) : undefined;
	return digits === undefined ? undefined : { v: digits };
}

/** Number formats by locale and style: making one costs fifty times a format, and a table or a chart would make one for every cell. */
const FORMATS = new Map<string, Intl.NumberFormat>();

/** The number format for a locale and a style, made once. */
export function numberFormat(locale: string | undefined, style: Intl.NumberFormatOptions) {
	const key = `${locale ?? ""}|${JSON.stringify(style)}`;
	const made =
		FORMATS.get(key) ?? new Intl.NumberFormat(locale, { signDisplay: "negative", ...style });
	FORMATS.set(key, made);
	return made;
}

/** A number by its column's format: a percent, a duration, money or a plain number. */
function numberText(
	cell: number | { v: string },
	column: Partial<Shape> | undefined,
	locale?: string,
): string {
	if (column?.format === "percent")
		return percentText(
			cell,
			{ signed: column.signed === true, fraction: column.fraction === true },
			locale,
		);
	if (column?.format === "duration")
		return durationText(typeof cell === "number" ? cell : Number(cell.v), locale);
	const currency = currencyOf(column?.unit);
	const style = currency === undefined ? {} : { style: "currency" as const, currency };
	if (typeof cell === "number") {
		return numberFormat(locale, {
			...digitsFor(cell, placesOf(currency, locale)),
			...style,
		}).format(cell);
	}
	return exactText(cell.v, currency, locale);
}

/**
 * A value in percent points (42.5) as a percent (42.5%). Exact digits move two places as text,
 * so Intl formats them without a float.
 */
function percentText(
	cell: number | { v: string },
	how: { signed: boolean; fraction: boolean },
	locale?: string,
): string {
	const { signed } = how;
	// A fraction (0.55) is already what Intl's percent multiplies; points (55) move two places.
	const shift = how.fraction ? "" : "E-2";
	const style = {
		style: "percent" as const,
		...percentDigits(weigh(cell), how.fraction ? 1 : 100),
		signDisplay: signed ? ("exceptZero" as const) : ("negative" as const),
	};
	// A float is written out in full and shifted as text too, so the smallest is not lost in a division.
	const digits = typeof cell === "number" ? floatText(cell) : (plainText(cell.v) ?? cell.v);
	// Intl formats decimal text exactly (ES2023 NumberFormat v3); the type only lacks the brand.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	return numberFormat(locale, style).format(`${digits}${shift}` as `${number}`);
}

/**
 * A cell's value as a float, for choosing its digits only. An exact text too small for a
 * float, yet not zero, weighs as the smallest float there is, so it is never taken for zero;
 * the digits written are still the text's own.
 */
function weigh(cell: number | { v: string }): number {
	if (typeof cell === "number") return cell;
	const value = Number(cell.v);
	const digits = cell.v.split(/e/iu)[0] ?? "";
	return value === 0 && /[1-9]/u.test(digits) ? Number.MIN_VALUE : value;
}

/** A float as text Intl reads: its plain decimal digits, or what it is called when it is not a finite number. */
const floatText = (value: number) => (Number.isFinite(value) ? plainOf(value) : String(value));

const DURATION_UNITS = [
	["day", 86_400],
	["hour", 3600],
	["minute", 60],
	["second", 1],
] as const;

/** Seconds in the largest unit that keeps the value at one or more: 90 is "1.5 min". A tick keeps three figures (75 is "1.25 min"). */
function durationText(seconds: number, locale?: string, tick = false): string {
	const size = Math.abs(seconds);
	const [unit, per] = DURATION_UNITS.find(([, n]) => size >= n) ?? ["second", 1];
	const digits = tick ? tickDigits(seconds / per, 1) : digitsFor(seconds / per, 1);
	return numberFormat(locale, { style: "unit", unit, unitDisplay: "short", ...digits }).format(
		seconds / per,
	);
}

/** A text cell: a time bucket's label, an instant (in the dashboard's zone when given), or the text itself. */
function formatText(
	text: string,
	column: Partial<Shape> | undefined,
	locale?: string,
	timeZone?: string,
): string {
	if (column?.grain !== undefined) return formatBucket(text, column.grain, locale);
	return column?.type === "time" ? formatInstant(text, locale, timeZone) : text;
}

/**
 * The places a number with a fraction is written to: two, or its currency's own where that
 * has more, as a dinar has three. A thousandth of a dinar is not rounded away as a cent's part.
 */
export const placesOf = (currency: string | undefined, locale?: string) =>
	currency === undefined
		? 2
		: Math.max(
				2,
				numberFormat(locale, { style: "currency", currency }).resolvedOptions()
					.maximumFractionDigits ?? 2,
			);

/** Decimal text in the viewer's locale, exactly: Intl formats the digits, never a float. */
function exactText(text: string, currency: string | undefined, locale?: string): string {
	const cents = text.split(".")[1] ?? "";
	const style = currency === undefined ? {} : { style: "currency" as const, currency };
	// Whole amounts read without ".00" (1,168,000); anything with cents keeps its currency's places.
	const most = placesOf(currency, locale);
	const places = /^0*$/u.test(cents)
		? 0
		: currency === undefined
			? Math.min(cents.length, most)
			: most;
	// The float only chooses how many digits are kept; the digits written are the text's own.
	const size = Math.abs(weigh({ v: text }));
	const fraction = lost(size, places)
		? fine(size)
		: { minimumFractionDigits: places, maximumFractionDigits: places };
	const written = numberFormat(locale, { ...fraction, ...style }).format(
		// Intl formats decimal text exactly (ES2023 NumberFormat v3); the type only lacks the brand.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		text as `${number}`,
	);
	// An amount past what Intl holds is written as infinite: its own digits are the truth.
	return written.includes("∞") ? text : written;
}

/**
 * A short axis label: 12K, $1.25M, 0.025. A tick is written in three figures, which hold
 * every round step an axis takes, so no two ticks read alike and none reads off its line.
 */
export function formatTick(value: number, column?: ResultColumn, locale?: string): string {
	if (column?.format === "percent") {
		// A fraction (0.55) is what Intl's percent multiplies; points (55) move two places, as text.
		const [whole, shift] = column.fraction === true ? [1, ""] : [100, "E-2"];
		const style = { style: "percent" as const, ...tickDigits(value, whole) };
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- decimal text, as `percentText` gives Intl
		return numberFormat(locale, style).format(`${floatText(value)}${shift}` as `${number}`);
	}
	if (column?.format === "duration") return durationText(value, locale, true);
	const currency = currencyOf(column?.unit);
	const style = currency === undefined ? {} : { style: "currency" as const, currency };
	return numberFormat(locale, { ...tickDigits(value, 1), ...style }).format(value);
}

export { formatBucket, formatInstant, formatInstantAt } from "./format-time";
