import type { Place, ValueAxis } from "../scale/value";
import type { Box, SceneNode } from "../scene/types";
import type { TextMeasurer } from "../text/measure";
import { INK, MUTED, RULE, TYPE } from "../theme";
import { TICK_FONT } from "./axes";

// A value axis along the bottom, for a chart whose x is a measure (a scatter): an upright
// hairline at each tick and its number under the plot. The same quiet chrome as the level axis:
// no axis line, no tick marks, and zero the one heavier line.

/** Room between two numbers under the plot. */
const APART = 8;

export type XAxisAt = {
	plot: Box;
	place: Place;
	tick: (value: number) => string;
	measure: TextMeasurer;
};

/**
 * The ticks whose numbers can be read, left to right: a number that would touch the one before
 * it, or run off the picture's left or right, is left out, though its hairline stays.
 */
function readableTicks(axis: ValueAxis, at: XAxisAt & { min: number; max: number }): number[] {
	let end = Number.NEGATIVE_INFINITY;
	return axis.ticks.filter((value) => {
		const half = at.measure(at.tick(value), TICK_FONT) / 2;
		const x = at.place(value);
		if (x - half < Math.max(end + APART, at.min) || x + half > at.max) return false;
		end = x + half;
		return true;
	});
}

/** An upright hairline at each tick, and the numbers that fit under the plot. */
export function xGrid(axis: ValueAxis, at: XAxisAt & { min: number; max: number }): SceneNode[] {
	const { plot, place } = at;
	const lines = axis.ticks.map(
		(value): SceneNode => ({
			kind: "line",
			part: "grid",
			x1: place(value),
			x2: place(value),
			y1: plot.y,
			y2: plot.y + plot.height,
			stroke: RULE,
		}),
	);
	const labels = readableTicks(axis, at).map(
		(value): SceneNode => ({
			kind: "text",
			part: "tick",
			x: place(value),
			y: plot.y + plot.height + 9,
			text: at.tick(value),
			size: TYPE.tick,
			fill: MUTED,
			anchor: "middle",
			baseline: "hanging",
		}),
	);
	return [...lines, ...labels];
}

/** The upright zero line, when zero is on the axis. */
export function xZeroLine(axis: ValueAxis, at: { plot: Box; place: Place }): SceneNode[] {
	if (axis.min > 0 || axis.max < 0) return [];
	const x = at.place(0);
	return [
		{
			kind: "line",
			part: "zero",
			x1: x,
			x2: x,
			y1: at.plot.y,
			y2: at.plot.y + at.plot.height,
			stroke: INK,
			opacity: 0.4,
		},
	];
}
