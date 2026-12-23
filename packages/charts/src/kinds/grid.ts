import { checkInput, finiteRange, HEADER, keysOf } from "../data/clean";
import type { Env, Header, Measure, TimeX, ValueIn } from "../data/types";
import { bare, headerNodes } from "../layout/frame";
import type { Scene } from "../scene/types";
import { seriesPaint } from "../theme";
import { cleaned, colorsOf, type GridData as Given } from "./grid-data";
import { layoutOf, legendFit, rowRule } from "./grid-layout";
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
	/**
	 * The rows have no order of their own (names, as a host lists them): where they do not all
	 * fit, the rows drawn are those with the most in them (the largest total of their cells), in
	 * the order given, and the rest are named under them. Without it the first rows are drawn,
	 * which suits rows in an order that means something (cohorts, weekdays).
	 */
	keepLargest?: boolean;
	/**
	 * The rows have an order, and a place is kept for those with no value (every hour of a day):
	 * where they do not all fit, those are left out before any row with a value.
	 */
	keepFilled?: boolean;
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
	keepLargest: true,
	keepFilled: true,
});

/**
 * The range a grid's shade runs between, and its layout with the legend that writes it. Unless
 * the host gives a range, it is the range of the rows drawn: rows left out for room take no
 * part of the shade, so the cells on show use all of it (a grid's oldest cohorts, cut for room,
 * held the lowest values, and a third of the shade went to cells no one could see). The rows
 * stay where a layout by the whole range puts them, and only the legend's words follow the
 * drawn rows' range, in the line kept for it: where those no longer fit its width, the line is
 * left bare rather than the rows moved, so the rows drawn are the rows the range is of.
 */
function shadedLayout(data: Given, options: GridOptions, env: Env) {
	const whole = colorsOf(data, options.range, options.diverging);
	const layout = layoutOf(data, options, env, whole.ends);
	if (finiteRange(options.range) !== undefined) return { colors: whole, layout };
	const kept = data.values.slice(0, layout.kept.length);
	if (!kept.some((row) => row.some((value) => value !== null))) return { colors: whole, layout };
	const colors = colorsOf({ ...data, values: kept }, undefined, options.diverging);
	if (colors.ends[0] === whole.ends[0] && colors.ends[1] === whole.ends[1])
		return { colors, layout };
	const legend =
		layout.legend === undefined ? undefined : legendFit(options, data, env, colors.ends);
	return { colors, layout: { ...layout, legend } };
}

/** What a row is kept for: the most in it (`keepLargest`), or any value at all (`keepFilled`). */
const worthOf = (row: Given["values"][number], byTotal: boolean) =>
	byTotal
		? row.reduce<number>((sum, value) => sum + Math.abs(value ?? 0), 0)
		: Number(row.some((value) => value !== null));

/** The rows' places: the `keep` worth the most, in the order given, then the rest in the order they would be kept. */
function worthiestFirst(data: Given, keep: number, byTotal: boolean): readonly number[] {
	const order = data.values
		.map((row) => worthOf(row, byTotal))
		.map((total, i) => ({ total, i }))
		.toSorted((a, b) => b.total - a.total || a.i - b.i)
		.map((row) => row.i);
	const places = data.rows.map((_row, i) => i);
	const ranked = order.slice(0, keep);
	const kept = new Set(ranked);
	// The rest follow in that order, so a row a narrower name column makes room for is the next.
	return [...places.filter((i) => kept.has(i)), ...order.filter((i) => !kept.has(i))];
}

/** The grid's rows, and what is given a row (its size), in the places given. */
function reordered(data: Given, options: GridOptions, places: readonly number[]) {
	const pick = <T>(list: readonly T[]) => places.flatMap((i) => list.slice(i, i + 1));
	const { texts } = data;
	const { sizes } = options;
	return {
		data: {
			...data,
			rows: pick(data.rows),
			values: pick(data.values),
			...(texts === undefined ? {} : { texts: pick(texts) }),
		},
		options: sizes === undefined ? options : { ...options, sizes: pick(sizes) },
	};
}

/**
 * The grid's rows as drawn: as given, or, where they do not all fit, those a host asks to keep:
 * the ones with the most in them (`keepLargest`) or with any value (`keepFilled`).
 */
function rowsDrawn(data: Given, options: GridOptions, env: Env) {
	const shaded = shadedLayout(data, options, env);
	const shown = shaded.layout.kept.length;
	const byTotal = options.keepLargest === true;
	const asGiven = !byTotal && options.keepFilled !== true;
	if (asGiven || shown === 0 || shown >= data.rows.length) return { data, options, ...shaded };
	// The rows kept set the name column's width, which can change how many fit: rank again with
	// the count drawn until it holds, so the rows drawn are always the ones to keep.
	let count = shown;
	for (let pass = 0; pass < 3; pass += 1) {
		const next = reordered(data, options, worthiestFirst(data, count, byTotal));
		const drawn = shadedLayout(next.data, next.options, env);
		if (drawn.layout.kept.length === count || pass === 2) return { ...next, ...drawn };
		count = drawn.layout.kept.length;
	}
	return { data, options, ...shaded };
}

/** A heatmap of one measure by two fields. */
export function gridChart(given: GridData, asked: GridOptions, env: Env): Scene {
	checkInput({ what: "grid", data: given }, asked, env, { known: KEYS, needs: ["measure"] });
	const clean = cleaned(given, asked.measure);
	const timed = asked.time === undefined ? clean : fitTimeGrid(clean, asked.time, env);
	if (env.sizing === true) {
		// The rows it would draw are those its columns leave cells for, so it is asked of the
		// columns it would draw: a grid over time merges them to fit its width.
		const drawn = timed.values.some((row) => row.some((value) => value !== null));
		return sizingOf(env, rowRule(asked, timed, env), { count: timed.rows.length, drawn });
	}
	// The rows drawn, and the range the shade runs between, for the cells' colours and the
	// legend's ends.
	const { data, options, colors, layout } = rowsDrawn(timed, asked, env);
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
		env,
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
