import { checkInput, HEADER, keysOf } from "../data/clean";
import { percentText } from "../data/format";
import type { Env, Header, Measure, ValueIn } from "../data/types";
import { wordsOf } from "../data/words";
import { bare, headerNodes, roomy as plotFits } from "../layout/frame";
import { leftOf, leftOut } from "../marks/more";
import { deepestOn } from "../marks/shade";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { cleaned, type TreemapRow as Given, notDrawn, partedOf } from "./treemap-data";
import { layoutOf } from "./treemap-layout";
import { cellNodes, footNodes, type TreemapAt } from "./treemap-marks";
import { columnsOf, describeTreemap, stopOf } from "./treemap-words";

// A treemap: the parts of one whole, each a cell whose area is its share of the total, so a
// reader sees what makes up the whole and which few parts are most of it. Cells are laid out
// largest first from the top left, near square, parted by a gap of the surface, and shaded in
// one hue, the largest deepest. A cell writes its name, value and share inside itself as room
// allows, else fewer of them, else nothing; a pointer finds every cell. Parts too small for a
// pointer to find are folded into one Other cell, in grey, which says how many it holds; the
// summary and `scene.left` name them. Parts too small to find even together are left out, so
// Other never takes a part that has room of its own: a line under the plot names them, and the
// summary gives their values. A value that is missing, zero or below zero has no area: it has no
// cell, the line under the plot names it, and the summary says why. With no part above zero, or
// no room, the chart is its header and its words.

/** A row of a treemap as a host gives it: its value a number, decimal text, or null. */
export type TreemapRow<V extends ValueIn = ValueIn> = Given<V>;

export type TreemapOptions = Header & {
	measure: Measure;
	/** The palette place of the cells' one hue. */
	slot?: number;
};

/** The keys treemapChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<TreemapOptions>({ ...HEADER, measure: true, slot: true });

/** A treemap of the parts of one whole. */
export function treemapChart(
	given: readonly TreemapRow[],
	options: TreemapOptions,
	env: Env,
): Scene {
	checkInput({ what: "rows", data: given }, options, env, { known: KEYS, needs: ["measure"] });
	const { measure } = options;
	const words = wordsOf(env);
	const data = partedOf(cleaned(given, measure));
	const layout = layoutOf(data, { header: options, measure, other: words.other }, env);
	const percent = percentText(env.locale);
	// With no part above zero, or no room for a cell, the chart is its header and its words, and
	// says of its rows what they hold, not what was folded for want of room.
	const roomy = layout.drawn && plotFits(layout.plot);
	const summary = describeTreemap(
		{ ...data, folded: roomy ? layout.folded : [], small: roomy ? layout.small : [] },
		{ measure, percent, shown: roomy ? layout.kept.length : 0 },
	);
	if (!roomy) return bare(env, options, summary);
	const own = seriesPaint(options.slot ?? 0);
	const at: TreemapAt = {
		layout,
		own,
		// The palette's first two colours take the ink further than the others, as in the heat grid.
		deepest: deepestOn([own]),
		most: layout.cells.reduce((top, cell) => Math.max(top, cell.share), 0),
		measure,
		percent,
		words,
		env,
	};
	const drawn = layout.kept.map((part) => data.rows[part.at] ?? part);
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		summary,
		...leftOf(leftOut(data.rows, drawn)),
		nodes: [
			...headerNodes(env, options),
			...cellNodes(at),
			...footNodes(leftOut(notDrawn(data, layout.small), []), at),
		],
		hover: {
			snap: "nearest",
			stops: layout.cells.map((cell) => stopOf(cell, at)),
			columns: columnsOf(measure, words),
		},
	};
}
