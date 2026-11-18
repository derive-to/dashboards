import { type Grain, isMark, type ResultCell, type ResultColumn } from "@derive-to/dashboards-core";
import { type CellFormat, ENGLISH } from "./messages";

function currencyOf(unit: string | undefined): string | undefined {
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
type Shape = Pick<ResultColumn, "type" | "grain" | "unit" | "format" | "signed" | "fraction">;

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
	if (typeof cell === "string") return formatText(cell, column, locale, format.timeZone);
	if (typeof cell === "boolean") return cell ? messages.drillYes : messages.drillNo;
	return numberText(cell, column, locale);
}

/** Number formats by locale and style: making one costs fifty times a format, and a table or a chart would make one for every cell. */
const FORMATS = new Map<string, Intl.NumberFormat>();

/** The number format for a locale and a style, made once. */
function numberFormat(locale: string | undefined, style: Intl.NumberFormatOptions) {
	const key = `${locale ?? ""}|${JSON.stringify(style)}`;
	const made = FORMATS.get(key) ?? new Intl.NumberFormat(locale, style);
	FORMATS.set(key, made);
	return made;
}

/**
 * How many digits a number keeps: `places` after the point, unless that would write a number
 * that is not zero as zero. Then it keeps its first two figures (0.0004), so a value never
 * reads as nothing while it is something.
 */
const digitsFor = (value: number, places: number): Intl.NumberFormatOptions =>
	value !== 0 && Math.abs(value) < 0.5 * 10 ** -places
		? { maximumSignificantDigits: 2 }
		: { maximumFractionDigits: places };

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
		return numberFormat(locale, { ...digitsFor(cell, 2), ...style }).format(cell);
	}
	return exactText(cell.v, currency, locale);
}

/**
 * The digits a share (0.425 for 42.5%) is written in. Whole percents read cleanly (67%); below
 * 10% one decimal keeps small rates apart (4.5%); under a twentieth of a percent a share that
 * is not zero keeps its first two figures, never "0.0%".
 */
function percentDigits(share: number): Intl.NumberFormatOptions {
	if (share !== 0 && Math.abs(share) < 0.0005) return { maximumSignificantDigits: 2 };
	const places = Math.abs(share) >= 0.1 || share === 0 ? 0 : 1;
	return { minimumFractionDigits: places, maximumFractionDigits: places };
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
	const share = (typeof cell === "number" ? cell : Number(cell.v)) / (how.fraction ? 1 : 100);
	const style = {
		style: "percent" as const,
		...percentDigits(share),
		signDisplay: signed ? ("exceptZero" as const) : ("auto" as const),
	};
	if (typeof cell === "number")
		return numberFormat(locale, style).format(how.fraction ? cell : cell / 100);
	// Intl formats decimal text exactly (ES2023 NumberFormat v3); the type only lacks the brand.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	return numberFormat(locale, style).format(`${cell.v}${shift}` as `${number}`);
}

const DURATION_UNITS = [
	["day", 86_400],
	["hour", 3600],
	["minute", 60],
	["second", 1],
] as const;

/** Seconds in the largest unit that keeps the value at one or more: 90 is "1.5 min". */
function durationText(seconds: number, locale?: string): string {
	const size = Math.abs(seconds);
	const [unit, per] = DURATION_UNITS.find(([, n]) => size >= n) ?? ["second", 1];
	return numberFormat(locale, {
		style: "unit",
		unit,
		unitDisplay: "short",
		...digitsFor(seconds / per, 1),
	}).format(seconds / per);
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

/** Decimal text in the viewer's locale, exactly: Intl formats the digits, never a float. */
function exactText(text: string, currency: string | undefined, locale?: string): string {
	const cents = text.split(".")[1] ?? "";
	const style = currency === undefined ? {} : { style: "currency" as const, currency };
	// Whole amounts read without ".00" (1,168,000); anything with cents keeps two places.
	const places = /^0*$/u.test(cents) ? 0 : currency === undefined ? Math.min(cents.length, 2) : 2;
	// The float only chooses how many digits are kept; the digits written are the text's own.
	const size = Math.abs(Number(text));
	const fraction =
		size !== 0 && size < 0.5 * 10 ** -places
			? { maximumSignificantDigits: 2 }
			: { minimumFractionDigits: places, maximumFractionDigits: places };
	const written = numberFormat(locale, { ...fraction, ...style }).format(
		// Intl formats decimal text exactly (ES2023 NumberFormat v3); the type only lacks the brand.
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		text as `${number}`,
	);
	// An amount past what Intl holds is written as infinite: its own digits are the truth.
	return written.includes("∞") ? text : written;
}

/** A short axis label: 12K, $1.2M. */
export function formatTick(value: number, column?: ResultColumn, locale?: string): string {
	if (column?.format === "percent")
		// A fraction (0.55) is what Intl's percent multiplies; points (55) are divided first.
		return numberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(
			column.fraction === true ? value : value / 100,
		);
	if (column?.format === "duration") return durationText(value, locale);
	const currency = currencyOf(column?.unit);
	const style = currency === undefined ? {} : { style: "currency" as const, currency };
	return numberFormat(locale, {
		notation: "compact",
		maximumFractionDigits: 1,
		...style,
	}).format(value);
}

const DATE_LABEL = /^\d{4}-\d{2}-\d{2}$/u;

const BUCKET_FORMATS: Record<Exclude<Grain, "hour">, Intl.DateTimeFormatOptions> = {
	day: { month: "short", day: "numeric" },
	week: { month: "short", day: "numeric" },
	month: { month: "short", year: "numeric" },
	quarter: { month: "short", year: "numeric" },
	year: { year: "numeric" },
};

/**
 * A time bucket's label for a person: "Nov 2" for a day or week, "Jun 2026" for a month or
 * the month a (possibly fiscal) quarter starts. The label names a calendar date, so it is formatted as that date,
 * not as an instant in any zone. Hour labels stay as sent.
 */
export function formatBucket(label: string, grain: Grain, locale?: string): string {
	if (grain === "hour" || !DATE_LABEL.test(label)) return label;
	const [year = 0, month = 1, day = 1] = label.split("-").map(Number);
	const date = new Date(Date.UTC(year, month - 1, day));
	return new Intl.DateTimeFormat(locale, { ...BUCKET_FORMATS[grain], timeZone: "UTC" }).format(
		date,
	);
}

/** An instant (text time to the microsecond) as a date and time, in a zone (the dashboard's) or the viewer's own. */
export function formatInstant(text: string, locale?: string, timeZone?: string): string {
	const date = new Date(text.replace(/(\.\d{3})\d+/u, "$1"));
	if (Number.isNaN(date.getTime())) return text;
	return new Intl.DateTimeFormat(locale, {
		dateStyle: "medium",
		timeStyle: "short",
		...(timeZone === undefined ? {} : { timeZone }),
	}).format(date);
}

/**
 * The bucket an instant starts, named at its grain in a zone, as a chart names it: "Nov 9" for
 * a day or week, "Jul 2026" for a month, and a date with its clock time for an hour. A text
 * that is not a time is given back as it is, as `formatInstant` gives it.
 */
export function formatInstantAt(
	text: string,
	grain: Grain,
	locale?: string,
	timeZone?: string,
): string {
	const date = new Date(text.replace(/(\.\d{3})\d+/u, "$1"));
	if (Number.isNaN(date.getTime())) return text;
	const options =
		grain === "hour"
			? { dateStyle: "medium" as const, timeStyle: "short" as const }
			: BUCKET_FORMATS[grain];
	return new Intl.DateTimeFormat(locale, {
		...options,
		...(timeZone === undefined ? {} : { timeZone }),
	}).format(date);
}
