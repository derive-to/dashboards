import type { Calendar, ResolvedRange } from "../query/types";
import { labelStart, nextBucketStart } from "../time/bucket";
import { formatTextTime, type Micros, parseTextTime } from "../time/instant";
import type { Span } from "../time/range";
import { type Moment, momentMicros } from "../time/temporal";
import type { ResultColumn, ResultRows, TimeAxis, TimeBucket } from "./types";

/** A resolved range as instants; none when it is absent or does not read. */
function spanOf(range: ResolvedRange | undefined): Span | undefined {
	const from = range === undefined ? undefined : parseTextTime(range.from);
	const to = range === undefined ? undefined : parseTextTime(range.to);
	return from === undefined || to === undefined ? undefined : { from, to };
}

/** Which end of a bucket a range leaves out, when it leaves any out. */
function partialOf(bucket: Span, range: Span | undefined): Pick<TimeBucket, "partial"> {
	if (range === undefined) return {};
	const start = range.from > bucket.from;
	const end = range.to < bucket.to;
	if (start && end) return { partial: "both" };
	if (start) return { partial: "start" };
	return end ? { partial: "end" } : {};
}

/** What an answer read around a bucket: its range, which stops at `now` inside the bucket `now` is in. */
function readTo(bucket: Span, range: Span | undefined, now: Micros): Span | undefined {
	if (now < bucket.from || now >= bucket.to) return range;
	const { from, to } = range ?? bucket;
	return { from, to: to < now ? to : now };
}

/**
 * The part of one bucket an answer reads, marked as `timeAxis` marks it: "Nov 9 to Nov 11" and
 * running for the week of Nov 9 read through Nov 11, or for one `now` is in. Its own instants
 * when it is read whole.
 */
export function bucketWithin(
	bucket: ResolvedRange,
	range: ResolvedRange | undefined,
	now: Moment,
): ResolvedRange & Pick<TimeBucket, "partial"> {
	const own = spanOf(bucket);
	const span = own === undefined ? undefined : readTo(own, spanOf(range), momentMicros(now));
	if (own === undefined || span === undefined) return bucket;
	return {
		from: span.from > own.from ? formatTextTime(span.from) : bucket.from,
		to: span.to < own.to ? formatTextTime(span.to) : bucket.to,
		...partialOf(own, span),
	};
}

/** A bucket as far as its wholeness goes: the answer's, or one a chart made of its own. */
type Partial = { partial?: TimeBucket["partial"] | undefined } | undefined;

/** Whether a bucket is still running: its value stops part of the way through, "so far". */
export const isRunning = (bucket: Partial): boolean =>
	bucket?.partial === "end" || bucket?.partial === "both";

/** Whether a bucket's value starts part of the way into it: the range begins inside it. */
export const isStarting = (bucket: Partial): boolean =>
	bucket?.partial === "start" || bucket?.partial === "both";

/** The bucket labels the rows name, each once, in the order they first appear. */
function labelsOf(rows: ResultRows, at: number): string[] {
	const cells = rows.flatMap((row) => {
		const cell = row[at];
		return typeof cell === "string" ? [cell] : [];
	});
	return [...new Set(cells)];
}

/**
 * The time buckets an answer's rows name, as instants, in time order. Each runs from its first
 * instant to the next bucket's by the answer's calendar, so a day is 23 or 25 hours across a
 * clock change and a week starts on the calendar's day. A bucket the answer's range covers only
 * part of is marked: the week still running, or a first month the range starts inside. So is the
 * one `now` falls in, whatever later day the range ends on. The engine's own calendar decides
 * all of it, so no client works a bucket's end out again.
 *
 * None for an answer with no time bucket column.
 */
export function timeAxis(
	answer: { columns: readonly ResultColumn[]; rows: ResultRows },
	at: { range: ResolvedRange | undefined; calendar: Calendar; now: Micros },
): TimeAxis | undefined {
	const { calendar, now } = at;
	const column = answer.columns.findIndex((c) => c.role === "time");
	const grain = answer.columns[column]?.grain;
	if (grain === undefined) return undefined;
	const span = spanOf(at.range);
	const buckets = labelsOf(answer.rows, column)
		.flatMap((label) => {
			const from = labelStart(label, grain, calendar);
			return from === undefined
				? []
				: [{ label, from, to: nextBucketStart(from, grain, calendar) }];
		})
		.toSorted((a, b) => Number(a.from > b.from) - Number(a.from < b.from))
		.map(
			(b): TimeBucket => ({
				label: b.label,
				from: formatTextTime(b.from),
				to: formatTextTime(b.to),
				...partialOf(b, readTo(b, span, now)),
			}),
		);
	return { grain, buckets };
}

/** Rows with the time buckets they name, when their answer has a time bucket column. */
export function withTime(
	columns: readonly ResultColumn[],
	rows: ResultRows,
	at: { range: ResolvedRange | undefined; calendar: Calendar; now: Micros },
): { rows: ResultRows; time?: TimeAxis } {
	const time = timeAxis({ columns, rows }, at);
	return time === undefined ? { rows } : { rows, time };
}
