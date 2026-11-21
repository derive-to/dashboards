import { wallInstants } from "../scale/calendar";
import { drawable } from "./clean";
import { ChartInputError } from "./input-error";
import type { Bucket, Grain, Measure, TimeTable, TimeX } from "./types";

// Time buckets: how to make them for data that comes with no semantic layer (calendar steps
// from a date in one zone, UTC unless one is given, each named by the date it starts on, as a
// semantic layer names them; inside Derive Dashboards the answer brings its own, in the viewer's
// calendar), and what a bucket says of itself: whether it follows the one before, and whether
// its value is whole.

const DAY = 86_400_000;

const label = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The wall time (held as if it were UTC) the bucket `steps` after `start` starts at. */
function step(start: number, grain: Exclude<Grain, "hour">, steps: number): number {
	const date = new Date(start);
	if (grain === "day") return start + steps * DAY;
	if (grain === "week") return start + steps * 7 * DAY;
	const months = { month: 1, quarter: 3, year: 12 }[grain] * steps;
	const year = date.getUTCFullYear();
	const month = date.getUTCMonth() + months;
	// A start late in a month (the 31st) is held to the last day of a shorter one, so no month
	// is skipped: January 31 steps to February 28, then March 31.
	const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
	return Date.UTC(year, month, Math.min(date.getUTCDate(), last));
}

/** What a bucket's data covers only part of: its start, its end, or both when it is the only bucket. */
function partOf(late: boolean, running: boolean): { partial?: NonNullable<Bucket["partial"]> } {
	if (late && running) return { partial: "both" };
	if (late) return { partial: "start" };
	return running ? { partial: "end" } : {};
}

type Steps = {
	grain: Exclude<Grain, "hour">;
	count: number;
	running?: boolean;
	late?: boolean;
	/** The IANA zone each bucket starts at midnight in, and offset-less text is read in; UTC when left out. */
	timezone?: string;
};

/** A wall time's instant in the buckets' zone. */
type InZone = (wall: number) => number;

/**
 * A host's own rows, at most one per bucket: `at` names each row's date field (a `Date`, or ISO
 * 8601 text: a date or a time, read in the buckets' zone when it has no offset), and each key
 * of `series` a field of values, drawn by its measure.
 */
type Rows<R> = {
	rows: readonly R[];
	at: keyof R & string;
	series: { readonly [K in keyof R & string]?: Measure };
};

/** A row's field; none for a row that is not an object, which a value check then names. */
const field = (row: unknown, key: string): unknown =>
	typeof row === "object" && row !== null ? Reflect.get(row, key) : null;

/** ISO 8601 text: a date, or a date and time with an offset or none (`2026-09-30 23:30:00`). */
const TEXT =
	/^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?([Zz]|([+-])(\d{2}):?(\d{2})?)?)?$/u;

/** The instant ISO 8601 text names: by its offset, else as wall time in the zone; none if no date. */
function textInstant(text: string, inZone: InZone): number | undefined {
	const found = TEXT.exec(text);
	if (found === null) return undefined;
	const n = (i: number) => Number(found[i] ?? 0);
	const ms = Math.floor(Number(`0${found[7] ?? ""}`) * 1000);
	const wall = Date.UTC(n(1), n(2) - 1, n(3), n(4), n(5), n(6), ms);
	if (label(wall) !== text.slice(0, 10) || n(4) > 23 || n(5) > 59 || n(6) > 59) return undefined;
	if (found[8] === undefined) return inZone(wall);
	return wall - (found[9] === "-" ? -60_000 : 60_000) * (n(10) * 60 + n(11));
}

/** A row's date as an instant, refused at its path when it is missing or is no date. */
function instantOf(when: unknown, path: string, inZone: InZone): number {
	if (when === undefined || when === null)
		throw new ChartInputError(path, "Expected the row's date; the field is missing.");
	const ms =
		when instanceof Date
			? when.getTime()
			: typeof when === "string"
				? textInstant(when, inZone)
				: when;
	if (typeof ms !== "number" || Number.isNaN(ms))
		throw new ChartInputError(path, "Expected a Date or ISO 8601 text such as 2026-09-30T23:30.");
	return ms;
}

/**
 * Which row is in each bucket, by index. A row whose date falls in no bucket, or in one another
 * row is in, is refused at its date's path.
 */
function rowOfBucket<R>(buckets: readonly Bucket[], given: Rows<R>, inZone: InZone) {
	if (!Array.isArray(given.rows)) throw new ChartInputError("rows", "Expected a list.");
	const rowOf = Array.from<number | undefined>({ length: buckets.length });
	for (const [i, row] of given.rows.entries()) {
		const path = `rows[${String(i)}].${given.at}`;
		const ms = instantOf(field(row, given.at), path, inZone);
		const place = buckets.findIndex((b) => b.from <= ms && ms < b.to);
		if (place < 0) throw new ChartInputError(path, "Expected a date inside the buckets.");
		if (rowOf[place] !== undefined)
			throw new ChartInputError(path, "Expected one row per bucket; another row is in this one.");
		rowOf[place] = i;
	}
	return rowOf;
}

/** The rows as the table a time chart reads: a series per field, `null` in a bucket with no row. */
function tableOf<R>(x: TimeX, given: Rows<R>, inZone: InZone): TimeTable {
	const rowOf = rowOfBucket(x.buckets, given, inZone);
	const measures = Object.entries<Measure | undefined>(given.series);
	return {
		x,
		series: measures.flatMap(([key, measure]) =>
			measure === undefined
				? []
				: {
						key,
						label: measure.label,
						measure,
						values: rowOf.map((i) =>
							drawable(field(i === undefined ? {} : given.rows[i], key), `rows[#].${key}`, i),
						),
					},
		),
	};
}

/**
 * `count` buckets of a grain from a date (`2025-01-01`), each from its first day's midnight in
 * `timezone` (UTC when left out). With `running`, the last one's data stops part of the way
 * through it; with `late`, the first one's starts part of the way in.
 * Given a host's own `rows` too, the table a time chart reads: each row in the bucket its `at`
 * date falls in, and a series for each field `series` names.
 */
export function timeBuckets(from: string, how: Steps): TimeX;
export function timeBuckets<R>(from: string, how: Steps & Rows<R>): TimeTable;
export function timeBuckets<R>(from: string, how: Steps & Partial<Rows<R>>): TimeX | TimeTable {
	const inZone = zoneOf(how.timezone ?? "UTC");
	const x = bucketsOf(from, how, inZone);
	const { rows, at, series = {} } = how;
	if (rows === undefined) return x;
	if (typeof at !== "string") throw new ChartInputError("at", "Expected the rows' date field.");
	return tableOf(x, { rows, at, series }, inZone);
}

function zoneOf(timezone: string): InZone {
	try {
		return wallInstants(timezone);
	} catch {
		throw new ChartInputError("timezone", "Expected an IANA time zone such as America/New_York.");
	}
}

/** The buckets, each checked how it was asked for. */
function bucketsOf(from: string, how: Steps, inZone: InZone): TimeX {
	if (!["day", "week", "month", "quarter", "year"].includes(how.grain))
		throw new ChartInputError("grain", "Expected day, week, month, quarter or year.");
	if (!Number.isSafeInteger(how.count) || how.count < 0)
		throw new ChartInputError("count", "Expected a nonnegative whole number of buckets.");
	const start = Date.parse(`${from}T00:00:00Z`);
	if (!Number.isFinite(start) || label(start) !== from)
		throw new ChartInputError("from", "Expected a calendar date such as 2026-01-31.");
	const list = Array.from({ length: how.count }, (_v, i): Bucket => {
		const at = step(start, how.grain, i);
		return {
			label: label(at),
			from: inZone(at),
			to: inZone(step(start, how.grain, i + 1)),
			...partOf(how.late === true && i === 0, how.running === true && i === how.count - 1),
		};
	});
	return { grain: how.grain, buckets: list };
}

/** Whether a bucket follows the one before it with no bucket missing between. */
export function follows(buckets: readonly Bucket[], index: number): boolean {
	const before = buckets[index - 1];
	const bucket = buckets[index];
	if (before === undefined || bucket === undefined) return false;
	// A clock change moves a boundary by an hour; a missing bucket leaves a bucket's length.
	return bucket.from - before.to < (bucket.to - bucket.from) / 2;
}

/** Whether a bucket's value is not whole at its start: the data begins part of the way into it. */
export const starting = (bucket: Bucket | undefined) =>
	bucket?.partial === "start" || bucket?.partial === "both";

/** Whether a bucket's value is not whole at its end: the period still running. */
export const running = (bucket: Bucket | undefined) =>
	bucket?.partial === "end" || bucket?.partial === "both";
