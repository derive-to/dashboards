import { dateMillis, textMillis, wallClock } from "@derive-to/dashboards-core";
import { drawable, keysOf, knownKeys, readValues } from "./clean";
import { ChartInputError } from "./input-error";
import type { Bucket, Grain, Measure, TimeTable, TimeX } from "./types";

// Time buckets: how to make them for data that comes with no semantic layer (calendar steps
// from a date in one zone, UTC unless one is given, each named by the date it starts on, as a
// semantic layer names them; inside Derive Dashboards the answer brings its own, in the viewer's
// calendar), and whether a bucket follows the one before (whether its value is whole is
// core's, `isRunning` and `isStarting`, as the dashboards read it).

const DAY = 86_400_000;

const label = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The wall time (held as if it were UTC) the bucket `steps` after `start` starts at. */
function step(start: number, grain: Exclude<Grain, "hour" | "minute">, steps: number): number {
	if (grain === "day") return start + steps * DAY;
	if (grain === "week") return start + steps * 7 * DAY;
	const date = new Date(start);
	const months = { month: 1, quarter: 3, year: 12 }[grain] * steps;
	// A start late in a month (the 31st) is held to the last day of a shorter one, so no month
	// is skipped: January 31 steps to February 28, then March 31.
	return dateMillis(date.getUTCFullYear(), date.getUTCMonth() + 1 + months, date.getUTCDate());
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

/** Wall time in the buckets' zone: a row's instant, and a day's first (core's `wallClock`). */
type InZone = ReturnType<typeof wallClock>;

/**
 * A host's own rows, at most one per bucket: `at` names each row's date field (a `Date`, or text
 * in core's grammar: a date, or a time to the second, read in the buckets' zone when it has no
 * offset), and each key of `series` a field some row has, drawn by its measure.
 */
type Rows<R> = {
	rows: readonly R[];
	at: keyof R & string;
	series: { readonly [K in keyof R & string]?: Measure };
};

/** A row's field; none for a row that is not an object, which a value check then names. */
const field = (row: unknown, key: string): unknown =>
	typeof row === "object" && row !== null ? Reflect.get(row, key) : null;

/** A row's date as an instant, refused at its path when it is missing or is no date. */
function instantOf(when: unknown, path: string, inZone: InZone): number {
	if (when === undefined || when === null)
		throw new ChartInputError(path, "Expected the row's date; the field is missing.");
	if (when instanceof Date && !Number.isNaN(when.getTime())) return when.getTime();
	// Core's grammar for text time; a naive time or a date is wall time in the buckets' zone.
	const text = typeof when === "string" ? textMillis(when) : undefined;
	if (text === undefined)
		throw new ChartInputError(
			path,
			"Expected a Date, or text such as 2026-09-30, 2026-09-30T23:30:00 or 2026-09-30T23:30:00Z.",
		);
	return text.wall ? inZone.instant(text.ms) : text.ms;
}

/** The bucket an instant falls in, by index, halving the buckets (they run in order); -1 for none. */
function bucketAt(buckets: readonly Bucket[], ms: number): number {
	let low = 0;
	let high = buckets.length - 1;
	while (low <= high) {
		const middle = (low + high) >> 1;
		const bucket = buckets[middle];
		if (bucket === undefined || ms < bucket.from) high = middle - 1;
		else if (ms >= bucket.to) low = middle + 1;
		else return middle;
	}
	return -1;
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
		const place = bucketAt(buckets, ms);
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
	for (const [key] of measures)
		if (given.rows.length > 0 && given.rows.every((row) => field(row, key) === undefined))
			throw new ChartInputError(`series.${key}`, "Expected a field the rows have; no row has it.");
	return {
		x,
		series: measures.flatMap(([key, measure]) =>
			measure === undefined
				? []
				: {
						key,
						label: measure.label,
						measure,
						...readValues(
							rowOf.map((i) => field(i === undefined ? {} : given.rows[i], key)),
							(value, place) => drawable(value, `rows[#].${key}`, rowOf[place]),
							{ measure },
						),
					},
		),
	};
}

/** The keys `timeBuckets` takes: any other is refused, with the one it most likely meant. */
const HOW = keysOf<Steps & Rows<Record<string, unknown>>>({
	grain: true,
	count: true,
	running: true,
	late: true,
	timezone: true,
	rows: true,
	at: true,
	series: true,
});

/**
 * For minutes, start on a whole minute (e.g. 2026-11-01T05:30:00Z). Otherwise,
 * `count` buckets of a grain from a date (`2025-01-01`), each from its first day's midnight in
 * `timezone` (UTC when left out). With `running`, the last one's data stops part of the way
 * through it; with `late`, the first one's starts part of the way in.
 * Given a host's own `rows` too, the table a time chart reads: each row in the bucket its `at`
 * date falls in, and a series for each field `series` names.
 */
export function timeBuckets(from: string, how: Steps): TimeX;
export function timeBuckets<R>(from: string, how: Steps & Rows<R>): TimeTable;
export function timeBuckets<R>(from: string, how: Steps & Partial<Rows<R>>): TimeX | TimeTable {
	knownKeys(how, HOW);
	const inZone = zoneOf(how.timezone ?? "UTC");
	const x = bucketsOf(from, how, inZone);
	const { rows, at, series = {} } = how;
	if (rows === undefined) return x;
	if (typeof at !== "string") throw new ChartInputError("at", "Expected the rows' date field.");
	return tableOf(x, { rows, at, series }, inZone);
}

function zoneOf(timezone: string): InZone {
	try {
		return wallClock(timezone);
	} catch {
		throw new ChartInputError("timezone", "Expected an IANA time zone such as America/New_York.");
	}
}

/** Absolute minutes keep both occurrences of a repeated local time. */
function minutes(from: string, how: Steps, inZone: InZone): TimeX {
	const start = instantOf(from, "from", inZone);
	const size = 60_000;
	// instantOf has millisecond precision. Reject a smaller nonzero fraction too.
	if (start % size !== 0 || /\.\d*[1-9]/u.test(from))
		throw new ChartInputError("from", "Expected the start of a minute.");
	const buckets = Array.from({ length: how.count }, (_, i) => {
		const at = start + i * size;
		return {
			label: new Date(at).toISOString(),
			from: at,
			to: at + size,
			...partOf(how.late === true && i === 0, how.running === true && i === how.count - 1),
		};
	});
	return { grain: "minute", buckets, zone: how.timezone ?? "UTC" };
}

/** The buckets, each checked how it was asked for. */
function bucketsOf(from: string, how: Steps, inZone: InZone): TimeX {
	if (!Number.isSafeInteger(how.count) || how.count < 0)
		throw new ChartInputError("count", "Expected a nonnegative whole number of buckets.");
	const { grain } = how;
	if (grain === "minute") return minutes(from, how, inZone);
	if (!["day", "week", "month", "quarter", "year"].includes(grain))
		throw new ChartInputError("grain", "Expected minute, day, week, month, quarter or year.");
	const start = Date.parse(`${from}T00:00:00Z`);
	if (!Number.isFinite(start) || label(start) !== from)
		throw new ChartInputError("from", "Expected a calendar date such as 2026-01-31.");
	const list = Array.from({ length: how.count }, (_v, i): Bucket => {
		const at = step(start, grain, i);
		return {
			label: label(at),
			from: inZone.dayStart(at),
			to: inZone.dayStart(step(start, grain, i + 1)),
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
