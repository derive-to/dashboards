import { finiteRange } from "../data/clean";
import type { Env, Header, Measure } from "../data/types";
import { bare, headerNodes } from "../layout/frame";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { cleaned, type GridData, shadeOf } from "./grid-data";
import { layoutOf } from "./grid-layout";
import { cellNodes, emptyNodes, type GridAt, heads, sides } from "./grid-marks";
import { describeGrid, stopsOf } from "./grid-words";
import { hasRoom, rowsMore } from "./row-chart";

// A grid of values, each cell shaded by its value: retention by cohort and month, activity by
// weekday and hour. One hue, light to dark. A cell says its number only when the number fits,
// and a cell with no value is left empty, never drawn as zero.

export type { GridData } from "./grid-data";

export type GridOptions = Header & {
	measure: Measure;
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

/** A heat grid of one measure by two fields. */
export function gridChart(given: GridData, options: GridOptions, env: Env): Scene {
	const data = cleaned(given);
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
		shade: shadeOf(data, finiteRange(options.range)),
		own: seriesPaint(options.slot ?? 0),
		env,
	};
	return {
		width: env.width,
		height: env.height,
		plot,
		summary,
		nodes: [
			...headerNodes(env, options),
			...heads(data, options, at),
			...sides(options, at),
			...emptyNodes(layout),
			...layout.filled.flatMap((cell) => cellNodes(cell, at)),
			...rowsMore(data.rows.length - layout.kept.length, { frame, env }),
		],
		hover: { snap: "nearest", stops: stopsOf(layout, data, at) },
	};
}
