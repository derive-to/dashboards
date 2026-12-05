import type { EventMark, Reference } from "../data/types";
import { type Circle, firstFree } from "../layout/boxes";
import type { Place } from "../scale/value";
import type { Box, SceneNode } from "../scene/types";
import { fitOrNone, fitText, type TextMeasurer, wholeOf } from "../text/measure";
import { LINE, MARK, MUTED, TEXT } from "../theme";

// What a chart is read against: a goal, an average or a median as a dashed grey line across the
// plot, and a moment (a launch, a price change) as an upright dotted hairline. Both are grey, so
// the data stays the only colour, and each is named in small grey words at one end. A name is
// cut to the room there is (a level's value, written after its name, never is), tries a few
// places along its line, and takes the first that is
// inside its bounds and clear of the names placed before it and of whatever the kind says it
// must not cover. A name with no such place is left out, and its line stays.

/**
 * Room between a line and its name, and between a name and the plot's edge: four pixels, so the
 * words sit by their line without touching its dashes.
 */
const OFF = 4;
/** The height of a line of names, and how many lines down a name may move to clear another. */
export const NOTE_LINE = LINE.tick;
const LINES = 4;

export type NoteRoom = {
	plot: Box;
	measure: TextMeasurer;
	/** Room kept above the plot for upright lines' names; none when left out, and they sit inside. */
	lane?: number;
	/** How far left and right a name may run; the plot's own sides when left out. */
	sides?: { min: number; max: number };
	/** What no name may cover: marks that stand alone (dots), and boxes already taken. */
	dots?: readonly Circle[];
	taken?: readonly Box[];
	/**
	 * What a name keeps clear of where it can: places along a line. A level crosses the lines
	 * it is read against, so its name may have no place clear of them; it is still written.
	 */
	lines?: readonly Circle[];
};

/**
 * How far apart a line is traced, along its own length (a steep stretch as closely as a level
 * one), so no name fits between two places on it.
 */
const TRACE = 6;

/**
 * The places along a line through some points, in order, broken where a point is missing:
 * each point, and the stretch from it to the next. What a level's name keeps clear of where
 * it can (`NoteRoom.lines`), so it does not sit on the data.
 */
export function alongLine(points: readonly ({ x: number; y: number } | undefined)[]): Circle[] {
	return points.flatMap((here, i) => {
		const next = points[i + 1];
		if (here === undefined) return [];
		if (next === undefined) return [{ x: here.x, y: here.y, r: MARK.line }];
		const steps = Math.max(1, Math.ceil(Math.hypot(next.x - here.x, next.y - here.y) / TRACE));
		return Array.from({ length: steps }, (_step, k) => ({
			x: here.x + ((next.x - here.x) * k) / steps,
			y: here.y + ((next.y - here.y) * k) / steps,
			r: MARK.line,
		}));
	});
}

/** A place a name may take: its box, and where its text is set. */
type NameSpot = { box: Box; x: number; anchor: "start" | "end" };

/** A line wanted across the plot, and the places its name may take, best first. */
export type Note = {
	part: "reference" | "event";
	dash: string;
	upright: boolean;
	/** Where the line sits: its height when it is level, how far across when it stands upright. */
	at: number;
	text: string;
	/** The whole of the line's words, when `text` is cut from them. */
	full?: string;
	spots: readonly NameSpot[];
	/** Where a marked span ends across the plot, when the note is of a span and not a moment. */
	span?: number;
};

/** What was drawn: the lines, the names that found a place, and every box now taken. */
export type Marked = { lines: SceneNode[]; names: SceneNode[]; taken: Box[] };

/** Where names may go: the plot, grown up by its lane and out to its sides. */
function boundsOf(room: NoteRoom): Box {
	const { plot } = room;
	const lane = room.lane ?? 0;
	const min = room.sides?.min ?? plot.x;
	const max = room.sides?.max ?? plot.x + plot.width;
	return { x: min, y: plot.y - lane, width: max - min, height: plot.height + lane };
}

/** The least room a name is worth cutting to: two letters and an ellipsis. */
const LEAST_NAME = 20;

/** What a line is named by: its name, and for a level its value, written after it. */
type Words = { name: string; value?: string };

/**
 * A line's words for a width. A level's value is never cut (a number cut short reads as another
 * number): its name is cut to the room the value leaves, and left out when that is too little to
 * say anything, so the value stands alone; a value with no room is not written. A moment has
 * a name alone, cut to the width.
 */
function wordsFor({ name, value }: Words, width: number, { measure }: NoteRoom): string {
	if (value === undefined) return fitText(name, width, TEXT.tick, measure);
	const whole = `${name} ${value}`;
	if (measure(whole, TEXT.tick) <= width) return whole;
	if (measure(value, TEXT.tick) > width) return "";
	const after = ` ${value}`;
	const left = width - measure(after, TEXT.tick);
	const kept = fitOrNone(name, { width: left, least: LEAST_NAME, font: TEXT.tick, measure });
	return kept === undefined ? value : `${kept}${after}`;
}

/** A line's words cut to a width, how wide they then are, and their whole when they were cut. */
function cut(words: Words, width: number, room: NoteRoom) {
	const text = wordsFor(words, width, room);
	const whole = words.value === undefined ? words.name : `${words.name} ${words.value}`;
	return {
		text,
		width: room.measure(text, TEXT.tick),
		whole: text === "" ? {} : wholeOf(text, whole),
	};
}

/** The places a name may take: none when there is nothing to write, so its line stands unnamed. */
const spotsFor = (text: string, spots: NameSpot[]) => (text === "" ? [] : spots);

/** A spot for a name of a width, its left edge at `left`, set from its left or its right end. */
const spot = (left: number, top: number, at: { width: number; end: boolean }): NameSpot => ({
	box: { x: left, y: top, width: at.width, height: TEXT.tick.size },
	x: at.end ? left + at.width : left,
	anchor: at.end ? "end" : "start",
});

/** Whether a place is on the plot's stretch; a place that is not a number is nowhere. */
const within = (place: number, from: number, length: number) =>
	place >= from && place <= from + length;

/** A dashed level line for each reference value on the axis, named above or below either end. */
export function levelNotes(
	references: readonly Reference[],
	at: { place: Place; text: (value: number) => string },
	room: NoteRoom,
): Note[] {
	const { plot } = room;
	return references.flatMap((reference): Note[] => {
		const y = at.place(reference.value);
		if (!within(y, plot.y, plot.height)) return [];
		const words = { name: reference.label, value: at.text(reference.value) };
		const { text, width, whole } = cut(words, plot.width - 2 * OFF, room);
		const above = y - OFF - TEXT.tick.size;
		const below = y + OFF;
		const left = plot.x + OFF;
		const right = plot.x + plot.width - OFF - width;
		const spots = spotsFor(text, [
			spot(left, above, { width, end: false }),
			spot(left, below, { width, end: false }),
			spot(right, above, { width, end: true }),
			spot(right, below, { width, end: true }),
		]);
		return [{ part: "reference", dash: MARK.dash, upright: false, at: y, text, ...whole, spots }];
	});
}

/** An upright line at `x`: named at its top, on the side with more room, moving down to clear. */
function upright(mark: { x: number; words: Words; part: Note["part"] }, room: NoteRoom): Note[] {
	const { plot } = room;
	if (!within(mark.x, plot.x, plot.width)) return [];
	const bounds = boundsOf(room);
	const rightward = mark.x <= bounds.x + bounds.width / 2;
	const space = rightward ? bounds.x + bounds.width - mark.x - OFF : mark.x - OFF - bounds.x;
	const { text, width, whole } = cut(mark.words, space, room);
	const top = room.lane === undefined ? plot.y + OFF / 2 : plot.y - room.lane;
	const after = (line: number) => spot(mark.x + OFF, top + line * NOTE_LINE, { width, end: false });
	const before = (line: number) =>
		spot(mark.x - OFF - width, top + line * NOTE_LINE, { width, end: true });
	const spots = Array.from({ length: LINES }, (_v, line) =>
		rightward ? [after(line), before(line)] : [before(line), after(line)],
	).flat();
	const dash = mark.part === "event" ? MARK.moment : MARK.dash;
	const named = spotsFor(text, spots);
	return [{ part: mark.part, dash, upright: true, at: mark.x, text, ...whole, spots: named }];
}

/** A dashed upright line for each reference value on an axis along the bottom. */
export function uprightNotes(
	references: readonly Reference[],
	at: { place: Place; text: (value: number) => string },
	room: NoteRoom,
): Note[] {
	return references.flatMap((reference) => {
		const words = { name: reference.label, value: at.text(reference.value) };
		return upright({ x: at.place(reference.value), words, part: "reference" }, room);
	});
}

/** A dotted upright hairline at each moment inside the plot. */
export function eventNotes(
	events: readonly EventMark[],
	at: { x: (ms: number) => number },
	room: NoteRoom,
): Note[] {
	const { plot } = room;
	// A span is kept to the plot: on a chart whose first bucket is drawn at its middle, a span
	// from that bucket's start would begin left of the plot and draw nothing.
	const kept = (x: number) => Math.min(Math.max(x, plot.x), plot.x + plot.width);
	return events.flatMap((event) => {
		const x = event.to === undefined ? at.x(event.at) : kept(at.x(event.at));
		return upright({ x, words: { name: event.label }, part: "event" }, room).map((note) =>
			event.to === undefined ? note : { ...note, span: kept(at.x(event.to)) },
		);
	});
}

/** The shade of a marked span, under the series, across the plot's height. */
function spanOf(note: Note, plot: Box): SceneNode | undefined {
	if (note.span === undefined) return undefined;
	const x = Math.min(note.at, note.span);
	const width = Math.abs(note.span - note.at);
	return {
		kind: "rect",
		part: "event",
		x,
		y: plot.y,
		width,
		height: plot.height,
		fill: { tint: MUTED, strength: 0.12 },
	};
}

/** A note's line: across the plot, an upright one reaching up to its name when that sits above. */
function lineOf(note: Note, plot: Box, name: NameSpot | undefined): SceneNode {
	const top = name === undefined ? plot.y : Math.min(plot.y, name.box.y);
	const ends = note.upright
		? { x1: note.at, x2: note.at, y1: top, y2: plot.y + plot.height }
		: { x1: plot.x, x2: plot.x + plot.width, y1: note.at, y2: note.at };
	return { kind: "line", part: note.part, ...ends, stroke: MUTED, dash: note.dash };
}

/** The notes drawn: every line, and each name in the first of its places that touches nothing. */
export function marked(notes: readonly Note[], room: NoteRoom): Marked {
	const bounds = boundsOf(room);
	const taken = [...(room.taken ?? [])];
	const dots = room.dots ?? [];
	const along = room.lines ?? [];
	const lines: SceneNode[] = [];
	const names: SceneNode[] = [];
	for (const note of notes) {
		const found =
			firstFree(note.spots, (s) => s.box, { bounds, taken, dots: [...dots, ...along] }) ??
			firstFree(note.spots, (s) => s.box, { bounds, taken, dots });
		const span = spanOf(note, room.plot);
		if (span !== undefined) lines.push(span);
		lines.push(lineOf(note, room.plot, found));
		if (found === undefined) continue;
		taken.push(found.box);
		names.push({
			kind: "text",
			part: note.part,
			x: found.x,
			y: found.box.y + TEXT.tick.size / 2,
			text: note.text,
			...(note.full === undefined ? {} : { full: note.full }),
			...TEXT.tick,
			anchor: found.anchor,
			baseline: "middle",
			halo: true,
		});
	}
	return { lines, names, taken };
}
