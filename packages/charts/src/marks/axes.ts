import type { TimeTick } from "../scale/time-ticks";
import type { Place, ValueAxis } from "../scale/value";
import type { Box, SceneNode } from "../scene/types";
import type { TextMeasurer } from "../text/measure";
import { INK, MUTED, RULE, TYPE } from "../theme";

// Axes are quiet: level hairlines and their numbers, no axis line, no tick marks. Zero is the
// one line that is heavier, since it is the one that means something.

export const TICK_FONT = { size: TYPE.tick };

/** Room between the tick labels and the plot, and under the plot for the x labels. */
const GUTTER = 8;
export const X_ROOM = TYPE.tick + 12;

/**
 * How an axis's ticks read: the measure's short form, unless that reads two ticks alike (1M, 1M
 * for values a few hundred apart), in which case its full form.
 */
export function tickTexts(
	axis: ValueAxis,
	measure: { tick: (value: number) => string; text: (value: number) => string } | undefined,
): (value: number) => string {
	if (measure === undefined) return String;
	const short = axis.ticks.map((t) => measure.tick(t));
	return new Set(short).size === short.length ? measure.tick : measure.text;
}

/** The left margin a value axis needs: its widest label and the gutter. */
export function gutterOf(
	axis: ValueAxis,
	tick: (value: number) => string,
	measure: TextMeasurer,
): number {
	return Math.ceil(Math.max(0, ...axis.ticks.map((t) => measure(tick(t), TICK_FONT)))) + GUTTER;
}

/** A level hairline at each tick, and each tick's number at its left. */
export function valueGrid(
	axis: ValueAxis,
	at: { plot: Box; place: Place; tick: (value: number) => string },
): SceneNode[] {
	const { plot, place } = at;
	return axis.ticks.flatMap((value): SceneNode[] => [
		{
			kind: "line",
			part: "grid",
			x1: plot.x,
			x2: plot.x + plot.width,
			y1: place(value),
			y2: place(value),
			stroke: RULE,
		},
		{
			kind: "text",
			part: "tick",
			x: plot.x - GUTTER,
			y: place(value),
			text: at.tick(value),
			size: TYPE.tick,
			fill: MUTED,
			anchor: "end",
			baseline: "middle",
		},
	]);
}

/** The zero line, when zero is on the axis: drawn over the marks that stand on it. */
export function zeroLine(axis: ValueAxis, at: { plot: Box; place: Place }): SceneNode[] {
	if (axis.min > 0 || axis.max < 0) return [];
	const y = at.place(0);
	return [
		{
			kind: "line",
			part: "zero",
			x1: at.plot.x,
			x2: at.plot.x + at.plot.width,
			y1: y,
			y2: y,
			stroke: INK,
			opacity: 0.4,
		},
	];
}

/** Labels under the plot, each centred on its place. */
export function labelsUnder(
	ticks: readonly Pick<TimeTick, "x" | "text">[],
	plot: Box,
): SceneNode[] {
	return ticks.map((tick) => ({
		kind: "text",
		part: "tick",
		x: tick.x,
		y: plot.y + plot.height + 9,
		text: tick.text,
		size: TYPE.tick,
		fill: MUTED,
		anchor: "middle",
		baseline: "hanging",
	}));
}
