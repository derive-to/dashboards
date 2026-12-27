import { addsUp } from "../data/shares";
import type { Env, Series, TimeTable } from "../data/types";
import { aroundHeight, contentBox, LEAST_PLOT } from "../layout/frame";
import { gutterOf, X_ROOM } from "../marks/axes";
import { columnWidth } from "../marks/budget";
import { MORE_ROOM } from "../marks/more";
import { type TimeScale, timeScale } from "../scale/time";
import { type Place, placeOn, tickCount, type ValueAxis, valueAxis } from "../scale/value";
import type { Box } from "../scene/types";
import { widest } from "../text/measure";
import { LINE, TEXT } from "../theme";
import {
	type DrawnColumns,
	drawnIn,
	FILL,
	heightsOf,
	type Merge,
	mergeOf,
	sizeFor,
} from "./columns-data";
import type { MultiplesOptions } from "./multiples";
import {
	type Across,
	around,
	cellOf,
	cellWidth,
	columnsOf,
	endsUnder,
	PANEL,
	panelGrid,
	rowsHeight,
} from "./multiples-grid";
import { headLines, headRoom } from "./multiples-head";
import { anyValueIn, END_ROOM, valuesOf } from "./time-chart";

// Where small multiples' panels go: in the grid (`multiples-grid.ts`) that fits the room the
// header, the left ticks and the time leave. The width says how many panels across and whether
// their heads take one line or two; the height says how many rows fit, and the height asked
// for (`natural`) is the one at which every series has a panel at its best shape. When not
// every series has a panel, the ones that reach highest are drawn, in their given order, and
// the rest are left out and named: the largest series is never the one hidden. Each series has its value axis (one over them all, or each its own), and the
// lowest panels name the time under them by its two ends. Each panel keeps the room the dot at
// its line's end takes (`END_ROOM`, as every plot over time does) inside its own side, so no dot
// reaches into the gap beside it or past the picture's edge. Panels of columns (`shapeOf`) are
// placed the same way: their scale always holds zero, which their columns stand on, and where a
// bucket's own column would be under a pixel wide the buckets share columns, as a column chart's
// do (`columns-data.ts`), the same in every panel, and the scale reaches the columns as drawn.

/**
 * What each panel draws: columns standing on zero when asked for, for a measure that adds up,
 * else a line. A rate's columns would read as amounts, so a measure that does not add up keeps
 * its lines whatever was asked.
 */
const shapeOf = (table: TimeTable, options: Pick<MultiplesOptions, "shape">) =>
	options.shape === "columns" && addsUp(table.series) ? "columns" : "line";

/** A panel's columns: how its buckets share them (the same in every panel), and each column's value. */
type PanelBars = { merge: Merge; drawn: DrawnColumns };

/** One panel: its series, its cell and plot, its scales, and what it names. */
export type PanelPlace = {
	series: Series;
	cell: Box;
	/**
	 * Where the panel's name and value sit, over its plot: from the left of the panel's
	 * whole column (the numbers' gutter's left in the first column on one shared scale, which
	 * is where the chart's title starts) to the cell's right; one line tall, or two when the
	 * name and the value take a line each.
	 */
	head: Box;
	plot: Box;
	axis: ValueAxis;
	place: Place;
	time: TimeScale;
	/** Whether this panel names its value ticks; the time it names under it (none but the lowest). */
	ticks: boolean;
	times: ReturnType<typeof endsUnder>;
	/** Its columns, when the panels draw columns; left out, it draws a line. */
	bars?: PanelBars;
};

/**
 * Each series' axis: one over them all, or each its own, reaching the references too (and zero,
 * when asked to keep it, and always under columns, which stand on it), with about `count` ticks.
 * A line's axis reaches its values and its comparison period's. Columns' reaches their heights
 * as drawn (`bars`, a series each): where buckets share a column that is their average, and
 * columns draw no comparison period.
 */
function axesOf(
	table: TimeTable,
	at: { options: MultiplesOptions; count: number; bars: readonly DrawnColumns[] | undefined },
): ValueAxis[] {
	const marks = (at.options.references ?? []).map((r) => r.value);
	const { bars } = at;
	const reach = table.series.map((one, i) =>
		bars === undefined
			? valuesOf({ x: table.x, series: [one] })
			: heightsOf(bars[i] ?? { series: [], stack: undefined }),
	);
	const axisOf = (values: readonly number[], reads: Series["measure"] | undefined) =>
		valueAxis([...values, ...marks], {
			zero: at.options.zero === true || bars !== undefined ? "always" : "near",
			count: at.count,
			reads,
		});
	const all = axisOf(reach.flat(), table.series[0]?.measure);
	return table.series.map((s, i) =>
		at.options.shared === false ? axisOf(reach[i] ?? [], s.measure) : all,
	);
}

/** The panels drawn, the box around their plots, and where the line that names the series left out goes. */
export type MultiplesLayout = {
	panels: PanelPlace[];
	/** The box around every panel's plot. */
	plot: Box;
	/** The middle of the line that names the series left out: under the lowest panels' time. */
	moreY: number;
	/** The height at which every series has a panel at its best shape; none with no room across. */
	natural: number | undefined;
};

/**
 * The room for the grid: under the header, right of a shared axis's numbers, over the time. The
 * numbers' gutter is never narrower than `least`, for a frame made again that must not see its
 * plots grow.
 */
function roomOf(
	table: TimeTable,
	axes: readonly ValueAxis[],
	{ options, env, least }: { options: MultiplesOptions; env: Env; least: number },
) {
	const gutter = table.series.reduce(
		(most, s, i) =>
			Math.max(most, gutterOf(axes[i] ?? { min: 0, max: 1, ticks: [] }, s.measure, env.measure)),
		least,
	);
	const content = contentBox(env, options);
	const x = options.shared === false ? 0 : gutter;
	const whole = {
		x,
		y: content.y,
		width: env.width - x,
		height: content.height - X_ROOM,
	};
	return { gutter, whole };
}

/** The highest value a series reaches; below every value for a series with none. */
const peakOf = (series: Series) =>
	series.values.reduce<number>((top, v) => (v !== null && v > top ? v : top), -Infinity);

/**
 * The series that get a panel when only `shown` fit, each with its place: those that reach
 * highest (a series with no value last, the first of equals first), in the order given.
 */
function keptOf(series: readonly Series[], shown: number) {
	return series
		.map((one, at) => ({ series: one, at, peak: peakOf(one) }))
		.toSorted((a, b) => b.peak - a.peak || a.at - b.at)
		.slice(0, shown)
		.toSorted((a, b) => a.at - b.at);
}

/**
 * What the panels are placed by before the height has a say: each series' axis, the numbers'
 * gutter and the room for the grid, the room a panel keeps beside its plot, how many panels
 * across and how many lines their heads take. `roomy` is whether there is a value to draw and
 * room across for a plot worth reading.
 */
type Frame = {
	axes: ValueAxis[];
	gutter: number;
	whole: Box;
	inset: number;
	across: Across;
	lines: 1 | 2;
	plot: number;
	roomy: boolean;
	/** The panels' columns, when they draw columns: how the buckets share them, and each series' as drawn, in the series' order. */
	bars: { merge: Merge; drawn: readonly DrawnColumns[] } | undefined;
};

/** What a frame is made for: about how many ticks, how many panels across when that is settled, and its columns when it draws columns. */
type FrameFor = {
	env: Env;
	count: number;
	columns?: number | undefined;
	/** How the buckets share columns, and the least room the numbers' gutter keeps. */
	bars?: { merge: Merge; gutter: number };
};

/**
 * How many buckets a column must hold to be a pixel wide in a plot of a width: one where a
 * bucket's own column is.
 */
function sizeIn(table: TimeTable, plot: number): number {
	const { band } = timeScale(table.x, { from: 0, to: Math.max(1, plot) }, true);
	return sizeFor(band, columnWidth(1, FILL));
}

/**
 * The frame for an axis of about `count` ticks, with as many columns as the width gives or as
 * `columns` says: panels that hold the widest name whole where the width has room for them.
 * A panel's head is narrowest in any column but the first, which reaches over a shared
 * scale's numbers: one column wide, it is the first.
 *
 * For panels of columns, how many buckets a column holds follows the plot's width, the width
 * follows the room the axis's numbers take, and those follow the columns' heights. So, as a
 * column chart does (`columns-layout.ts`), the frame is made, the columns are made as wide as
 * it needs, and it is made again, in the same number of panels across and with the numbers'
 * room never narrower than before, until the columns fit the frame they are drawn in.
 */
function frameOf(table: TimeTable, options: MultiplesOptions, at: FrameFor): Frame {
	if (shapeOf(table, options) !== "columns") return framed(table, options, at);
	let merge = mergeOf(table.x, 1);
	let gutter = 0;
	let { columns } = at;
	for (;;) {
		const frame = framed(table, options, { ...at, columns, bars: { merge, gutter } });
		const size = sizeIn(table, frame.plot);
		// Columns already as wide as this frame needs, or every bucket already in one column.
		if (size <= merge.size || merge.slots.length <= 1) return frame;
		merge = mergeOf(table.x, size);
		gutter = Math.max(gutter, frame.gutter);
		({ columns } = frame.across);
	}
}

/** Each series' columns as drawn with its buckets shared as `merge` says; nothing for lines. */
const drawnAll = (table: TimeTable, merge: Merge | undefined): Frame["bars"] =>
	merge === undefined
		? undefined
		: { merge, drawn: table.series.map((one) => drawnIn([one], merge, false)) };

/** The frame for buckets drawn in some columns (`frameOf`), or for lines. */
function framed(table: TimeTable, options: MultiplesOptions, at: FrameFor): Frame {
	const shared = options.shared !== false;
	const bars = drawnAll(table, at.bars?.merge);
	const axes = axesOf(table, { options, count: at.count, bars: bars?.drawn });
	const { gutter, whole } = roomOf(table, axes, {
		options,
		env: at.env,
		least: at.bars?.gutter ?? 0,
	});
	const inset = shared ? 0 : gutter;
	const ask = {
		across: options.across,
		inset: inset + END_ROOM,
		name: widest(
			table.series.map((s) => s.label),
			TEXT.name,
			at.env.measure,
		),
	};
	const columns = at.columns ?? columnsOf(table.series.length, whole.width, ask);
	const width = cellWidth(whole.width, columns);
	const narrowest = shared && columns === 1 ? width + gutter : width;
	const lines = headLines(table.series, {
		width: narrowest,
		env: at.env,
		buckets: table.x.buckets,
		totals: options.says === "total",
	});
	// Each panel keeps the room its end dot takes inside its own side.
	const plot = width - inset - END_ROOM;
	const roomy = anyValueIn(table) && plot >= LEAST_PLOT;
	return {
		axes,
		gutter,
		whole,
		inset,
		across: { columns, head: headRoom(lines) },
		lines,
		plot,
		roomy,
		bars,
	};
}

/** The panels placed in the room they share. */
type Placed = { panels: PanelPlace[]; room: Box };

/** The panels' places in a frame: none with nothing to draw, or no room for a panel's head over a plot. */
function placed(table: TimeTable, frame: Frame, env: Env): Placed {
	const { whole, across, gutter, inset, axes } = frame;
	const count = table.series.length;
	const all = panelGrid(count, whole, across);
	// When not every series has a panel, the line that counts the rest takes room under them.
	const room = all.shown < count ? { ...whole, height: whole.height - MORE_ROOM } : whole;
	const grid = all.shown < count ? panelGrid(count, room, across) : all;
	// No panel in a room too low for its head over a plot of the least height.
	if (!frame.roomy || room.height < across.head + PANEL.lowest) return { panels: [], room: whole };
	const shared = inset === 0;
	const panels = keptOf(table.series, grid.shown).map(({ series, at: own }, i): PanelPlace => {
		const cell = cellOf(grid, room, i);
		const left = shared && i % grid.columns === 0 ? cell.x - gutter : cell.x;
		const plot = {
			x: cell.x + inset,
			y: cell.y + across.head,
			width: Math.max(1, frame.plot),
			height: Math.max(1, cell.height - across.head),
		};
		const axis = axes[own] ?? { min: 0, max: 1, ticks: [] };
		// A line runs from the plot's one edge to the other; columns take a band each.
		const drawn = frame.bars?.drawn[own];
		const bars =
			frame.bars === undefined || drawn === undefined
				? {}
				: { bars: { merge: frame.bars.merge, drawn } };
		const time = timeScale(
			table.x,
			{ from: plot.x, to: plot.x + plot.width },
			frame.bars !== undefined,
		);
		const lowest = i + grid.columns >= grid.shown;
		const head = {
			x: left,
			y: cell.y,
			width: cell.x + cell.width - left,
			height: frame.lines * LINE.name,
		};
		return {
			series,
			cell,
			head,
			plot,
			axis,
			place: placeOn(axis, plot.y + plot.height, plot.y),
			time,
			ticks: !shared || i % grid.columns === 0,
			times: lowest ? endsUnder(table.x, { plot, center: time.center, env }) : [],
			...bars,
		};
	});
	return { panels, room };
}

/**
 * The height the panels ask for in a frame: the header and the source, every series' panel at
 * its best shape, and the time under the lowest; no line counts the rest, since none is left
 * out. None when there is no room across for a plot.
 */
const naturalIn = (table: TimeTable, frame: Frame, options: MultiplesOptions) =>
	frame.roomy
		? aroundHeight(options) +
			X_ROOM +
			rowsHeight(table.series.length, { ...frame.across, plot: frame.plot })
		: undefined;

/**
 * The height small multiples ask for, worked out from the width alone and without placing a
 * panel: the frame of the fewest ticks, which the layout's columns and its height asked for are
 * both taken from.
 */
export const naturalOf = (table: TimeTable, options: MultiplesOptions, env: Env) =>
	naturalIn(table, frameOf(table, options, { env, count: tickCount(0) }), options);

/**
 * The panels' places: the grid in the room the header, the left ticks and the time leave. How
 * many ticks a panel has room for depends on its height, and its height on the room the ticks'
 * numbers leave; so the panels are placed with the fewest ticks first, then with as many as
 * that height has room for, in the same columns. Wider numbers can leave a panel a little
 * narrower, its ticks closer. The columns and the height asked for are the first frame's, which
 * the height given has no say in.
 */
export function layoutOf(table: TimeTable, options: MultiplesOptions, env: Env): MultiplesLayout {
	const frame = frameOf(table, options, { env, count: tickCount(0) });
	const fewest = placed(table, frame, env);
	const count = tickCount(fewest.panels[0]?.plot.height ?? 0);
	const columns = frame.across.columns;
	const more =
		count === tickCount(0)
			? fewest
			: placed(table, frameOf(table, options, { env, count, columns }), env);
	const chosen = more.panels.length === 0 ? fewest : more;
	const { panels, room } = chosen;
	const plot = around(
		panels.map((p) => p.plot),
		room,
	);
	return {
		panels,
		plot,
		moreY: room.y + room.height + X_ROOM + MORE_ROOM / 2,
		natural: naturalIn(table, frame, options),
	};
}
