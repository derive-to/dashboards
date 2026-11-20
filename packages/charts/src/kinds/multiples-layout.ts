import type { Env, Series, TimeTable } from "../data/types";
import { contentBox, LEAST_PLOT } from "../layout/frame";
import { gutterOf, X_ROOM } from "../marks/axes";
import { type TimeScale, timeScale } from "../scale/time";
import { type Place, placeOn, tickCount, type ValueAxis, valueAxis } from "../scale/value";
import type { Box } from "../scene/types";
import { LINE } from "../theme";
import type { MultiplesOptions } from "./multiples";
import { around, cellOf, endsUnder, panelGrid } from "./multiples-grid";
import { anyValueIn, END_ROOM, valuesOf } from "./time-chart";

// Where small multiples' panels go: in the grid (`multiples-grid.ts`) that fits the room the
// header, the left ticks and the time leave. When not every series has a panel, the ones that
// reach highest are drawn, in their given order, and the rest are left out and named: the
// largest series is never the one hidden. Each series has its value axis (one over them all, or each its own), and the
// lowest panels name the time under them by its two ends. Each panel keeps the room the dot at
// its line's end takes (`END_ROOM`, as every plot over time does) inside its own side, so no dot
// reaches into the gap beside it or past the picture's edge.

/**
 * The room the name and value take over a panel's plot: their line, and a gap of small
 * multiples' own so the name reads as the panel's title and not as a label on its top grid line.
 */
const HEAD = LINE.name + 4;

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
	 * The line the panel's name and value sit on, over its plot: from the left of the panel's
	 * whole column (the numbers' gutter's left in the first column on one shared scale, which
	 * is where the chart's title starts) to the cell's right.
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

/**
 * Whether a room holds a panel's name over a plot worth reading, beside its own numbers and the
 * room its line's end dot takes at its right.
 */
const fits = (room: Box, inset: number) =>
	room.height >= HEAD + LEAST_PLOT && room.width - inset - END_ROOM >= LEAST_PLOT;

/** The panels drawn, the box around their plots, and where the line that names the series left out goes. */
export type MultiplesLayout = {
	panels: PanelPlace[];
	/** The box around every panel's plot. */
	plot: Box;
	/** The middle of the line that names the series left out: under the lowest panels' time. */
	moreY: number;
};

/** The room for the grid: under the header, right of a shared axis's numbers, over the time. */
function roomOf(
	table: TimeTable,
	axes: readonly ValueAxis[],
	{ options, env }: { options: MultiplesOptions; env: Env },
) {
	const gutter = table.series.reduce(
		(widest, s, i) =>
			Math.max(widest, gutterOf(axes[i] ?? { min: 0, max: 1, ticks: [] }, s.measure, env.measure)),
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
export function keptOf(series: readonly Series[], shown: number) {
	return series
		.map((one, at) => ({ series: one, at, peak: peakOf(one) }))
		.toSorted((a, b) => b.peak - a.peak || a.at - b.at)
		.slice(0, shown)
		.toSorted((a, b) => a.at - b.at);
}

/** The panels placed in the room they share, and how many series are left out. */
type Placed = { panels: PanelPlace[]; room: Box };

/** The panels' places for an axis of about `count` ticks. */
function placed(
	table: TimeTable,
	options: MultiplesOptions,
	at: { env: Env; count: number },
): Placed {
	const shared = options.shared !== false;
	const axes = axesOf(table, { options, count: at.count });
	const { gutter, whole } = roomOf(table, axes, { options, env: at.env });
	const count = table.series.length;
	const none = { panels: [], room: whole };
	const inset = shared ? 0 : gutter;
	const ask = {
		...(options.across === undefined ? {} : { across: options.across }),
		inset: inset + END_ROOM,
	};
	// With no value to draw, or a room too low for a name over a plot worth reading, no panel.
	if (!anyValueIn(table) || !fits(whole, inset)) return none;
	const all = panelGrid(count, whole, ask);
	const room = all.shown < count ? { ...whole, height: whole.height - MORE } : whole;
	const grid = all.shown < count ? panelGrid(count, room, ask) : all;
	// Nor does one left too low by the line that counts the rest, or too narrow by the numbers.
	if (!fits(room, inset) || grid.width - inset - END_ROOM < LEAST_PLOT) return none;
	const panels = keptOf(table.series, grid.shown).map(({ series, at: own }, i): PanelPlace => {
		const cell = cellOf(grid, room, i);
		const left = shared && i % grid.columns === 0 ? cell.x - gutter : cell.x;
		const plot = {
			x: cell.x + inset,
			y: cell.y + HEAD,
			// Each panel keeps the room its end dot takes inside its own side.
			width: Math.max(1, cell.width - inset - END_ROOM),
			height: Math.max(1, cell.height - HEAD),
		};
		const axis = axes[own] ?? { min: 0, max: 1, ticks: [] };
		const time = timeScale(table.x, { from: plot.x, to: plot.x + plot.width }, false);
		const lowest = i + grid.columns >= grid.shown;
		return {
			series,
			cell,
			head: { x: left, y: cell.y, width: cell.x + cell.width - left, height: LINE.name },
			plot,
			axis,
			place: placeOn(axis, plot.y + plot.height, plot.y),
			time,
			ticks: !shared || i % grid.columns === 0,
			times: lowest ? endsUnder(table.x, { plot, center: time.center, env: at.env }) : [],
		};
	});
	return { panels, room };
}

/**
 * The panels' places: the grid in the room the header, the left ticks and the time leave. How
 * many ticks a panel has room for depends on its height, and its height on the room the ticks'
 * numbers leave; so the panels are placed with the fewest ticks first, then with as many as
 * that height has room for. Wider numbers can leave a panel a little lower, its ticks closer.
 */
export function layoutOf(table: TimeTable, options: MultiplesOptions, env: Env): MultiplesLayout {
	const fewest = placed(table, options, { env, count: tickCount(0) });
	const count = tickCount(fewest.panels[0]?.plot.height ?? 0);
	const more = count === tickCount(0) ? fewest : placed(table, options, { env, count });
	const chosen = more.panels.length === 0 ? fewest : more;
	const { panels, room } = chosen;
	const plot = around(
		panels.map((p) => p.plot),
		room,
	);
	return { panels, plot, moreY: room.y + room.height + X_ROOM + MORE / 2 };
}
