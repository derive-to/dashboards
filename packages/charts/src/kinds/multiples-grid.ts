import { least, most } from "../data/range";
import type { Env, TimeX } from "../data/types";
import { endTicks, type TimeTick } from "../scale/time-ticks";
import type { Box } from "../scene/types";
import { TEXT } from "../theme";

// The grid small multiples' panels sit in. Every panel is the same size, so their lines can be
// compared at a glance, and the gaps between them are even. The width says how many columns
// there are (a panel is neither narrower than a phrase nor wider than a glance takes in), and
// the height how many rows fit; of the grids that draw the most series, the one whose panels
// are best shaped wins. The lowest panels name the time under them by its two ends.

/**
 * The gaps between panels: across, enough to part one panel's last label from the next panel's
 * first; down, more, since the time under a panel is written in it.
 */
const GAP = { x: 20, y: 26 };

/**
 * A panel's least and greatest width, its least height, and the least width asked-for columns
 * may give. These are small multiples' own: a panel holds a name, a value and a line, and is
 * read beside others, so it is smaller than any other kind's plot.
 */
const PANEL = { narrowest: 150, widest: 320, lowest: 60, thinnest: 48 };

/** The shape a panel is best at: a little wider than tall. */
const ASPECT = 1.6;

export type PanelGrid = {
	columns: number;
	rows: number;
	/** How many panels are drawn: the first series, as many as fit. */
	shown: number;
	/** One panel's width and height. */
	width: number;
	height: number;
};

/**
 * The column counts worth trying: those the width allows, or the one asked for (`across`, how
 * many panels across). `inset` is the room a panel keeps beside its plot (its own numbers, the
 * dot at its line's end): a panel is never so narrow that its plot is thinner than the least a
 * plot may be.
 */
function choices(count: number, width: number, at: { across?: number; inset: number }): number[] {
	const { across } = at;
	const wide = Math.max(1, count);
	// Columns asked for are held to what the width has room for at all.
	const room = Math.max(1, Math.floor((width + GAP.x) / (PANEL.thinnest + at.inset + GAP.x)));
	if (across !== undefined && Number.isFinite(across))
		return [Math.max(1, Math.min(wide, room, Math.round(across)))];
	const narrowest = Math.max(PANEL.narrowest, PANEL.thinnest + at.inset);
	const many = Math.max(1, Math.floor((width + GAP.x) / (narrowest + GAP.x)));
	// Never more columns than series: a few series take the whole width, each panel wider than
	// a panel of many would be, sooner than leave most of the picture empty.
	const few = Math.min(
		wide,
		many,
		Math.max(1, Math.ceil((width + GAP.x) / (PANEL.widest + GAP.x))),
	);
	const last = Math.min(many, Math.max(few, wide));
	return Array.from({ length: last - few + 1 }, (_v, i) => few + i);
}

/** The grid for some columns: as many rows as the series need and the height has room for. */
function gridWith(count: number, room: Box, columns: number): PanelGrid {
	const fit = Math.max(1, Math.floor((room.height + GAP.y) / (PANEL.lowest + GAP.y)));
	const rows = Math.max(1, Math.min(Math.ceil(count / columns), fit));
	return {
		columns,
		rows,
		shown: Math.min(count, rows * columns),
		width: Math.max(1, (room.width - (columns - 1) * GAP.x) / columns),
		height: Math.max(1, (room.height - (rows - 1) * GAP.y) / rows),
	};
}

/** How far a panel is from the shape it is best at. */
const misfit = (grid: PanelGrid) => Math.abs(Math.log(grid.width / grid.height / ASPECT));

/**
 * The grid that draws the most series, and of those, the one whose panels are best shaped.
 * `inset` is the room a panel keeps beside its plot: its own numbers, when it has its own axis,
 * and the dot at its line's end.
 */
export function panelGrid(
	count: number,
	room: Box,
	at: { across?: number; inset?: number } = {},
): PanelGrid {
	const ask = {
		...(at.across === undefined ? {} : { across: at.across }),
		inset: at.inset ?? 0,
	};
	const grids = choices(count, room.width, ask).map((c) => gridWith(count, room, c));
	return grids.reduce((best, grid) =>
		grid.shown > best.shown || (grid.shown === best.shown && misfit(grid) < misfit(best))
			? grid
			: best,
	);
}

/** The box of the panel at a place in the grid, counted across and then down. */
export function cellOf(grid: PanelGrid, room: Box, index: number): Box {
	const column = index % grid.columns;
	const row = Math.floor(index / grid.columns);
	return {
		x: room.x + column * (grid.width + GAP.x),
		y: room.y + row * (grid.height + GAP.y),
		width: grid.width,
		height: grid.height,
	};
}

/** The box around some boxes; a sliver at the room's top left when there are none. */
export function around(boxes: readonly Box[], room: Box): Box {
	const left = least(
		boxes.map((b) => b.x),
		room.x,
	);
	const top = least(
		boxes.map((b) => b.y),
		room.y + room.height,
	);
	const right = most(
		boxes.map((b) => b.x + b.width),
		left + 1,
	);
	const bottom = most(
		boxes.map((b) => b.y + b.height),
		top + 1,
	);
	return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * The time under a panel: its first and last bucket as a time axis names them (the first alone
 * when the two would touch), each only when it fits across the panel.
 */
export function endsUnder(
	x: TimeX,
	at: { plot: Box; center: (index: number) => number; env: Env },
): TimeTick[] {
	const { plot, env } = at;
	const ticks = endTicks(x, {
		center: at.center,
		min: plot.x,
		max: plot.x + plot.width,
		measure: env.measure,
		...(env.locale === undefined ? {} : { locale: env.locale }),
	});
	return ticks.filter((tick) => env.measure(tick.text, TEXT.tick) <= plot.width);
}
