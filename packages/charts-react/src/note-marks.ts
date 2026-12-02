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
 * When a span's end starts in the chart's zone: a day (`YYYY-MM-DD`) at its first instant there,
 * an instant as itself. A week or month chart has no bucket for most days. The day starts where the
 * zone's date last turns to it near its UTC midnight: after a gap at midnight, the gap's end; where
 * midnight comes twice, the later one (as the calendar's own `startOfDate`). Zone offsets are whole
 * quarter hours, so a quarter-hour scan finds every turn.
 */
function dayStartIn(end: string, zone: string): number {
	const utc = Date.parse(end);
	if (!/^\d{4}-\d{2}-\d{2}$/u.test(end) || Number.isNaN(utc)) return utc;
	let start = utc;
	for (let at = utc - REACH; at <= utc + REACH; at += QUARTER)
		if (dayIn(at - QUARTER, zone) < end && dayIn(at, zone) >= end) start = at;
	return start;
}

const QUARTER = 900_000;
/** Farther than any zone's midnight is from UTC midnight (UTC-12 to UTC+14). */
const REACH = 15 * 3_600_000;

const dayFormats = new Map<string, Intl.DateTimeFormat>();
/** The local date of an instant in a zone, as `YYYY-MM-DD`. */
function dayIn(at: number, zone: string): string {
	let format = dayFormats.get(zone);
	if (format === undefined) {
		format = new Intl.DateTimeFormat("en-CA", {
			timeZone: zone,
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
		});
		dayFormats.set(zone, format);
	}
	return format.format(at);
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
