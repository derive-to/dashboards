import type { Box } from "./modal-layout";

/** The tile a drill opened from, as it stands on the page. */
export type PageTile = {
	cell: HTMLElement;
	/** The box the modal's frame starts from: the tile's, edge and all. */
	box: Box;
	/** What the tile has inside its edge, which the modal draws it at. */
	width: number;
	height: number;
	/** Its corners, as CSS writes them: the frame's go from these to its own. */
	corners: string;
};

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
	const edge = tile.clientLeft;
	const out = edge > 0 ? 0 : 1;
	return {
		cell,
		box: {
			left: at.left - out,
			top: at.top - out,
			width: at.width + out * 2,
			height: at.height + out * 2,
		},
		width: at.width - edge * 2,
		height: at.height - edge * 2,
		corners: getComputedStyle(tile).borderRadius,
	};
}

/** A picture of the tile as it stands, for a move that cannot carry the tile itself. */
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

/** Whether a tile drawn again is still without its picture: a chart is measured before it is drawn. */
const withoutPicture = (origin: HTMLElement | null) =>
	origin !== null &&
	origin.querySelector(".dd-chart") !== null &&
	origin.querySelector(".dd-chart svg") === null;

/** The most frames a tile is given to draw its chart again before the modal opens without it. */
const PATIENCE = 8;

/**
 * Call `then` once the tile drawn again inside the modal has its picture, a frame or two after
 * it is placed, so the modal stands over the page's tile looking exactly as it does. Returns
 * a way to stop waiting.
 */
export function whenDrawn(origin: HTMLElement | null, then: () => void): () => void {
	let frame = 0;
	let waiting = 0;
	const look = () => {
		frame += 1;
		if (frame >= 2 && (frame > PATIENCE || !withoutPicture(origin))) then();
		else waiting = requestAnimationFrame(look);
	};
	waiting = requestAnimationFrame(look);
	return () => {
		cancelAnimationFrame(waiting);
	};
}
