import { type Checked, checkInput, HEADER, keysOf } from "../data/clean";
import { percentText } from "../data/format";
import { type Kept, once } from "../data/remember";
import { keyOf } from "../data/rows";
import type { Env, Header, Measure, ValueIn } from "../data/types";
import { type AllWords, wordsOf } from "../data/words";
import { bare, headerNodes, roomy as plotFits, whyBare } from "../layout/frame";
import { leftOf, leftOut, unseenOf } from "../marks/more";
import { deepestOn } from "../marks/shade";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { partsUnseen } from "./parts-alone";
import { cleaned, type PartRow } from "./parts-data";
import { columnsOf, unseenRows } from "./parts-words";
import { notDrawn, type Parted, partedOf, unseenParts } from "./treemap-data";
import { layoutOf, type TreemapLayout } from "./treemap-layout";
import { cellNodes, footNodes, type TreemapAt } from "./treemap-marks";
import { describeTreemap, shareLabelOf, stopOf } from "./treemap-words";

// A treemap: the parts of one whole, each a cell whose area is its share of the total, so a
// reader sees what makes up the whole and which few parts are most of it. Cells are laid out
// largest first from the top left, near square, parted by a gap of the surface, and shaded in
// one hue, the largest deepest. A cell writes its name, value and share inside itself as room
// allows, else fewer of them, else nothing; a pointer finds every cell. Parts too small for a
// pointer to find are folded into one Other cell, in grey, laid last, which says how many it
// holds; a host's own Other (by its flag, or its name) is that cell, under its own name. The
// summary and `scene.left` name what Other holds. Parts too small to find even together are
// left out, so Other never takes a part that has room of its own: a line under the plot names
// them, and the summary gives their values. A value that is missing, zero or below zero has no
// area: it has no cell, the line under the plot names it, and the summary says why; the shares,
// of the parts with a value, are said to leave out one with none. Every row with no cell is a
// row of the reader's table, with why. With no part above zero, it names each row and why, as a
// parts chart does with no bar. Given no rows, or a measure that does not add up (it has no
// whole), it draws no cell and says why where the cells would be; with no room, it says it is
// too small to draw.

/** A row of a treemap as a host gives it: its value a number, decimal text, or null. */
export type TreemapRow<V extends ValueIn = ValueIn> = Omit<PartRow<V>, "slot" | "color">;

export type TreemapOptions = Header & {
	measure: Measure;
	/** The palette place of the cells' one hue: a whole number from 0 to 5. */
	slot?: number;
};

/** The keys treemapChart takes: any other is refused, with the one it most likely meant. */
const KEYS = keysOf<TreemapOptions>({ ...HEADER, measure: true, slot: true });

/**
 * Each list of parts as read and parted, by the measure and the host's word for Other, while it
 * holds what it held (`once`, by the list as checked): a resize reads it no more.
 */
const READ: Kept<Checked<readonly TreemapRow[]>, Parted> = new WeakMap();

/** A treemap of the parts of one whole. */
export function treemapChart(
	given: readonly TreemapRow[],
	options: TreemapOptions,
	env: Env,
): Scene {
	const checked = checkInput({ what: "cells", data: given }, options, env, {
		known: KEYS,
		needs: ["measure"],
		slot: true,
	});
	const { measure } = options;
	const words = wordsOf(env);
	const data = once(READ, checked, [measure, words.other], () =>
		partedOf(cleaned(given, measure), words.other),
	);
	const adds = measure.additive !== false;
	const layout = layoutOf(data, { header: options, measure, words }, env);
	// With no part above zero, or no room for a cell, the chart says of its rows what they hold,
	// not what was folded for want of room.
	const roomy = adds && layout.drawn && plotFits(layout.plot);
	const said = saidOf(data, { layout, roomy, adds, words, env, measure });
	const { summary } = said;
	const rows = data.rows.length > 0;
	if (rows && adds && !layout.drawn) return namedRows(data, { options, summary, env });
	if (!roomy) return bare(env, options, summary, whyBare({ rows, whole: adds }, words));
	const own = seriesPaint(options.slot ?? 0);
	const at: TreemapAt = {
		layout,
		own,
		// The palette's first two colours take the ink further than the others, as in the heat grid.
		deepest: deepestOn([own]),
		most: layout.cells.reduce((top, cell) => Math.max(top, cell.share), 0),
		measure,
		percent: said.percent,
		words,
		share: shareLabelOf(data, words),
		env,
	};
	return drawn(data, { at, options, ...said });
}

/** What a treemap's words are worked out from: its layout, whether it has room for it, and its measure. */
type Saying = {
	layout: TreemapLayout;
	roomy: boolean;
	adds: boolean;
	words: AllWords;
	env: Env;
	measure: Measure;
};

/**
 * What a treemap says of its rows: its summary, and the rows with a cell of their own (a host's
 * Other drawn as Other too). Drawn with no room, it says what its rows hold, not what was folded
 * for want of room.
 */
function saidOf(data: Parted, at: Saying) {
	const { layout, roomy } = at;
	const keys = new Set(layout.cells.map((cell) => cell.key));
	const shown = roomy ? data.rows.filter((row) => keys.has(keyOf(row))) : [];
	const percent = percentText(at.env.locale);
	const other = layout.cells.find((cell) => cell.other);
	const summary = describeTreemap(
		{
			...data,
			folded: roomy ? layout.folded : [],
			small: roomy ? layout.small : [],
			other: roomy ? other : undefined,
		},
		{ measure: at.measure, percent, shown: shown.length, adds: at.adds },
	);
	return { summary, shown, percent };
}

/**
 * A treemap with no part above zero: each row named in a row with why, as a parts chart names
 * its parts when it has no bar, and carried in the reader's table; its header and its words
 * when there is no room for a row.
 */
function namedRows(
	data: Parted,
	at: { options: TreemapOptions; summary: string; env: Env },
): Scene {
	const { options, summary, env } = at;
	const named = partsUnseen(data.rows, { header: options, measure: options.measure, env });
	if (named === undefined) return bare(env, options, summary, wordsOf(env).noRoom);
	return {
		width: env.width,
		height: env.height,
		plot: named.plot,
		summary,
		...leftOf(leftOut(data.rows, [])),
		nodes: [...headerNodes(env, options), ...named.nodes],
		hover: { snap: "nearest", stops: [], columns: named.columns, ...unseenOf(named.unseen) },
	};
}

/** A treemap's cells drawn, the line under them, and what a pointer and a screen reader find. */
function drawn(
	data: Parted,
	given: { at: TreemapAt; options: TreemapOptions; summary: string; shown: readonly PartRow[] },
): Scene {
	const { at, options } = given;
	const { layout, env } = at;
	return {
		width: env.width,
		height: env.height,
		plot: layout.plot,
		summary: given.summary,
		...leftOf(leftOut(data.rows, given.shown)),
		nodes: [
			...headerNodes(env, options),
			...cellNodes(at),
			...footNodes(notDrawn(data, layout.small), at),
		],
		hover: {
			snap: "nearest",
			stops: layout.cells.map((cell) => stopOf(cell, at)),
			columns: columnsOf(at.measure, at.share),
			// A treemap with cells writes shares.
			...unseenOf(unseenRows(unseenParts(data, layout.small), at, true)),
		},
	};
}
