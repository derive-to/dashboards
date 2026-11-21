import type { Env, Series, TimeTable } from "../data/types";
import { aroundHeight, contentBox, LEAST_PLOT } from "../layout/frame";
import { gutterOf, X_ROOM } from "../marks/axes";
import { type TimeScale, timeScale } from "../scale/time";
import { type Place, placeOn, tickCount, type ValueAxis, valueAxis } from "../scale/value";
import type { Box } from "../scene/types";
import { widest } from "../text/measure";
import { LINE, TEXT } from "../theme";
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
// reaches into the gap beside it or past the picture's edge.

/**
 * The room under the panels for the line that counts the rest: its line, and a gap of its own
 * that keeps it apart from the lowest panels' time.
 */
const MORE = LINE.tick + 6;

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
};

/**
 * Each series' axis: one over them all, or each its own, reaching the references too (and zero,
 * when asked to keep it), with about `count` ticks.
 */
function axesOf(table: TimeTable, at: { options: MultiplesOptions; count: number }): ValueAxis[] {
	const marks = (at.options.references ?? []).map((r) => r.value);
	const axisOf = (series: readonly Series[]) =>
		valueAxis([...valuesOf({ x: table.x, series }), ...marks], {
			zero: at.options.zero === true ? "always" : "near",
			count: at.count,
			reads: series[0]?.measure,
		});
	const all = axisOf(table.series);
	return table.series.map((s) => (at.options.shared === false ? axisOf([s]) : all));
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

/** The room for the grid: under the header, right of a shared axis's numbers, over the time. */
function roomOf(
	table: TimeTable,
	axes: readonly ValueAxis[],
	{ options, env }: { options: MultiplesOptions; env: Env },
) {
	const gutter = table.series.reduce(
		(most, s, i) =>
			Math.max(most, gutterOf(axes[i] ?? { min: 0, max: 1, ticks: [] }, s.measure, env.measure)),
		0,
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
};

/**
 * The frame for an axis of about `count` ticks, with as many columns as the width gives or as
 * `columns` says: panels that hold the widest name whole where the width has room for them.
 * A panel's head is narrowest in any column but the first, which reaches over a shared
 * scale's numbers: one column wide, it is the first.
 */
function frameOf(
	table: TimeTable,
	options: MultiplesOptions,
	at: { env: Env; count: number; columns?: number },
): Frame {
	const shared = options.shared !== false;
	const axes = axesOf(table, { options, count: at.count });
	const { gutter, whole } = roomOf(table, axes, { options, env: at.env });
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
	const lines = headLines(table.series, { width: narrowest, env: at.env });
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
	const room = all.shown < count ? { ...whole, height: whole.height - MORE } : whole;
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
		const time = timeScale(table.x, { from: plot.x, to: plot.x + plot.width }, false);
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
		moreY: room.y + room.height + X_ROOM + MORE / 2,
		natural: naturalIn(table, frame, options),
	};
}
