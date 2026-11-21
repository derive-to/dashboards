import { least, most } from "../data/range";
import type { Env, TimeX } from "../data/types";
import { endTicks, type TimeTick } from "../scale/time-ticks";
import type { Box } from "../scene/types";
import { TEXT } from "../theme";

// The grid small multiples' panels sit in. Every panel is the same size, so their lines can be
// compared at a glance, and the gaps between them are even. The width alone says how many
// columns there are (a panel is neither narrower than a phrase nor wider than a glance takes
// in), so the same width is drawn in the same columns whatever its height; the height says how
// many rows fit. Given all the height it asks for, every series has a panel, each plot at the
// shape a panel is best at. The lowest panels name the time under them by its two ends.

/**
 * The gaps between panels: across, enough to part one panel's last label from the next panel's
 * first; down, more, since the time under a panel is written in it.
 */
export const GAP = { x: 20, y: 26 };

/**
 * A panel's least and greatest width, its plot's least height, and the least width asked-for
 * columns may give. These are small multiples' own: a panel holds a name, a value and a line,
 * and is read beside others, so it is smaller than any other kind's plot. At its narrowest two
 * panels stand side by side on a phone's tile, about 280 pixels beside the numbers, since a
 * name too long to share its line with the value takes a line of its own; in a narrower tile
 * still, two stand across while each plot is no thinner than its thinnest. No plot is lower than
 * its least: a picture with no room for one is left a panel short, and says which.
 */
export const PANEL = { narrowest: 130, widest: 320, lowest: 38, thinnest: 48 };

/**
 * The bounds of a plot's height when the picture has all the height it asks for. Lowest, 72:
 * about three lines of text, room for a line's rise and fall to read and for two grid lines
 * apart; lower is for a picture with no more height to give. Highest, 160: a panel is read at a
 * glance beside the others, and a taller one shows its line no better while it pushes the next
 * row out of sight.
 */
const NATURAL = { lowest: 72, highest: 160 };

/** The shape a plot is best at: a little wider than tall. */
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

/** What a grid is laid out by: how many across, and the room a panel's head takes over its plot. */
export type Across = { columns: number; head: number };

/** What the columns are chosen by: how many across when asked, the room a panel keeps beside its plot, and its widest name. */
export type Ask = { across?: number | undefined; inset?: number; name?: number };

/**
 * The column counts worth trying: those the width allows, or the one asked for (`across`, how
 * many panels across). `inset` is the room a panel keeps beside its plot (its own numbers, the
 * dot at its line's end): a panel is never so narrow that its plot is thinner than the least a
 * plot may be. Panels are read side by side, so one column is tried only when the width allows
 * no more.
 */
function choices(count: number, width: number, at: Ask): number[] {
	const { across } = at;
	const inset = at.inset ?? 0;
	const wide = Math.max(1, count);
	// Columns asked for are held to what the width has room for at all.
	const room = Math.max(1, Math.floor((width + GAP.x) / (PANEL.thinnest + inset + GAP.x)));
	if (across !== undefined && Number.isFinite(across))
		return [Math.max(1, Math.min(wide, room, Math.round(across)))];
	const narrowest = Math.max(PANEL.narrowest, PANEL.thinnest + inset);
	// Two stand side by side wherever each plot is still no thinner than a plot may be: the
	// narrowest phone's tile draws its series two across, never as one long column.
	const many = Math.max(Math.min(2, room), Math.floor((width + GAP.x) / (narrowest + GAP.x)));
	// Never more columns than series: a few series take the whole width, each panel wider than
	// a panel of many would be, sooner than leave most of the picture empty.
	const few = Math.min(
		wide,
		many,
		Math.max(Math.min(2, wide), Math.ceil((width + GAP.x) / (PANEL.widest + GAP.x))),
	);
	const last = Math.min(many, Math.max(few, wide));
	return Array.from({ length: last - few + 1 }, (_v, i) => few + i);
}

/**
 * How many panels across, from the width and the names alone: of the counts the width allows,
 * those whose panels hold the widest name whole on a line of its own, then the one whose last
 * row is fullest (eight series stand four and four sooner than seven and one), then the most,
 * which leaves the panels lowest. The height has no say: the same width is always drawn in the
 * same columns.
 */
export function columnsOf(count: number, width: number, at: Ask = {}): number {
	const named = (columns: number) => (cellWidth(width, columns) >= (at.name ?? 0) ? 0 : 1);
	const empty = (columns: number) => (columns - (Math.max(1, count) % columns)) % columns;
	return choices(count, width, at).reduce((best, columns) =>
		named(columns) * count + empty(columns) <= named(best) * count + empty(best) ? columns : best,
	);
}

/** One panel's width, of so many across a width. */
export const cellWidth = (width: number, columns: number) =>
	Math.max(1, (width - (columns - 1) * GAP.x) / columns);

/**
 * The grid in a room: as many rows as the series need and the room has height for, each panel
 * no lower than its head over a plot of the least height.
 */
export function panelGrid(count: number, room: Box, at: Across): PanelGrid {
	const { columns } = at;
	const fit = Math.max(1, Math.floor((room.height + GAP.y) / (at.head + PANEL.lowest + GAP.y)));
	const rows = Math.max(1, Math.min(Math.ceil(count / columns), fit));
	return {
		columns,
		rows,
		shown: Math.min(count, rows * columns),
		width: cellWidth(room.width, columns),
		height: Math.max(1, (room.height - (rows - 1) * GAP.y) / rows),
	};
}

/**
 * The height every series' panel asks for: as many rows as the series need, each its head over
 * a plot at the shape a panel is best at for the plot's width (`plot`), within its bounds.
 */
export function rowsHeight(count: number, at: Across & { plot: number }): number {
	const rows = Math.ceil(Math.max(1, count) / at.columns);
	const plot = Math.min(NATURAL.highest, Math.max(NATURAL.lowest, at.plot / ASPECT));
	return rows * (at.head + plot) + (rows - 1) * GAP.y;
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
