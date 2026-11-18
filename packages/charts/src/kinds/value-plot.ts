import type { Env, Header, Reads } from "../data/types";
import { type Margins, plotBox } from "../layout/frame";
import { gutterOf, valueGrid } from "../marks/axes";
import {
	type AxisRule,
	type Place,
	placeOn,
	tickCount,
	type ValueAxis,
	valueAxis,
} from "../scale/value";
import type { Box, SceneNode } from "../scene/types";

// The plot of a chart with a value axis up its left side. How many ticks the axis has follows
// the plot's height, and the plot's left margin follows the width of the axis's numbers, so the
// three are worked out together. A kind with one such axis uses this; a scatter, whose second
// axis also asks for room, and small multiples, with an axis a panel, do the same steps
// themselves from the same parts.

export type ValuePlot = {
	plot: Box;
	axis: ValueAxis;
	/** A value's height in the plot, in pixels. */
	place: Place;
	/** The level hairlines and their numbers. */
	grid: SceneNode[];
};

export type ValueRule = {
	header: Header;
	/** Every value the axis must reach. */
	values: readonly number[];
	zero: AxisRule["zero"];
	/** How the axis's numbers read, and whether they step in whole numbers. */
	reads: Reads | undefined;
	margins: Omit<Margins, "left">;
	/** The least room left of the plot; the axis's numbers take more when they are wider. */
	gutter?: number;
};

/** The plot, its value axis, and the axis's grid. */
export function valuePlot(env: Env, rule: ValueRule): ValuePlot {
	const tall = plotBox(env, rule.header, { ...rule.margins, left: 0 }).height;
	const axis = valueAxis(rule.values, {
		zero: rule.zero,
		count: tickCount(tall),
		reads: rule.reads,
	});
	const left = Math.max(rule.gutter ?? 0, gutterOf(axis, rule.reads, env.measure));
	const plot = plotBox(env, rule.header, { ...rule.margins, left });
	const place = placeOn(axis, plot.y + plot.height, plot.y);
	return { plot, axis, place, grid: valueGrid(axis, { plot, place, reads: rule.reads }) };
}
