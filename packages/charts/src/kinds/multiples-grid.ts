import type { Box } from "../scene/types";

// Where the panels of small multiples go. Every panel is the same size, so their lines can be
// compared at a glance; the gaps between them are even. The width says how many columns there
// are (a panel is neither narrower than a phrase nor wider than a glance takes in), the height
// how many rows fit, and the series past the last panel that fits are left out and counted.

/** The gaps between panels, across and down. */
const GAP = { x: 20, y: 26 };

/** A panel's least and greatest width, its least height, and the least width asked-for columns may give. */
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

/** The column counts worth trying: those the width allows, or the one asked for. */
function choices(count: number, width: number, columns: number | undefined): number[] {
	const wide = Math.max(1, count);
	// Columns asked for are held to what the width has room for at all.
	const room = Math.max(1, Math.floor((width + GAP.x) / (PANEL.thinnest + GAP.x)));
	if (columns !== undefined && Number.isFinite(columns))
		return [Math.max(1, Math.min(wide, room, Math.round(columns)))];
	const most = Math.max(1, Math.floor((width + GAP.x) / (PANEL.narrowest + GAP.x)));
	const least = Math.min(most, Math.max(1, Math.ceil((width + GAP.x) / (PANEL.widest + GAP.x))));
	const last = Math.min(most, Math.max(least, wide));
	return Array.from({ length: last - least + 1 }, (_v, i) => least + i);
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

/** The grid that draws the most series, and of those, the one whose panels are best shaped. */
export function panelGrid(count: number, room: Box, columns?: number): PanelGrid {
	const grids = choices(count, room.width, columns).map((c) => gridWith(count, room, c));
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
