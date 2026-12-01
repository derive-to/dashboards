import type { Box } from "./modal-layout";

/** The tile a drill opened from, as it stands on the page. */
export type PageTile = {
	cell: HTMLElement;
	/** The box the modal's frame starts from: the tile's, edge and all. */
	box: Box;
	/** Its corners, as CSS writes them: the frame's go from these to its own. */
	corners: string;
	/** How its chart is sized on the page; undefined while its answer is on its way. */
	chart: TileChart | undefined;
};

/**
 * How a tile's chart is sized: it fills the box it is given (`fills`: columns over time, a
 * line), so it reads drawn short; or it has a height of its own (`own`, that height: bars lying
 * down, a heatmap), so drawn shorter it is cut off; or the tile draws no chart (`none`: a
 * table, a number, an empty or failed answer).
 */
export type TileChart = "fills" | "none" | { own: number };

/** A chart of rows, or one as tall as what it draws, says so on its box (`data-rows`, `data-fit`). */
function chartOf(tile: HTMLElement): TileChart | undefined {
	if (tile.querySelector('.dd-tile-state[aria-busy="true"]') !== null) return undefined;
	const chart = tile.querySelector(".dd-chart");
	if (chart === null || chart.querySelector("svg") === null) return "none";
	if (!chart.matches('[data-rows], [data-fit="content"]')) return "fills";
	return { own: Math.ceil(chart.getBoundingClientRect().height) };
}

/**
 * The dashboard an element is in, to look for its tiles in: two dashboards on a page may each
 * have a widget of one name. The page itself for an element a host placed outside any.
 */
export const dashboardOf = (near: Element | null): ParentNode =>
	near?.closest(".dd-dashboard") ?? document;

/**
 * The cell of a dashboard's tile by its widget, while it is on the page shown. The one way a
 * drill finds its tile: the modal that grows from it, and the focus that returns to it.
 */
export const cellOf = (widgetId: string, within: ParentNode) =>
	within.querySelector<HTMLElement>(`.dd-grid .dd-cell[data-widget="${CSS.escape(widgetId)}"]`);

/**
 * The tile measured; undefined when it is not on the page or has no size. The modal's frame has
 * an edge of its own a pixel wide: where the tile has one too (a card), the frame starts on it;
 * where it has none (a sheet's tile, ruled by its neighbours), the frame starts a pixel outside
 * it. Either way what is inside the edge starts exactly where the tile's did.
 */
export function measureTile(
	widgetId: string | undefined,
	within: ParentNode,
): PageTile | undefined {
	const cell = widgetId === undefined ? null : cellOf(widgetId, within);
	const tile = cell?.querySelector<HTMLElement>(".dd-tile") ?? null;
	if (cell === null || tile === null) return undefined;
	const at = tile.getBoundingClientRect();
	if (at.width === 0 || at.height === 0) return undefined;
	const out = tile.clientLeft > 0 ? 0 : 1;
	return {
		cell,
		box: {
			left: at.left - out,
			top: at.top - out,
			width: at.width + out * 2,
			height: at.height + out * 2,
		},
		corners: getComputedStyle(tile).borderRadius,
		chart: chartOf(tile),
	};
}

/** A picture of the tile as it stands, which rides the modal's move out of it. */
export function pictureOf(tile: PageTile): HTMLElement | undefined {
	const copy = tile.cell.querySelector(".dd-tile")?.cloneNode(true);
	if (!(copy instanceof HTMLElement)) return undefined;
	// A picture answers to nothing: no id a label points at, no widget a query finds.
	for (const el of [copy, ...copy.querySelectorAll("*")])
		for (const name of ["id", "data-widget", "tabindex"]) el.removeAttribute(name);
	copy.style.width = `${String(tile.box.width)}px`;
	copy.style.height = `${String(tile.box.height)}px`;
	return copy;
}

/**
 * Whether the column is still without its panel, or the tile's chart drawn on top without its
 * picture: the panel's code may be on its way, and a chart is measured before it is drawn.
 */
const undrawn = (column: HTMLElement | null) =>
	column !== null &&
	(column.querySelector(".dd-drill") === null ||
		(column.querySelector(".dd-drill-ontop .dd-chart") !== null &&
			column.querySelector(".dd-drill-ontop .dd-chart svg") === null));

/** The most frames the column is given to draw before the modal opens without it. */
const PATIENCE = 8;

/**
 * Call `then` once the column inside the modal is drawn, the tile's chart on top with its
 * picture, a frame or two after it is placed, so nothing pops in after the contents have faded
 * in. Returns a way to stop waiting.
 */
export function whenDrawn(column: HTMLElement | null, then: () => void): () => void {
	let frame = 0;
	let waiting = 0;
	const look = () => {
		frame += 1;
		if (frame >= 2 && (frame > PATIENCE || !undrawn(column))) then();
		else waiting = requestAnimationFrame(look);
	};
	waiting = requestAnimationFrame(look);
	return () => {
		cancelAnimationFrame(waiting);
	};
}
