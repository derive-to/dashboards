import type { Reads } from "../data/types";
import type { Place, ValueAxis } from "../scale/value";
import type { Box, SceneNode } from "../scene/types";
import type { TextMeasurer } from "../text/measure";
import { MARK, RULE, TEXT } from "../theme";
import { tickTexts, tickUnder, writtenOf } from "./axes";

// A value axis along the bottom, for a chart whose x is a measure (a scatter, a dumbbell): an
// upright hairline at each tick and its number under the plot. The same quiet chrome as the
// level axis: no axis line, no tick marks. Its zero line is `zeroLine`, upright.

export type XAxisAt = {
	plot: Box;
	place: Place;
	reads: Reads | undefined;
	measure: TextMeasurer;
	/** The pixels the numbers may use. */
	min: number;
	max: number;
};

/** The ticks whose numbers are written, left to right, by the rule of every value axis (`writtenOf`). */
function writtenTicks(axis: ValueAxis, at: XAxisAt): readonly { x: number; text: string }[] {
	const tick = tickTexts(axis, at.reads);
	const named = axis.ticks.map((value) => ({ x: at.place(value), text: tick(value) }));
	return writtenOf(named, {
		place: (one) => one.x,
		half: (one) => at.measure(one.text, TEXT.tick) / 2,
		min: at.min,
		max: at.max,
	});
}

/** An upright hairline at each tick, and the numbers that fit under the plot. */
export function xGrid(axis: ValueAxis, at: XAxisAt): SceneNode[] {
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
			opacity: MARK.grid,
		}),
	);
	return [...lines, ...writtenTicks(axis, at).map((tick) => tickUnder(tick, plot))];
}
