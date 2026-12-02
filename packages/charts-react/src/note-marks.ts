import type { EventMark, TimeTable } from "@derive-to/dashboards-charts";
import { type Note, unusualPoints } from "@derive-to/dashboards-core";
import type { TileRendererProps } from "@derive-to/dashboards-react";

// What a chart over time marks of its tile's notes (the notes plugin): a point note at its
// bucket, a range note where it starts, and up to three points of the first series that stand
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
		const from = Date.parse(note.at.range.from);
		const [first] = data.x.buckets;
		const last = data.x.buckets.at(-1);
		if (first === undefined || last === undefined || from < first.from || from >= last.to)
			return undefined;
		return { at: from, label: labelOf(note, props) };
	}
	return undefined;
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
