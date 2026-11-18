import type { Env, Measure } from "../data/types";
import { scaled, tickTexts, X_ROOM } from "../marks/axes";
import { NOTE_LINE } from "../marks/notes";
import { type Place, placeOn, type ValueAxis } from "../scale/value";
import type { Box, SceneNode } from "../scene/types";
import { spaced } from "../text/measure";
import { SPACE, TEXT } from "../theme";
import type { HistogramOptions } from "./histogram";
import { type Bin, binsOf, countReads, edgesOf, onePoint } from "./histogram-data";
import { valuePlot } from "./value-plot";

// Where a histogram's parts go: the count axis up the left, the bins' run of values along the
// bottom, a lane over the plot for the references' names when there are any, and which bin
// edges are named under the bars. How many bins there are depends on the plot's width, and the
// width on the count axis's numbers: a first try at the whole width finds the numbers, the
// second bins for the width they leave. One value's one bin has no width of its own: its bar
// takes the plot, and only its value is named, under the middle.
//
// The edges' names are thinned by a rule of their own, not by the bottom axis of a scatter or a
// dumbbell (`xGrid`, `readable`): those name round ticks, and drop, left to right, any that has
// no room. A histogram's names stand on the edges between bars of one width, so they are kept
// evenly from the first (every edge, else every 2nd, 5th, 10th...), so a reader can count bins
// between two names; and the last edge is named too whenever the two ends fit, since the ends
// say where the values begin and end (the even name before it gives way when the two would
// crowd). A name at an end is moved inward to stay in the picture, not dropped. When even the
// two ends crowd, no edge is named: an axis writes two numbers or none.

/** Room at the right, so the last edge's name, centred on the last edge, stays near it. */
const RIGHT = 8;

/** Where a histogram's parts go, and the scales that place its bins. */
export type HistogramLayout = {
	/** The values that can be drawn, and their bins. */
	values: readonly number[];
	bins: Bin[];
	/** Whether the bins are one bin of values that all read alike: its bar takes the plot. */
	point: boolean;
	plot: Box;
	axis: ValueAxis;
	/** A value's place across, and a count's height. */
	x: Place;
	y: Place;
	/** The count axis's level lines and numbers. */
	grid: SceneNode[];
	/** The room over the plot kept for references' names; none without references. */
	lane: number;
	/** The edges named under the bars: each once, in order. */
	edges: number[];
};

/**
 * How a bin's edges read under the bars: the measure's short form, or its full form when the short form would
 * name two edges alike (1K, 1K for 1,000 and 1,005), by the same rule as an axis's ticks.
 */
const edgeText = (edges: readonly number[], measure: Measure) =>
	tickTexts({ min: edges[0] ?? 0, max: edges.at(-1) ?? 1, ticks: edges }, measure);

/**
 * A value's place across: the bins' edges across the plot. One value's bin is set in the
 * middle; values beside it (a reference) are placed as if the plot ran a step either side.
 */
function across(bins: readonly Bin[], at: { plot: Box; point: boolean }): Place {
	const { plot, point } = at;
	const edges = edgesOf(bins, point);
	const min = edges[0] ?? 0;
	const max = edges.at(-1) ?? 1;
	const step = Math.max(1, Math.abs(min));
	const span = point ? { min: min - step, max: max + step } : { min, max };
	return placeOn({ ...span, ticks: [] }, plot.x, plot.x + plot.width);
}

/** The plot and its count axis for some bins. */
function plotFor(bins: readonly Bin[], options: HistogramOptions, env: Env) {
	const lane = (options.references?.length ?? 0) > 0 ? NOTE_LINE : 0;
	const plot = valuePlot(env, {
		header: options,
		values: bins.map((b) => b.count),
		zero: "always",
		reads: countReads(env),
		margins: { top: lane, right: RIGHT, bottom: X_ROOM },
	});
	return { ...plot, lane };
}

/**
 * The bins of the drawable values for the width the count axis leaves, the plot, its two
 * scales, and the count axis's grid.
 */
export function layoutOf(
	values: readonly number[],
	options: HistogramOptions,
	env: Env,
): HistogramLayout {
	const asked = {
		text: options.measure.text,
		...(options.bins === undefined ? {} : { bins: options.bins }),
	};
	const first = plotFor(binsOf(values, { width: env.width, ...asked }), options, env);
	const bins = binsOf(values, { width: first.plot.width, ...asked });
	const point = onePoint(bins, options.measure.text);
	const { plot, axis, place, grid, lane } = plotFor(bins, options, env);
	const x = across(bins, { plot, point });
	const edges = edgesOf(bins, point);
	return { values, bins, point, plot, axis, x, y: place, grid, lane, edges };
}

/** Where a bin's bar runs across, left to right: one value's bin takes the plot. */
export function runOf(bin: Bin, layout: HistogramLayout): { left: number; right: number } {
	const { plot } = layout;
	if (layout.point) return { left: plot.x, right: plot.x + plot.width };
	return { left: layout.x(bin.from), right: layout.x(bin.to) };
}

/** An edge's name under the bars: its middle, its words and their width. */
type EdgeName = { x: number; text: string; width: number };

/** The bins' edge names to try: every one, else every 2nd, 5th, 10th... */
const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500];

/**
 * Every `step`th edge's name from the first, and the last edge's, its middle moved so the whole
 * name stays inside the picture; the `step`th name before the last is left out when it would
 * crowd the last. The edges read apart in the words they are named in (`binsOf` keeps only
 * edges that read apart in full, and `tickTexts` writes them short only when the short form does
 * too), so no name repeats the one before it.
 */
function named(
	layout: HistogramLayout,
	step: number,
	at: { text: (v: number) => string; env: Env },
): EdgeName[] {
	const { env } = at;
	const last = layout.edges.length - 1;
	const names = layout.edges.flatMap((edge, i): EdgeName[] => {
		if (i % step !== 0 && i !== last) return [];
		const text = at.text(edge);
		const width = env.measure(text, TEXT.tick);
		const x = Math.min(Math.max(layout.x(edge), width / 2), env.width - width / 2);
		return [{ x, text, width }];
	});
	const end = names.slice(-2);
	return names.length > 2 && !spaced(end, SPACE.ticks)
		? [...names.slice(0, -2), ...end.slice(1)]
		: names;
}

/**
 * The edges named under the bars: every one, else every 2nd, 5th, 10th..., the first set whose
 * names stand apart, the last edge always among them. A name wider than the picture is left
 * out. Bins of a run of values are named as an axis is, by two numbers or more, or by none: one
 * number alone under several bars would not say which edge it stands on, nor how far a bin
 * runs. One value's one bin is named by its value alone.
 */
export function edgeNames(layout: HistogramLayout, at: { measure: Measure; env: Env }) {
	const text = edgeText(layout.edges, at.measure);
	const { env } = at;
	const tries = STEPS.filter((s) => s < Math.max(2, layout.edges.length));
	const chosen =
		tries.map((s) => named(layout, s, { text, env })).find((list) => spaced(list, SPACE.ticks)) ??
		[];
	const kept = chosen.filter((n) => n.width <= env.width);
	return layout.point ? kept : scaled(kept);
}
