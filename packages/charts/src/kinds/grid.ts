import { checkInput, HEADER, keysOf } from "../data/clean";
import type { Env, Header, Measure, TimeX, ValueIn } from "../data/types";
import { bare, headerNodes } from "../layout/frame";
import { deepestOn } from "../marks/shade";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { cleaned, colorsOf, type GridData as Given } from "./grid-data";
import { layoutOf, rowRule } from "./grid-layout";
import { legendNodes } from "./grid-legend";
import { bestNodes, cellNodes, emptyNodes, type GridAt, heads, sides } from "./grid-marks";
import { fitTimeGrid } from "./grid-time";
import { describeGrid, matrixOf, stopsOf } from "./grid-words";
import { hasRoom, leftOf, leftOut, rowsMore, sizingOf, wantsOf } from "./row-chart";

// A grid of values, each cell shaded by its value: retention by cohort and month, activity by
// weekday and hour. One hue, light to dark. A cell says its number only when the number fits,
// and a cell with no value is left empty, never drawn as zero. Under the rows, a legend says
// what light and dark mean, from the least value to the most.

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
	/** The word over the column names, on a line of its own from the first cell's left edge. */
	columnTitle?: string;
	/** The values the shade runs between; the data's own lowest and highest when left out. */
	range?: readonly [number, number];
	/** The palette place of the grid's one colour. */
	slot?: number;
	/**
	 * `false` leaves out the outline of the best cell and its key in the legend: for a picture
	 * that marks another cell as its own (the one a reader opened), which should be the only
	 * cell with a strong mark.
	 */
	best?: boolean;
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
	columnTitle: true,
	range: true,
	slot: true,
	best: true,
});

/** A heatmap of one measure by two fields. */
export function gridChart(given: GridData, options: GridOptions, env: Env): Scene {
	checkInput({ what: "grid", data: given }, options, env, { known: KEYS, needs: ["measure"] });
	const clean = cleaned(given, options.measure);
	const data = options.time === undefined ? clean : fitTimeGrid(clean, options.time, env);
	if (env.sizing === true) {
		// The rows it would draw are those its columns leave cells for, so it is asked of the
		// columns it would draw: a grid over time merges them to fit its width.
		const drawn = data.values.some((row) => row.some((value) => value !== null));
		return sizingOf(env, rowRule(options, data, env), { count: data.rows.length, drawn });
	}
	// The range the shade runs between is found once, for the cells' colours and the legend's ends.
	const colors = colorsOf(data, options.range, options.diverging);
	const layout = layoutOf(data, options, env, colors.ends);
	const { measure } = options;
	const { frame, plot } = layout;
	// With no cell to draw, or no room for a row of them, the grid is its header alone, and
	// says of its rows only how many it was given.
	const roomy = hasRoom(frame, layout.across, layout.drawn);
	const summary = describeGrid(data, { measure, shown: roomy ? layout.kept.length : 0 });
	if (!roomy) return bare(env, options, summary);
	const own = seriesPaint(options.slot ?? 0);
	const negative = seriesPaint((options.slot ?? 0) + 1);
	const at: GridAt = {
		layout,
		measure,
		...colors,
		negative,
		own,
		// A grid's own colour, and its negative when a cell below zero wears it, take the ink as
		// deep as the shallowest of them can carry its words.
		deepest: deepestOn(colors.mixed ? [own, negative] : [own]),
		env,
		...(options.columnTitle === undefined ? {} : { columnTitle: options.columnTitle }),
	};
	const left = leftOut(data.rows, layout.kept);
	// The legend stands under the last row drawn, or under the line that counts the rest.
	const under = plot.y + plot.height + (left.length > 0 ? frame.rowHeight : 0);
	return {
		width: env.width,
		height: env.height,
		plot,
		natural: frame.natural,
		summary,
		...leftOf(left),
		...wantsOf(frame),
		nodes: [
			...headerNodes(env, options),
			...heads(data, options, at),
			...sides(options, at),
			...emptyNodes(layout),
			...layout.filled.flatMap((cell) => cellNodes(cell, at)),
			...bestNodes(at),
			...rowsMore(left, { frame, env }),
			...legendNodes(at, under),
		],
		hover: {
			snap: "nearest",
			stops: stopsOf(layout, data, at),
			matrix: matrixOf(data, layout.kept, {
				heading: measure.label,
				down: options.rowTitle,
				across: options.columnTitle,
			}),
		},
	};
}
