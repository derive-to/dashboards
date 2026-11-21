import { movePoint, plainDecimal } from "../exact/text";
import type { TimeStorage } from "../model/types";
import type { Calendar } from "../query/types";
import { type Reading, readValue, type StoredValue } from "../value/stored";
import {
	isInstant,
	MICROS_PER_SECOND,
	type Micros,
	parseDate,
	parseNaiveTime,
	parseTextTime,
} from "./instant";
import { resolveNaive, startOfDate } from "./zone";

// The one reader of a stored time value, for every source: the oracle, the reference memory
// source and a host's rows all read through it, and the SQL engine's own reading
// (`engine/postgres.ts`) is held to it by `laws/stored.laws.test.ts`. A value reads as an
// instant or is unread with its reason; it is never null unless it was stored null.

type Epoch = "epoch_ms" | "epoch_s";

const unread = (why: string): Reading<Micros> => ({ unread: why });

/** An instant, when it is one the library holds. */
const instant = (micros: Micros): Reading<Micros> =>
	isInstant(micros) ? { value: micros } : unread("is outside years 1 to 9999");

/**
 * A float as whole microseconds: its shortest digits with the point moved `places` to the right,
 * rounded half away from zero. The one rounding of an epoch; the SQL engine rounds the same
 * digits so (`engine/members.ts`), held to it by `laws/unread.laws.test.ts`.
 */
function roundedMicros(digits: string, places: number): Micros {
	const moved = movePoint(digits, places);
	const [whole = "0", part = ""] = moved.replace("-", "").split(".");
	const size = BigInt(whole) + (part.charAt(0) >= "5" ? 1n : 0n);
	return moved.startsWith("-") ? -size : size;
}

/** Seconds or milliseconds since the epoch: a whole number exactly, a fraction to the microsecond. */
function epochValue(storage: Epoch, raw: StoredValue): Reading<Micros> {
	const per = storage === "epoch_ms" ? 1000n : MICROS_PER_SECOND;
	if (typeof raw === "bigint") return instant(raw * per);
	if (typeof raw === "string" && /^-?\d{1,20}$/u.test(raw)) return instant(BigInt(raw) * per);
	const digits = typeof raw === "number" ? plainDecimal(raw) : undefined;
	if (digits === undefined) return unread("is not a finite number");
	return instant(roundedMicros(digits, per.toString().length - 1));
}

/** A `Date` is an instant: read as one by the storages that hold instants, refused by the rest. */
function dateObject(storage: Exclude<TimeStorage, Epoch>, raw: Date): Reading<Micros> {
	const millis = raw.getTime();
	if (Number.isNaN(millis)) return unread("is an invalid Date");
	if (storage === "date" || (typeof storage === "object" && "timestamp" in storage))
		return unread("is a Date, which is an instant; give this column's value as text");
	return instant(BigInt(millis) * 1000n);
}

function textValue(
	storage: Exclude<TimeStorage, Epoch>,
	raw: string,
	zone: string,
): Reading<Micros> {
	if (storage === "date") {
		const date = parseDate(raw);
		return date === undefined
			? unread("is not a YYYY-MM-DD date")
			: instant(startOfDate(date, zone));
	}
	if (typeof storage === "object" && "timestamp" in storage) {
		const naive = parseNaiveTime(raw);
		if (naive === undefined) return unread("is not a wall-clock time");
		const at = resolveNaive(naive, storage.timestamp);
		return at === null ? unread("is a wall-clock time its column's rule excludes") : instant(at);
	}
	const at = parseTextTime(raw);
	return at === undefined ? unread("is not a time with an offset") : instant(at);
}

/**
 * A stored time value read by its declared storage. A date is its first instant in the
 * request's zone, so it buckets as its own date in any zone. Text time is RFC 3339 with `T` or
 * a space (as Postgres prints it, `2026-11-20 10:00:00+00`); a `Date` is its instant; an epoch
 * column takes a number, a `bigint` or digit text. Anything else is unread, with its reason.
 */
export function readTime(
	storage: TimeStorage,
	raw: StoredValue | undefined,
	calendar: Pick<Calendar, "timezone">,
): Reading<Micros> {
	if (raw === null || raw === undefined) return { value: null };
	if (storage === "epoch_ms" || storage === "epoch_s") return epochValue(storage, raw);
	if (raw instanceof Date) return dateObject(storage, raw);
	if (typeof raw !== "string") return unread(`is a ${typeof raw}, not text`);
	return textValue(storage, raw, calendar.timezone);
}

/** The instant a stored time value places its row at: null when stored null or unread. */
export const timeValue = (
	storage: TimeStorage,
	raw: StoredValue | undefined,
	calendar: Pick<Calendar, "timezone">,
): Micros | null => readValue(readTime(storage, raw, calendar));
