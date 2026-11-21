import { checkInput, HEADER, keysOf } from "../data/clean";
import type { Env, Header, Measure, TimeX, ValueIn } from "../data/types";
import { bare, headerNodes } from "../layout/frame";
import type { Scene } from "../scene/types";
import { MARK, seriesPaint } from "../theme";
import { cleaned, colorsOf, type GridData as Given } from "./grid-data";
import { layoutOf } from "./grid-layout";
import { cellNodes, emptyNodes, type GridAt, heads, sides } from "./grid-marks";
import { fitTimeGrid } from "./grid-time";
import { describeGrid, matrixOf, stopsOf } from "./grid-words";
import { hasRoom, leftOf, leftOut, rowsMore, wantsOf } from "./row-chart";

// A grid of values, each cell shaded by its value: retention by cohort and month, activity by
// weekday and hour. One hue, light to dark. A cell says its number only when the number fits,
// and a cell with no value is left empty, never drawn as zero.

/** A grid as a host gives it: each value a number, decimal text, or null. */
export type GridData<V extends ValueIn = ValueIn> = Given<V>;

export type GridOptions = Header & {
	measure: Measure;
	/** When each column is a time bucket, adjacent periods share cells at narrow widths. */
	time?: TimeX;
	/** Use two hues around zero when the range contains gains and losses. */
	diverging?: boolean;
	/** A second column beside the row names (a cohort's size), and the word over it. */
	sizes?: readonly string[];
	sizeTitle?: string;
	/** The word over the row names. */
	rowTitle?: string;
	/** The values the shade runs between; the data's own lowest and highest when left out. */
	range?: readonly [number, number];
	/** The palette place of the grid's one colour. */
	slot?: number;
};

/** The keys gridChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<GridOptions>({
	...HEADER,
	measure: true,
	time: true,
	diverging: true,
	sizes: true,
	sizeTitle: true,
	rowTitle: true,
	range: true,
	slot: true,
});

/** A heatmap of one measure by two fields. */
export function gridChart(given: GridData, options: GridOptions, env: Env): Scene {
	checkInput({ what: "grid", data: given }, options, env, { known: KEYS, needs: ["measure"] });
	const clean = cleaned(given, options.measure);
	const data = options.time === undefined ? clean : fitTimeGrid(clean, options.time, env);
	const layout = layoutOf(data, options, env);
	const { measure } = options;
	const { frame, plot } = layout;
	// With no cell to draw, or no room for a row of them, the grid is its header alone, and
	// says of its rows only how many it was given.
	const roomy = hasRoom(frame, layout.across, layout.drawn);
	const summary = describeGrid(data, { measure, shown: roomy ? layout.kept.length : 0 });
	if (!roomy) return bare(env, options, summary);
	const at: GridAt = {
		layout,
		measure,
		...colorsOf(data, options.range, options.diverging),
		negative: seriesPaint((options.slot ?? 0) + 1),
		own: seriesPaint(options.slot ?? 0),
		// The palette's first two colours, a grid's own and its negative unless it is told a
		// slot, take the ink further than the palest and darkest of the six do.
		deepest: (options.slot ?? 0) === 0 ? MARK.deepest : MARK.deepestAny,
		env,
	};
	const left = leftOut(data.rows, layout.kept);
	return {
		width: env.width,
		height: env.height,
		plot,
		summary,
		...leftOf(left),
		...wantsOf(frame),
		nodes: [
			...headerNodes(env, options),
			...heads(data, options, at),
			...sides(options, at),
			...emptyNodes(layout),
			...layout.filled.flatMap((cell) => cellNodes(cell, at)),
			...rowsMore(left, { frame, env }),
		],
		hover: {
			snap: "nearest",
			stops: stopsOf(layout, data, at),
			matrix: matrixOf(data, layout.kept, measure.label),
		},
	};
}
