import type { Percent } from "../data/format";
import { pairKey } from "../data/rows";
import type { Env, Measure } from "../data/types";
import { tickUnder, zeroLine } from "../marks/axes";
import { type Marked, marked, uprightNotes } from "../marks/notes";
import type { Box, Paint, SceneNode } from "../scene/types";
import { MARK, OTHER, roundedEnd } from "../theme";
import type { HistogramOptions } from "./histogram";
import type { Bin } from "./histogram-data";
import { edgeNames, type HistogramLayout, runOf } from "./histogram-layout";

// A histogram's marks: a bar for each bin with values, touching its neighbours since the bins
// are one run of numbers, parted only by a hair of surface; the edges' names under them; zero
// standing upright under the bars when the bins run across it; and what the values are read
// against (a median, a goal), as upright dashed lines named at the top.

/**
 * What a histogram's marks and words are drawn with: the layout, the chart's own colour (the
 * bars'), the bins in colour, and the chart's one percent writer.
 */
export type HistogramAt = {
	layout: HistogramLayout;
	measure: Measure;
	own: Paint;
	/** The bins a highlighted range keeps in colour: every bin without one. */
	lit: ReadonlySet<Bin>;
	percent: Percent;
	env: Env;
};

/** A bin's colour: the chart's own when the range keeps it, else grey context. */
export const colorOf = (bin: Bin, at: HistogramAt): Paint => (at.lit.has(bin) ? at.own : OTHER);

/** A bin's identity, on its bar and its stop: its two edges, which no two bins share. */
export const binKey = (bin: Bin) => pairKey(String(bin.from), String(bin.to));

/**
 * A bar for each bin with values: touching its neighbours, parted by a hair, rounded on top. A
 * bin with values is never drawn as nothing: its bar is at least the house's least across and
 * up, however narrow its bin or small its count beside the tallest.
 */
function barNodes(at: HistogramAt): SceneNode[] {
	const { layout } = at;
	const bottom = layout.plot.y + layout.plot.height;
	return layout.bins.flatMap((b): SceneNode[] => {
		if (b.count === 0) return [];
		const { left, right } = runOf(b, layout);
		const width = Math.max(MARK.least, right - left - MARK.hair);
		const height = Math.max(MARK.least, bottom - layout.y(b.count));
		return [
			{
				kind: "rect",
				part: "bar",
				key: binKey(b),
				x: (left + right - width) / 2,
				y: bottom - height,
				width,
				height,
				fill: colorOf(b, at),
				radius: roundedEnd("up"),
			},
		];
	});
}

/** The box of a text set from its right end at its middle: an axis's number. */
function numberBox(node: SceneNode, env: Env): Box[] {
	if (node.kind !== "text") return [];
	const width = env.measure(node.text, { size: node.size });
	return [{ x: node.x - width, y: node.y - node.size / 2, width, height: node.size }];
}

/**
 * The references: an upright dashed line at each value (the run across reaches them all), named at its top in the
 * lane over the plot. A name may run past the plot over the axis's numbers' side, never past the
 * picture and never over a number; one with no room is left out and its line stays.
 */
function noteMarks(references: HistogramOptions["references"], at: HistogramAt): Marked {
	const { env, layout } = at;
	const room = {
		plot: layout.plot,
		measure: env.measure,
		lane: layout.lane,
		sides: { min: 0, max: env.width },
		taken: layout.grid.flatMap((node) => numberBox(node, env)),
	};
	const place = { place: layout.x, text: at.measure.text };
	return marked(uprightNotes(references ?? [], place, room), room);
}

/**
 * Zero across the run of values, standing upright under the bars, when it lies inside the run:
 * as in any chart whose values run along the bottom. At an end of the run, the first or last
 * bar's own edge stands there.
 */
function zeroAcross(layout: HistogramLayout): SceneNode[] {
	const { min, max } = layout.span;
	if (layout.point || !(min < 0 && max > 0)) return [];
	return zeroLine({ min, max }, { plot: layout.plot, place: layout.x, upright: true });
}

/**
 * Every mark of a histogram, in drawing order: the grid, edge names, zero across the bins,
 * bars, the count's zero, references.
 */
export function histogramNodes(at: HistogramAt, options: HistogramOptions): SceneNode[] {
	const { layout } = at;
	const { plot, axis, y } = layout;
	const notes = noteMarks(options.references, at);
	return [
		...layout.grid,
		...edgeNames(layout, at).map((name) => tickUnder(name, plot)),
		...zeroAcross(layout),
		...barNodes(at),
		...zeroLine(axis, { plot, place: y }),
		...notes.lines,
		...notes.names,
	];
}
