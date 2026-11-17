import { ENGLISH, type Env, type Header, type Measure } from "../data/types";
import { headerHeight, headerNodes } from "../layout/frame";
import { X_ROOM } from "../marks/axes";
import { xGrid } from "../marks/x-axis";
import type { Box, HoverStop, Scene, SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { INK, MUTED, SURFACE, seriesPaint, TYPE } from "../theme";
import { cleanRow, type DumbbellLayout, layoutOf } from "./dumbbell-layout";
import { type DumbbellRow, type RowAt, rowNodes } from "./dumbbell-row";
import { ordered, stopOf, summaryOf } from "./dumbbell-words";

// A dumbbell: each thing's value then and now, one row per thing, lying down like ranked bars
// so every name has room. The hollow dot is where it was, the filled dot where it is, and the
// bar between them is the change, coloured by whether it went the way the measure wants. A key
// under the header names the two dots; a light axis under the rows gives the scale.

export type { DumbbellRow } from "./dumbbell-row";

export type DumbbellOptions = Header & {
	measure: Measure;
	/** What the hollow dot is ("Last year") and what the filled dot is ("This year"). */
	fromLabel: string;
	toLabel: string;
	/** By the value now, largest first (the default), by the change, or in the order given. */
	sort?: "to" | "change" | "given";
	/** The palette place of the colour used when the measure has no better way. */
	slot?: number;
	/**
	 * How a change is written when the values are shares: "+4 pts". Without it a change is
	 * written as its two values ("78% → 88%"), never as a difference that reads as a share.
	 */
	points?: (change: number) => string;
};

const NAME = { size: TYPE.label };
const MORE = { size: TYPE.tick };

/** The two dots named under the header: hollow for then, filled for now. */
function keyNodes(options: DumbbellOptions, at: { y: number; env: Env }): SceneNode[] {
	const half = at.env.width / 2 - 20;
	const from = fitText(options.fromLabel, half, NAME, at.env.measure);
	const mid = at.y + 9;
	const second = 14 + at.env.measure(from, NAME) + 16;
	// The second name takes the room the first leaves, so it never runs off the picture.
	const to = fitText(options.toLabel, at.env.width - second - 14, NAME, at.env.measure);
	const word = (text: string, x: number): SceneNode => ({
		kind: "text",
		part: "key",
		x,
		y: mid,
		text,
		size: TYPE.label,
		fill: INK,
		baseline: "middle",
	});
	return [
		{
			kind: "circle",
			part: "key",
			cx: 5,
			cy: mid,
			r: 4,
			fill: SURFACE,
			stroke: MUTED,
			strokeWidth: 2,
		},
		word(from, 14),
		{
			kind: "circle",
			part: "key",
			cx: second + 5,
			cy: mid,
			r: 5,
			fill: INK,
			stroke: SURFACE,
			strokeWidth: 1.5,
		},
		word(to, second + 14),
	];
}

/** Where the row at a place is drawn, and what it is drawn with. */
function rowAt(
	i: number,
	how: { layout: DumbbellLayout; options: DumbbellOptions; env: Env },
): RowAt {
	const { layout, env } = how;
	return {
		x: layout.x,
		box: { x: 0, y: layout.top + i * layout.rowHeight, width: env.width, height: layout.rowHeight },
		names: layout.names,
		min: layout.names + 12,
		max: env.width,
		measure: how.options.measure,
		neutral: seriesPaint(how.options.slot ?? 0),
		numbers: layout.numbers,
		env,
	};
}

/** The line under the axis that says how many rows there was no room for. */
function moreLine(left: number, at: { plot: Box; layout: DumbbellLayout; env: Env }): SceneNode[] {
	// With no room for a single row there is no room for the line either.
	if (left <= 0 || at.layout.fit < 1) return [];
	const words = at.env.words ?? ENGLISH;
	return [
		{
			kind: "text",
			part: "more",
			x: 0,
			y: at.plot.y + at.plot.height + X_ROOM + at.layout.rowHeight / 2,
			text: fitText(words.more(left), at.env.width, MORE, at.env.measure),
			size: TYPE.tick,
			fill: MUTED,
			baseline: "middle",
		},
	];
}

/** Each thing's value then and now, as a dot and a dot joined by the change. */
export function dumbbellChart(
	rows: readonly DumbbellRow[],
	options: DumbbellOptions,
	env: Env,
): Scene {
	const all = ordered(
		rows.map((row) => cleanRow(row)),
		options.sort ?? "to",
	);
	const layout = layoutOf(all, options, env);
	// When the rows do not all fit, a line under the axis says how many are left out.
	const shown = all.slice(0, all.length <= layout.fit ? all.length : Math.max(0, layout.fit - 1));
	const plot = {
		x: layout.from,
		y: layout.top,
		width: layout.to - layout.from,
		height: shown.length * layout.rowHeight,
	};
	const at = (i: number) => rowAt(i, { layout, options, env });
	const tick = options.measure.tick;
	return {
		width: env.width,
		height: env.height,
		plot,
		summary: summaryOf(all, options, shown.length),
		nodes: [
			...headerNodes(env, options),
			...keyNodes(options, { y: headerHeight(options), env }),
			...(shown.length === 0
				? []
				: xGrid(layout.axis, {
						plot,
						place: layout.x,
						tick,
						measure: env.measure,
						min: layout.names + 12,
						max: env.width,
					})),
			...shown.flatMap((row, i) => rowNodes(row, at(i))),
			...moreLine(all.length - shown.length, { plot, layout, env }),
		],
		hover: {
			snap: "y",
			stops: shown.map((row, i): HoverStop => stopOf(row, { at: at(i), options })),
		},
	};
}
