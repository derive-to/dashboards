import type { EventMark, TimeTable } from "@derive-to/dashboards-charts";
import { type Note, unusualPoints } from "@derive-to/dashboards-core";
import type { TileRendererProps } from "@derive-to/dashboards-react";

// What a chart over time marks of its tile's notes (the notes plugin): a point note at its
// bucket, a range note as the span it covers (cut to the chart's), and up to three points of the first series that stand
// out. Only with notes on (`props.notes` given): a host without notes gets no marks, none
// computed. A note at another grain, or on a bucket the chart does not draw, is not marked.

const LONGEST = 48;

const shortened = (text: string) =>
	text.length <= LONGEST ? text : `${text.slice(0, LONGEST - 1).trimEnd()}…`;

/** A note's words on its mark: an agent's say so first. */
const labelOf = (note: Note, props: TileRendererProps) =>
	shortened(note.author.kind === "agent" ? `${props.messages.agentNote}: ${note.text}` : note.text);

/** The middle of a bucket, where its mark stands. */
const middleOf = (data: TimeTable, index: number) => {
	const bucket = data.x.buckets[index];
	return bucket === undefined ? undefined : (bucket.from + bucket.to) / 2;
};

/** The mark of one note on this chart, if it has a place on it. */
function markOf(
	note: Note,
	at: { props: TileRendererProps; data: TimeTable; pointOf: ReadonlyMap<string, number> },
): EventMark | undefined {
	const { props, data, pointOf } = at;
	if ("point" in note.at) {
		if (note.at.point.grain !== data.x.grain) return undefined;
		const index = pointOf.get(note.at.point.bucket);
		const middle = index === undefined ? undefined : middleOf(data, index);
		return middle === undefined ? undefined : { at: middle, label: labelOf(note, props) };
	}
	if ("range" in note.at) {
		const [first] = data.x.buckets;
		const last = data.x.buckets.at(-1);
		if (first === undefined || last === undefined) return undefined;
		// The part of the span the chart draws: a range that starts before it still shows. A day
		// the chart draws as a bucket is where that bucket starts, in the chart's own zone.
		const zone = props.answer.receipt.calendar.timezone;
		const startOf = (end: string) => {
			const index = pointOf.get(end);
			const bucket = index === undefined ? undefined : data.x.buckets[index];
			return bucket === undefined ? dayStartIn(end, zone) : bucket.from;
		};
		const from = Math.max(startOf(note.at.range.from), first.from);
		const to = Math.min(startOf(note.at.range.to), last.to);
		if (!(from < to)) return undefined;
		return { at: from, to, label: labelOf(note, props) };
	}
	return undefined;
}

/**
 * When a span's end starts in the chart's zone: a day (`YYYY-MM-DD`) at its midnight there, an
 * instant as itself. A week or month chart has no bucket for most days, so the day is placed by
 * its zone's offset on it, not read as UTC.
 */
function dayStartIn(end: string, zone: string): number {
	const utc = Date.parse(end);
	if (!/^\d{4}-\d{2}-\d{2}$/u.test(end) || Number.isNaN(utc)) return utc;
	// The zone's offset at that midnight: read once at the UTC midnight, then again at the guess,
	// so a day the clocks change on lands on its own local midnight.
	const first = utc - offsetAt(utc, zone);
	const guess = utc - offsetAt(first, zone);
	// Where the clocks skip midnight, the day starts at its first instant: the hour after the gap.
	return dayIn(guess, zone) < end ? guess + HOUR : guess;
}

const HOUR = 3_600_000;

/** The local date of an instant in a zone, as `YYYY-MM-DD`. */
const dayIn = (at: number, zone: string) =>
	new Intl.DateTimeFormat("en-CA", { timeZone: zone, dateStyle: "short" }).format(at);

/** How far a zone's wall clock is ahead of UTC at an instant, in milliseconds. */
function offsetAt(at: number, zone: string): number {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone: zone,
		hourCycle: "h23",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	}).formatToParts(at);
	const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
	const wall = Date.UTC(
		part("year"),
		part("month") - 1,
		part("day"),
		part("hour"),
		part("minute"),
		part("second"),
	);
	return wall - (at - (at % 1000));
}

/** The marks a chart over time draws for its tile's notes and the points that stand out. */
export function noteMarks(
	props: TileRendererProps,
	data: TimeTable,
	pointOf: ReadonlyMap<string, number>,
): EventMark[] {
	const { notes } = props;
	if (notes === undefined) return [];
	const marks = notes.flatMap((note) => markOf(note, { props, data, pointOf }) ?? []);
	// A host can leave a tile's points that stand out unmarked (`display.unusual: false`, a host's
	// own option); its notes still mark.
	if (props.widget.display?.["unusual"] === false) return marks;
	const noted = new Set(marks.map((m) => m.at));
	const [first] = data.series;
	const values = (first?.values ?? []).map((v) => (typeof v === "number" ? v : null));
	const unusual = unusualPoints(values).flatMap((u) => {
		const middle = middleOf(data, u.index);
		// A point a note is already on keeps the note's words.
		return middle === undefined || noted.has(middle)
			? []
			: [{ at: middle, label: props.messages.unusualPoint(u.direction) }];
	});
	return [...marks, ...unusual];
}
