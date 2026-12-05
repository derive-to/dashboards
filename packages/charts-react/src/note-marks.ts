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
	if ("range" in note.at) return spanMark(note.at.range, labelOf(note, props), at);
	return undefined;
}

/**
 * A range note's span: the buckets it touches, whole, from the start of the one it starts in to
 * the end of the one its last instant is in (its end is exclusive), so a span over a week's days
 * covers that week on a weekly chart. Cut to what the chart draws. A day starts in the chart's
 * own zone.
 */
function spanMark(
	range: { from: string; to: string },
	label: string,
	at: { props: TileRendererProps; data: TimeTable },
): EventMark | undefined {
	const { buckets } = at.data.x;
	const [first] = buckets;
	const last = buckets.at(-1);
	if (first === undefined || last === undefined) return undefined;
	const zone = at.props.answer.receipt.calendar.timezone;
	const holding = (t: number) => bucketHolding(buckets, t);
	const start = dayStartIn(range.from, zone);
	const end = dayStartIn(range.to, zone);
	// A span that ends where it starts, or before, covers nothing: no band.
	if (!(start < end)) return undefined;
	const from = Math.max(holding(start)?.from ?? start, first.from);
	const to = Math.min(holding(end - 1)?.to ?? end, last.to);
	return from < to ? { at: from, to, label } : undefined;
}

/** The bucket an instant falls in, by halving: a chart's buckets are in order and touch. */
function bucketHolding<B extends { from: number; to: number }>(
	buckets: readonly B[],
	t: number,
): B | undefined {
	let low = 0;
	let high = buckets.length - 1;
	while (low <= high) {
		const middle = (low + high) >> 1;
		const bucket = buckets[middle];
		if (bucket === undefined) return undefined;
		if (t < bucket.from) high = middle - 1;
		else if (t >= bucket.to) low = middle + 1;
		else return bucket;
	}
	return undefined;
}

/**
 * When a span's end starts in the chart's zone: a day (`YYYY-MM-DD`) at its first instant there,
 * an instant as itself. A week or month chart has no bucket for most days. The day starts where the
 * zone's date last turns to it near its local midnight: after a gap at midnight, the gap's end;
 * where midnight comes twice, the later one (as the calendar's own `startOfDate`). Zone offsets
 * are whole quarter hours and move by at most a few hours at once, so a quarter-hour scan a few
 * hours either side of midnight at the day's UTC offset finds every turn.
 */
function dayStartIn(end: string, zone: string): number {
	const utc = Date.parse(end);
	if (!/^\d{4}-\d{2}-\d{2}$/u.test(end) || Number.isNaN(utc)) return utc;
	const key = `${zone} ${end}`;
	const known = dayStarts.get(key);
	if (known !== undefined) return known;
	const near = utc - offsetIn(utc, zone);
	let start = near;
	for (let at = near - NEAR; at <= near + NEAR; at += QUARTER)
		if (dayIn(at - QUARTER, zone) < end && dayIn(at, zone) >= end) start = at;
	if (dayStarts.size >= DAY_STARTS_KEPT) dayStarts.clear();
	dayStarts.set(key, start);
	return start;
}

const QUARTER = 900_000;
/** Farther than a zone's clocks move at once, either side of its midnight. */
const NEAR = 3 * 3_600_000;
const DAY_STARTS_KEPT = 4096;
const dayStarts = new Map<string, number>();

const offsetFormats = new Map<string, Intl.DateTimeFormat>();
/** How far a zone's clocks are ahead of UTC at an instant, in milliseconds. */
function offsetIn(at: number, zone: string): number {
	let format = offsetFormats.get(zone);
	if (format === undefined) {
		format = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" });
		offsetFormats.set(zone, format);
	}
	const name = format.formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "";
	const match = /([+-])(\d{2}):?(\d{2})?/u.exec(name);
	if (match === null) return 0;
	const sign = match[1] === "-" ? -1 : 1;
	return sign * (Number(match[2]) * 60 + Number(match[3] ?? 0)) * 60_000;
}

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
	// A point a note is already on keeps the note's words.
	const free = unusualPoints(values).filter((u) => {
		const middle = middleOf(data, u.index);
		return middle !== undefined && !noted.has(middle);
	});
	// One mark, on the run that holds the point furthest out: several stacked over a small chart,
	// each said the same way, read as noise.
	const [furthest] = free;
	if (furthest === undefined) return marks;
	const run = runsOf(free).find((r) => r.includes(furthest)) ?? [furthest];
	return [...marks, ...unusualMark(run, data, props)];
}

type Unusual = ReturnType<typeof unusualPoints>[number];

/** Unusual points in runs of neighbouring buckets that stand out the same way, in time order. */
function runsOf(points: readonly Unusual[]): Unusual[][] {
	const runs: Unusual[][] = [];
	for (const point of points.toSorted((a, b) => a.index - b.index)) {
		const run = runs.at(-1);
		const last = run?.at(-1);
		if (run !== undefined && last?.index === point.index - 1 && last.direction === point.direction)
			run.push(point);
		else runs.push([point]);
	}
	return runs;
}

/**
 * One mark for a run: a lone point at its bucket's middle; neighbours that stand out the same
 * way as one span over their buckets, said once, so three days in a row are not three labels.
 */
function unusualMark(run: readonly Unusual[], data: TimeTable, props: TileRendererProps) {
	const [head] = run;
	const tail = run.at(-1);
	if (head === undefined || tail === undefined) return [];
	const label = props.messages.unusualPoint(head.direction);
	if (run.length === 1) {
		const middle = middleOf(data, head.index);
		return middle === undefined ? [] : [{ at: middle, label }];
	}
	const from = data.x.buckets[head.index]?.from;
	const to = data.x.buckets[tail.index]?.to;
	return from === undefined || to === undefined ? [] : [{ at: from, to, label }];
}
