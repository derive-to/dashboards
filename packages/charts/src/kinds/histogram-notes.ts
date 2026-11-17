import type { Measure, Reference } from "../data/types";
import type { Box, SceneNode } from "../scene/types";
import { fitText, type TextMeasurer } from "../text/measure";
import { MUTED, TYPE } from "../theme";

// What a histogram is read against: a median, a mean, a goal, each an upright dashed grey line
// named at its top. A name sits on the side of its line with more room, and a name that would
// meet one placed before it moves down a line, so no two names ever overlap.

/** The height of a line of names, and the room kept between two names on one line. */
export const NOTE_LINE = 14;
const APART = 6;
const OFF = 5;
const TICK = { size: TYPE.tick };

type Span = { left: number; right: number };
type Named = Span & { line: number };

export type NoteRoom = {
	plot: Box;
	x: (value: number) => number;
	measure: Measure;
	textWidth: TextMeasurer;
	/** The picture's width: a name may run past the plot, never past the picture. */
	width: number;
};

/** The first line on which a name meets none placed before it. */
function lineFor(span: Span, taken: readonly Named[]): number {
	const meets = (t: Named, line: number) =>
		t.line === line && t.left < span.right + APART && span.left < t.right + APART;
	let line = 0;
	while (taken.some((t) => meets(t, line))) line++;
	return line;
}

type Note = { x: number; text: string; end: boolean; fits: boolean; span: Span };

/** A reference's name, on the side of its line with more room, cut to that room. */
function noteOf(reference: Reference, room: NoteRoom): Note {
	const { plot } = room;
	const x = room.x(reference.value);
	const end = x > plot.x + plot.width / 2;
	const space = end ? x - OFF - plot.x : room.width - x - OFF;
	const words = `${reference.label} ${room.measure.text(reference.value)}`;
	const text = fitText(words, space, TICK, room.textWidth);
	const width = room.textWidth(text, TICK);
	const span = end
		? { left: x - OFF - width, right: x - OFF }
		: { left: x + OFF, right: x + OFF + width };
	return { x, text, end, fits: width <= space, span };
}

/** One reference's marks: its line from the top of its name down, and its name. */
function marks(note: Note, line: number, plot: Box): SceneNode[] {
	const top = plot.y - NOTE_LINE - 4 + line * NOTE_LINE;
	const bottom = plot.y + plot.height;
	const named = note.fits && top + TYPE.tick <= bottom;
	const rule: SceneNode = {
		kind: "line",
		part: "reference",
		x1: note.x,
		x2: note.x,
		y1: named ? top : plot.y,
		y2: bottom,
		stroke: MUTED,
		dash: "4 4",
	};
	if (!named) return [rule];
	return [
		rule,
		{
			kind: "text",
			part: "reference",
			x: note.end ? note.x - OFF : note.x + OFF,
			y: top,
			text: note.text,
			size: TYPE.tick,
			fill: MUTED,
			anchor: note.end ? "end" : "start",
			baseline: "hanging",
			halo: true,
		},
	];
}

/** The references inside the plot, each with its name on the first line free for it. */
export function referenceMarks(references: readonly Reference[], room: NoteRoom): SceneNode[] {
	const { plot } = room;
	const notes = references
		.map((r) => noteOf(r, room))
		.filter((n) => n.x >= plot.x && n.x <= plot.x + plot.width);
	const placed: Named[] = [];
	for (const note of notes) placed.push({ ...note.span, line: lineFor(note.span, placed) });
	return notes.flatMap((note, i) => marks(note, placed[i]?.line ?? 0, plot));
}
