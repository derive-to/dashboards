import { keyOf } from "../data/rows";
import type { Env } from "../data/types";
import type { Place } from "../scale/value";
import type { Paint, SceneNode, TextRun } from "../scene/types";
import { fitOrNone, wholeOf } from "../text/measure";
import { MARK, MUTED, OTHER, SPACE, SURFACE, signPaint, TEXT } from "../theme";
import { type BarRow, inFocus } from "./bars-data";
import { INSET, LEAST_NAME, type Write } from "./bars-layout";
import {
	type Against,
	differenceOf,
	type Gap,
	gapAfter,
	originOf,
	type Says,
	withGap,
} from "./bars-read";
import { barThick, ROW, type RowFrame, rowBar, rowName, rowValue } from "./row-chart";

// One ranked bar's marks: its name, its bar from zero, the tick at what it is read against,
// and its number past the bar's end. With a goal for each row, a pale band runs to the goal
// behind a thinner bar and the gap is written after the number. With the names inside, the bar
// is pale under its name, with a solid rule along its foot. Around a level the bar starts at the
// level and carries its signed difference.

export type BarAt = Says & {
	frame: RowFrame;
	x: Place;
	/** Where every bar starts: zero's place, or the level's. */
	base: number;
	/** What the bars are read against: zero alone, a goal each, or one level. */
	against: Against;
	/** The rows to keep in colour, by key; every row when left out. */
	focus: readonly string[] | undefined;
	/** The chart's own colour: a row's, when it asks for none. */
	own: Paint;
	/** Each row's colour before focus: its own, Other's grey, its slot's place in the palette, or the chart's. */
	paints: ReadonlyMap<BarRow, Paint>;
	/** How the bars' numbers are written: in full, or short where full ones have no room. */
	write: Write | undefined;
	valueColumn: boolean;
	/** Whether each row's gap from its goal follows its number. */
	gaps: boolean;
	/** Whether each row's name is written inside its bar. */
	inside: boolean;
	env: Env;
};

/**
 * A row's colour: the quiet grey for a row out of focus, whatever colour it brought (as a line
 * out of focus is grey); else the colour the shared palette rule gives it (`paintsOf`): its
 * own, Other's grey, its slot's place among the rows' slots, or the chart's colour. Around a
 * level, where the measure says which way is better, a row is good or bad by the side it is
 * written on; and a row that reads as on the level has no side, so it is grey whatever the
 * measure says.
 */
export function colorOf(
	row: BarRow,
	at: Pick<BarAt, "focus" | "own" | "paints" | "against" | keyof Says>,
): Paint {
	if (!inFocus(row, at.focus)) return OTHER;
	const own = at.paints.get(row) ?? at.own;
	if (at.against.kind !== "level" || row.value === null) return own;
	const { sign } = differenceOf({ value: row.value, level: at.against.level.value }, at);
	return sign === 0 ? MUTED : signPaint(sign, at.measure, own);
}

/** How far the tick reaches past its bar, above and below: a hair, so it reads as the bar's own. */
const OVER = 1;

/**
 * The tick on a bar at what it is read against, ringed so it reads on the bar and off it. It
 * is context for the bar, so it is drawn as context is: thin, in the quiet ink, about as tall
 * as the bar. In full ink, thicker and taller than the bars, a chart's ticks were the heaviest
 * marks on it.
 */
function tick(x: number, mid: number, thick: number): SceneNode[] {
	const line = {
		kind: "line" as const,
		part: "against" as const,
		x1: x,
		x2: x,
		y1: mid - thick / 2 - OVER,
		y2: mid + thick / 2 + OVER,
	};
	return [
		{ ...line, stroke: SURFACE, strokeWidth: MARK.context + 2 * MARK.hair },
		{ ...line, stroke: MUTED, strokeWidth: MARK.context },
	];
}

/**
 * Where a row's number is written from: past its bar's end, so it reads as the bar's. Only
 * when the tick stands where the number would be written does the number go past the tick.
 */
function numberFrom(text: string, ends: { end: number; mark: number; up: boolean }, at: BarAt) {
	const reach = at.env.measure(text, TEXT.value) + 2 * SPACE.value;
	const past = ends.up ? ends.mark - ends.end : ends.end - ends.mark;
	return past > 0 && past < reach ? ends.mark : ends.end;
}

/**
 * How a gap after a number is set: good or bad by the measure, in the weight of the number it
 * follows; grey and lighter where it is not judged (the measure says neither way is better, the
 * gap reads as none, or its row is context, out of focus), since then it is an aside to the
 * number.
 */
function gapRun(gap: Gap, judged: boolean, at: BarAt): TextRun {
	const fill = judged ? signPaint(gap.sign, at.measure, MUTED) : MUTED;
	// The space that parts it from the number leads the run, as a line's end label sets its value.
	return { text: ` ${gap.text}`, fill, ...(fill === MUTED ? { weight: TEXT.tick.weight } : {}) };
}

/** How thick a bar over a band is, of the band's thickness: three fifths, to the pixel. */
const overBand = (thick: number) => Math.max(1, Math.round((thick * 3) / 5));

/** A bar's place along and down its row, and whether a band lies behind it. */
type Placed = { end: number; mark: number; mid: number; banded: boolean };

/**
 * A row's number past its bar's end, and after it the gap from its goal where gaps are written.
 * Over a band the two go past the band's end too: on the empty band they would read as part of it.
 */
function numberNodes(row: BarRow, value: number, placed: Placed, at: BarAt): SceneNode[] {
	if (at.write === undefined) return [];
	const { end, mark, mid } = placed;
	const up = value >= originOf(at.against);
	const number = at.write(row, value);
	if (at.valueColumn)
		return [
			{
				kind: "text",
				part: "value",
				text: number,
				x: at.env.width - 1,
				y: mid,
				anchor: "end",
				baseline: "middle",
				...TEXT.value,
			},
		];
	const gap = at.gaps ? gapAfter(row, value, at) : undefined;
	const text = withGap(number, gap);
	const outer = up ? Math.max(end, mark) : Math.min(end, mark);
	const from = placed.banded ? outer : numberFrom(text, { end, mark, up }, at);
	const nodes = rowValue(text, {
		left: Math.min(at.base, from),
		right: Math.max(at.base, from),
		toRight: up,
		y: mid,
		frame: at.frame,
		env: at.env,
	});
	if (gap === undefined) return nodes;
	// A row out of focus is context: its gap is said, in grey, and not judged.
	const runs = [{ text: number }, gapRun(gap, inFocus(row, at.focus), at)];
	return nodes.map((node) => (node.kind === "text" ? { ...node, runs } : node));
}

/** A row's bar from where the bars start, the band to its goal behind it, its tick, and its number. */
function barNodes(row: BarRow, value: number, slot: number, at: BarAt): SceneNode[] {
	const mid = at.frame.middle(slot);
	const thick = barThick(at.frame.rowHeight);
	const end = at.x(value);
	const key = keyOf(row);
	const fill = colorOf(row, at);
	const goal = row.against;
	const mark = goal === undefined ? end : at.x(goal);
	const banded = at.against.kind === "goal" && at.against.band;
	// The band is a tint of the bar's own colour, as wide as a bar with no goal: a track to the goal.
	const band =
		banded && goal !== undefined
			? [
					{
						...rowBar({ from: at.base, to: mark, mid, thick, fill, key, opacity: MARK.wash }),
						part: "band" as const,
					},
				]
			: [];
	return [
		...band,
		rowBar({ from: at.base, to: end, mid, thick: banded ? overBand(thick) : thick, fill, key }),
		...(goal === undefined ? [] : tick(mark, mid, thick)),
		...numberNodes(row, value, { end, mark, mid, banded }, at),
	];
}

/**
 * The room between two bars with their names inside: half what ranked bars keep, so a bar in a
 * row of the least height is tall enough to hold a name with air above and below it.
 */
const INSIDE_BETWEEN = ROW.between / 2;

/**
 * A row's name inside its bar: in ink, a little in from the bar's start. It runs on past a
 * short bar's end, and is cut only where it would reach the numbers; one with no room even cut
 * is left to the tooltip and the table.
 */
function nameInside(row: BarRow, mid: number, at: BarAt): SceneNode[] {
	const font = TEXT.name;
	const room = { width: at.frame.names, least: LEAST_NAME, font, measure: at.env.measure };
	const text = fitOrNone(row.label, room);
	if (text === undefined) return [];
	return [
		{
			kind: "text",
			part: "name",
			key: keyOf(row),
			x: at.base + INSET,
			y: mid,
			text,
			...wholeOf(text, row.label),
			...font,
			baseline: "middle",
		},
	];
}

/**
 * A row with its name inside: the bar pale, at the strength of a line's wash, so the name reads
 * on it; a solid rule along its foot in the bar's own colour, as long as the bar, so a short
 * bar's end is not taken for the end of its name (a pale bar alone is too faint to say where it
 * stops); the tick it is read against, over the bar; the name; and its number in a column at the
 * right edge. The rule lies along the foot and not across the end, where it would strike through
 * the letters of every name longer than its bar.
 */
function insideNodes(row: BarRow, slot: number, at: BarAt): SceneNode[] {
	const mid = at.frame.middle(slot);
	const name = nameInside(row, mid, at);
	if (row.value === null) return name;
	const thick = barThick(at.frame.rowHeight, INSIDE_BETWEEN);
	const box = { y: mid - thick / 2, height: thick };
	// A whole pixel at least, as every bar lying down.
	const width = Math.max(1, at.x(row.value) - at.base);
	const foot = { y: mid + thick / 2 - MARK.line, height: MARK.line };
	const shared = { kind: "rect" as const, key: keyOf(row), fill: colorOf(row, at), ...box };
	const number: SceneNode[] =
		at.write === undefined
			? []
			: [
					{
						kind: "text",
						part: "value",
						x: at.env.width,
						y: mid,
						text: at.write(row, row.value),
						anchor: "end",
						...TEXT.value,
						baseline: "middle",
					},
				];
	return [
		{ ...shared, part: "bar", x: at.base, width, opacity: MARK.wash },
		{ ...shared, ...foot, part: "edge", x: at.base, width },
		...(row.against === undefined ? [] : tick(at.x(row.against), mid, thick)),
		...name,
		...number,
	];
}

/** One row: its name, and its bar when it has a value. */
export function rowNodes(row: BarRow, slot: number, at: BarAt): SceneNode[] {
	if (at.inside) return insideNodes(row, slot, at);
	// With no room for names, a row is named by its tooltip and the table, not beside its bar.
	const name =
		at.frame.names > 0
			? [rowName(row.label, { frame: at.frame, slot, env: at.env, key: keyOf(row) })]
			: [];
	return row.value === null ? name : [...name, ...barNodes(row, row.value, slot, at)];
}
