import { keyOf } from "../data/rows";
import type { Env, Measure } from "../data/types";
import type { Place } from "../scale/value";
import type { Paint, SceneNode } from "../scene/types";
import { MARK, MUTED, OTHER, SPACE, SURFACE, TEXT } from "../theme";
import { type BarRow, inFocus, textOf } from "./bars-data";
import type { Write } from "./bars-layout";
import { barThick, type RowFrame, rowBar, rowName, rowValue } from "./row-chart";

// One ranked bar's marks: its name, its bar from zero, the tick at what it is read against,
// and its number past the bar's end.

export type BarAt = {
	frame: RowFrame;
	x: Place;
	measure: Measure;
	/** The rows to keep in colour, by key; every row when left out. */
	focus: readonly string[] | undefined;
	/** The chart's own colour: a row's, when it asks for none. */
	own: Paint;
	/** Each row's colour before focus: its own, Other's grey, its slot's place in the palette, or the chart's. */
	paints: ReadonlyMap<BarRow, Paint>;
	/** How the bars' numbers are written: in full, or short where full ones have no room. */
	write: Write | undefined;
	env: Env;
};

/**
 * A row's colour: the quiet grey for a row out of focus, whatever colour it brought (as a line
 * out of focus is grey); else the colour the shared palette rule gives it (`paintsOf`): its
 * own, Other's grey, its slot's place among the rows' slots, or the chart's colour.
 */
export function colorOf(row: BarRow, at: Pick<BarAt, "focus" | "own" | "paints">): Paint {
	return inFocus(row, at.focus) ? (at.paints.get(row) ?? at.own) : OTHER;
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

/** A row's bar, its tick, and its number past the bar's end. */
function barNodes(row: BarRow, value: number, slot: number, at: BarAt): SceneNode[] {
	const { frame } = at;
	const mid = frame.middle(slot);
	const thick = barThick(frame.rowHeight);
	const zero = at.x(0);
	const end = at.x(value);
	const up = value >= 0;
	const mark = row.against === undefined ? end : at.x(row.against);
	const text = at.write?.(row, value) ?? textOf(row, value, at.measure);
	const from = numberFrom(text, { end, mark, up }, at);
	const number =
		at.write === undefined
			? []
			: rowValue(text, {
					left: Math.min(zero, from),
					right: Math.max(zero, from),
					toRight: up,
					y: mid,
					frame,
					env: at.env,
				});
	return [
		rowBar({ from: zero, to: end, mid, thick, fill: colorOf(row, at), key: keyOf(row) }),
		...(row.against === undefined ? [] : tick(mark, mid, thick)),
		...number,
	];
}

/** One row: its name, and its bar when it has a value. */
export function rowNodes(row: BarRow, slot: number, at: BarAt): SceneNode[] {
	// With no room for names, a row is named by its tooltip and the table, not beside its bar.
	const name =
		at.frame.names > 0
			? [rowName(row.label, { frame: at.frame, slot, env: at.env, key: keyOf(row) })]
			: [];
	return row.value === null ? name : [...name, ...barNodes(row, row.value, slot, at)];
}
