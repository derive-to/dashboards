import { checkInput, finiteRange, HEADER, keysOf } from "../data/clean";
import { percentText } from "../data/format";
import type { Env, Header, Measure, Reference, ValueIn } from "../data/types";
import { bare, headerNodes, roomy as plotFits } from "../layout/frame";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { finiteOf, taken } from "./histogram-data";
import { layoutOf } from "./histogram-layout";
import { type HistogramAt, histogramNodes } from "./histogram-marks";
import { describeHistogram, stopsOf } from "./histogram-words";

// How values are spread: response times, deal sizes, session lengths. The count axis steps in
// whole numbers from zero. A median or a goal is an upright dashed line named at its top, and a
// highlighted range keeps the bars it overlaps in colour while the rest are grey context, with
// their share said in the summary.

export type HistogramOptions = Header & {
	measure: Measure;
	/** About how many bins; from the data's spread when left out. */
	bins?: number;
	/** Values to mark: a median, a mean, a goal. */
	references?: readonly Reference[];
	/** The range to keep in colour, from and to; a range with an end that is not a number is none. */
	highlight?: readonly [number, number];
	/** The palette place of the bars' colour. */
	slot?: number;
};

/** The keys histogramChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<HistogramOptions>({
	...HEADER,
	measure: true,
	bins: true,
	references: true,
	highlight: true,
	slot: true,
});

/** A histogram of some values: how many fall in each bin of one measure. */
export function histogramChart(
	given: readonly ValueIn[],
	options: HistogramOptions,
	env: Env,
): Scene {
	checkInput({ what: "values", data: given }, options, env, { known: KEYS, needs: ["measure"] });
	const values = finiteOf(given);
	const highlight = finiteRange(options.highlight);
	const layout = layoutOf(values, options, env);
	const at: HistogramAt = {
		layout,
		measure: options.measure,
		own: seriesPaint(options.slot ?? 0),
		lit: taken(layout.bins, highlight),
		percent: percentText(env.locale),
		env,
	};
	// Bars are drawn when there is a value to count and the plot has room for them.
	const roomy = values.length > 0 && plotFits(layout.plot);
	const summary = describeHistogram(
		{ given, layout, lit: at.lit },
		{ measure: at.measure, percent: at.percent, highlight, shown: roomy ? layout.bins.length : 0 },
	);
	if (!roomy) return bare(env, options, summary);
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		summary,
		nodes: [...headerNodes(env, options), ...histogramNodes(at, options)],
		hover: { snap: "x", stops: stopsOf(at) },
	};
}
