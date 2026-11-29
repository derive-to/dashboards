import type { Env, Measure } from "../data/types";
import { strengthOf } from "../marks/shade";
import { pathRound } from "../scene/markup";
import type { Box, Paint, SceneNode } from "../scene/types";
import { INK, LINE, MARK, MUTED, RULE, SPACE, TEXT } from "../theme";
import type { Day } from "./calendar-data";
import type { CalendarLayout, KeyFit, Square, Word } from "./calendar-layout";
import { BEST_KEY, RAMP } from "./grid-layout";
import { OUTLINE, roundedPath } from "./grid-marks";

// A calendar's marks. Every day has an edge, so three days that could be mistaken are told
// apart by more than a shade: a day of zero is the palest fill inside a whole hairline; a day
// with no value is a dashed edge and no fill; a day still running is its true shade under a
// dashed edge in ink. The key under the header is the heatmap's own (its numbers, its ramp,
// its outlined square), with one more swatch for the dashed edge.

/** What a calendar's marks are drawn with: where things go, how a value reads, its shade and its colour. */
export type CalendarAt = {
	layout: CalendarLayout;
	measure: Measure;
	/** How deep a value's square is, from 0 to 1. */
	shade: (value: number) => number;
	/** The chart's own colour: the one hue every square is a shade of. */
	own: Paint;
	/** How strong the hue is in the deepest square: as deep as a day's number still reads on it, where numbers are written. */
	deepest: number;
	env: Env;
};

/** A day's colour: the calendar's one hue, whatever its value. What its stop's swatch wears too. */
export const colorOf = (_day: Day, at: Pick<CalendarAt, "own">): Paint => at.own;

/** How a value's square is filled: the chart's colour, as strong as the value is high. The key's steps are filled by this too. */
const fillOf = (value: number, at: CalendarAt) => ({
	fill: at.own,
	opacity: strengthOf(at.shade(value), at.deepest),
});

/** A box drawn in by half a line's width, so a line along its edge lies inside it. */
const within = (box: Box, line: number): Box => ({
	x: box.x + line / 2,
	y: box.y + line / 2,
	width: Math.max(0, box.width - line),
	height: Math.max(0, box.height - line),
});

/** How an edge is drawn: whole in the hairline's colour, or dashed. */
type Edge = { stroke: Paint; dash?: string };
const WHOLE: Edge = { stroke: RULE };
/** A day with no value: dashed in the small words' grey, so it is seen on any surface and never taken for a pale day. */
const NONE: Edge = { stroke: MUTED, dash: MARK.moment };
/** A day still running: dashed in ink, which reads over the palest fill and the deepest. */
const RUNNING: Edge = { stroke: INK, dash: MARK.moment };

/** A day's edge: a hairline just inside its square, keyed as the day. It is the plot's own line, not the day's colour. */
const edgeNode = (square: Square, at: CalendarAt, edge: Edge): SceneNode => ({
	kind: "path",
	part: "grid",
	key: square.day.key,
	d: roundedPath(within(square.box, MARK.hair), at.layout.radius - MARK.hair / 2),
	strokeWidth: MARK.hair,
	...edge,
});

/** A day's fill, as deep as its value. */
const cellNode = (square: Square, value: number, at: CalendarAt): SceneNode => ({
	kind: "rect",
	part: "cell",
	key: square.day.key,
	...square.box,
	radius: at.layout.radius,
	...fillOf(value, at),
});

/**
 * A day's square. With a value: its edge, and its fill over it, so the edge shows round a pale
 * day and is covered by a deep one. Still running: its fill, and a dashed edge over it. With no
 * value: a dashed edge alone.
 */
function squareNodes(square: Square, at: CalendarAt): SceneNode[] {
	const { value, part } = square.day;
	if (value === null) return [edgeNode(square, at, NONE)];
	const fill = cellNode(square, value, at);
	return part ? [fill, edgeNode(square, at, RUNNING)] : [edgeNode(square, at, WHOLE), fill];
}

/** Every day's square, in date order. */
export const dayNodes = (at: CalendarAt): SceneNode[] =>
	at.layout.squares.flatMap((square) => squareNodes(square, at));

/** Each day's number in the middle of its square, where the squares have room: in every square or in none. */
export function numberNodes(at: CalendarAt): SceneNode[] {
	const { number, squares } = at.layout;
	if (number === undefined) return [];
	return squares.map(({ day, box }) => ({
		kind: "text",
		part: "name",
		key: day.key,
		x: box.x + box.width / 2,
		y: box.y + box.height / 2,
		text: number(day),
		...TEXT.name,
		anchor: "middle",
		baseline: "middle",
	}));
}

/** The months' names and the weekdays' initials, in the small grey words. */
export const wordNodes = (words: readonly Word[]): SceneNode[] =>
	words.map((word) => ({
		kind: "text",
		part: "column",
		...word,
		...TEXT.tick,
		baseline: "middle",
	}));

/**
 * The outline of the busiest day, in ink, just inside its square. It has no key: a pointer
 * finds the day, not its outline. Nothing where the key has no room to say what it means.
 */
export function bestNodes(at: CalendarAt): SceneNode[] {
	const { best, radius } = at.layout;
	if (best === undefined) return [];
	return [
		{
			kind: "path",
			part: "best",
			d: roundedPath(within(best.box, OUTLINE), radius - OUTLINE / 2),
			stroke: INK,
			strokeWidth: OUTLINE,
		},
	];
}

/** A key's line as it is written, left to right: the nodes so far, and where the next starts. */
type Line = { nodes: SceneNode[]; x: number };

/** What a key's line is written with: its middle, and how wide a word is. */
type Pen = { middle: number; wide: (text: string) => number };

const keyText = (text: string, x: number, pen: Pen): SceneNode => ({
	kind: "text",
	part: "legend",
	x,
	y: pen.middle,
	text,
	...TEXT.tick,
	baseline: "middle",
});

/** The ramp between its two numbers: steps of even value, each filled as a day of that value is, in a hairline frame. */
function rampOn(
	line: Line,
	ramp: NonNullable<KeyFit["ramp"]>,
	at: CalendarAt & { pen: Pen },
): Line {
	const { pen } = at;
	const [low, high] = ramp.ends;
	const from = line.x + pen.wide(ramp.words[0]) + SPACE.value;
	const top = pen.middle - RAMP.height / 2;
	const width = RAMP.width / RAMP.steps;
	const steps = Array.from({ length: RAMP.steps }, (_v, i): SceneNode => {
		const along = i / (RAMP.steps - 1);
		return {
			kind: "rect",
			part: "legend",
			x: from + i * width,
			y: top,
			width,
			height: RAMP.height,
			...fillOf(low * (1 - along) + high * along, at),
		};
	});
	const frame: SceneNode = {
		kind: "path",
		part: "legend",
		d: `M${pathRound(from)},${pathRound(top)}H${pathRound(from + RAMP.width)}V${pathRound(top + RAMP.height)}H${pathRound(from)}Z`,
		stroke: RULE,
		strokeWidth: MARK.hair,
	};
	const end = from + RAMP.width + SPACE.value;
	return {
		nodes: [
			...line.nodes,
			keyText(ramp.words[0], line.x, pen),
			...steps,
			frame,
			keyText(ramp.words[1], end, pen),
		],
		x: end + pen.wide(ramp.words[1]),
	};
}

/** A word after what is written, a small gap on. */
const wordOn = (line: Line, word: string, pen: Pen): Line => ({
	nodes: [...line.nodes, keyText(word, line.x + SPACE.value, pen)],
	x: line.x + SPACE.value + pen.wide(word),
});

/** What a key's small square is drawn with: its word, its edge, and a fill under the edge where a day has one. */
type Swatch = {
	word: string;
	edge: Edge & { strokeWidth: number };
	fill?: { fill: Paint; opacity: number };
};

/** A small square drawn as a day is, and the word for it, after what is written. */
function swatchOn(line: Line, swatch: Swatch, pen: Pen): Line {
	const x = line.x + (line.nodes.length === 0 ? 0 : BEST_KEY.lead);
	const box = { x, y: pen.middle - BEST_KEY.size / 2, width: BEST_KEY.size, height: BEST_KEY.size };
	const { edge, fill } = swatch;
	const after = x + BEST_KEY.size + SPACE.value;
	const under: SceneNode[] =
		fill === undefined
			? []
			: [{ kind: "rect", part: "legend", ...box, radius: MARK.round, ...fill }];
	return {
		nodes: [
			...line.nodes,
			...under,
			{
				kind: "path",
				part: "legend",
				d: roundedPath(within(box, edge.strokeWidth), MARK.round - edge.strokeWidth / 2),
				...edge,
			},
			keyText(swatch.word, after, pen),
		],
		x: after + pen.wide(swatch.word),
	};
}

/** How strong a partial day's key square is: halfway along the shade, so its fill shows under the dashes. */
const PART_SHADE = 0.5;

/**
 * The key under the header: the least value of the range the shade runs between, a ramp to the
 * most, the measure's name; then the outlined square that keys the busiest day, the dashed one
 * that keys a day with no value, and the shaded one under dashes in ink that keys a day the data
 * covers only part of. Each part is there when the layout found it room.
 */
export function keyNodes(at: CalendarAt): SceneNode[] {
	const { key } = at.layout;
	if (key === undefined) return [];
	const pen: Pen = {
		middle: key.y + LINE.tick / 2,
		wide: (text) => at.env.measure(text, TEXT.tick),
	};
	const start: Line = { nodes: [], x: 0 };
	const ramped = key.ramp === undefined ? start : rampOn(start, key.ramp, { ...at, pen });
	const named = key.named ? wordOn(ramped, at.measure.label, pen) : ramped;
	const best =
		key.best === undefined || at.layout.best === undefined
			? named
			: swatchOn(named, { word: key.best, edge: { stroke: INK, strokeWidth: OUTLINE } }, pen);
	const none =
		key.none === undefined
			? best
			: swatchOn(best, { word: key.none, edge: { ...NONE, strokeWidth: MARK.hair } }, pen);
	const fill = { fill: at.own, opacity: strengthOf(PART_SHADE, at.deepest) };
	const part =
		key.part === undefined
			? none
			: swatchOn(none, { word: key.part, edge: { ...RUNNING, strokeWidth: MARK.hair }, fill }, pen);
	return part.nodes;
}
