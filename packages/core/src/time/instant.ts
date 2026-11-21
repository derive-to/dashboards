import { answerInvalid } from "../error/refusal";
import { instantAt, Temporal } from "./temporal";
import { DATE_ONLY, INSTANTS, matchTime } from "./text-time";

// The reader of text time is in `text-time.ts`, which needs no calendar library; it is named
// here too, beside the readers that do.
export {
	INSTANTS,
	isInstant,
	MICROS_PER_DAY,
	MICROS_PER_HOUR,
	MICROS_PER_SECOND,
	parseTextTime,
} from "./text-time";

/**
 * Microseconds since 1970-01-01T00:00:00Z, as a whole `bigint`: exact for every instant from
 * year 1 to 9999 (and past), where a `number` loses a microsecond beyond about 2255. A float
 * cannot be passed where an instant is expected; read one with `parseTextTime` or `momentMicros`.
 */
export type Micros = bigint;

/**
 * Whole microseconds as a database returns a `bigint` column: a `bigint`, its digits as text
 * (node-postgres), or a safe integer. Anything else is a driver fault, refused, never rounded.
 */
export function wholeMicros(raw: unknown, column: string): Micros {
	if (typeof raw === "bigint") return raw;
	if (typeof raw === "string" && /^-?\d+$/u.test(raw)) return BigInt(raw);
	if (typeof raw === "number" && Number.isSafeInteger(raw)) return BigInt(raw);
	throw answerInvalid(
		column,
		`the driver returned ${String(raw)} where whole microseconds were expected.`,
	);
}

/** The later of two instants. */
export const latest = (a: Micros, b: Micros): Micros => (a > b ? a : b);

/** The earlier of two instants. */
export const earliest = (a: Micros, b: Micros): Micros => (a < b ? a : b);

/** A wall-clock time with no offset, as a naive timestamp column stores it, to the microsecond. */
export function parseNaiveTime(text: string): Temporal.PlainDateTime | undefined {
	if (matchTime(text, false) === undefined) return undefined;
	try {
		const cut = text.replace(/(\.\d{6})\d+/u, "$1");
		return Temporal.PlainDateTime.from(cut, { overflow: "reject" });
	} catch {
		return undefined;
	}
}

/** A `date` value: a calendar day. Undefined when it is not a real day. */
export function parseDate(text: string): Temporal.PlainDate | undefined {
	if (!DATE_ONLY.test(text)) return undefined;
	try {
		return Temporal.PlainDate.from(text, { overflow: "reject" });
	} catch {
		return undefined;
	}
}

/**
 * An instant as text time in UTC, with all six fraction digits: the inverse of parseTextTime.
 * The end of the instants held (`INSTANTS.to`, in year 10000) is written as text time writes it
 * in four digits, `INSTANTS.toText`, so a range that ends there reads back.
 */
export function formatTextTime(instant: Micros): string {
	if (instant === INSTANTS.to) return INSTANTS.toText;
	return instantAt(instant).toString({ fractionalSecondDigits: 6 });
}
