import type { Note, TileAnswer, Widget } from "@derive-to/dashboards-core";
import type { ReactNode } from "react";
import type { LinkComponent } from "../context";
import type { TileDrill } from "../drill/props";
import type { Messages } from "../messages";
import type { SeriesSlots } from "../series-slots";

/**
 * What a renderer draws, and how: pass the props as `formatCell`'s format to use both. `drill`
 * is there when drilling is on: spread `drill.props(row, entry)` on a mark to make it open.
 */
export type TileRendererProps = {
	answer: TileAnswer;
	widget: Widget;
	locale?: string;
	/** The provider's `percentPlaces`, which `formatCell` reads off these props. */
	percentPlaces?: number;
	messages: Messages;
	drill?: TileDrill;
	/** The provider's link component, for a renderer that links rows into the app. */
	link?: LinkComponent;
	/**
	 * The dashboard's book of palette places: pass it to `toSeries`, and each series' `slot` is the
	 * same on every tile and under every filter.
	 */
	slots?: SeriesSlots;
	/**
	 * The zone the answer's days are cut in (`answer.receipt.calendar.timezone`). `formatCell`
	 * reads it off these props, so an instant and an hour's bucket are written in the
	 * dashboard's zone on a tile, as they are in its drill.
	 */
	timeZone?: string;
	/**
	 * Whether the tile is as tall as what it holds, which it is on a dashboard, read or edited: a
	 * table then draws its first rows and a button for the rest, a list likewise, and a chart of
	 * rows lying down as many as it has, and the tile's row on the grid is as tall as that. A
	 * renderer that sizes itself so says it on its root (`{...fitted(fit)}`); one that does
	 * not fills the rows its tile was given. Left out for a tile on a page of the host's own:
	 * there a tile fills its box, and scrolls inside it.
	 */
	fit?: boolean;
	/**
	 * The notes on this tile, when the host has notes on (the provider's `notes`, with the
	 * server's notes plugin): a chart over time marks each at its point or span, and marks the
	 * points that stand out. Undefined when notes are off: then nothing is marked.
	 */
	notes?: readonly Note[];
};

/**
 * What a renderer spreads on its root element to say it is as tall as what it holds, when it is
 * told to be (`fit`): the mark the theme sizes a tile by (`data-fit="content"`), and nothing
 * when the tile fills its box. Written here once, so a renderer cannot misspell it.
 */
export const fitted = (fit: boolean | undefined): { "data-fit"?: "content" } =>
	fit === true ? { "data-fit": "content" } : {};
/** Draws one tile's answer. Register more by widget kind on the provider. */
export type TileRenderer = ((props: TileRendererProps) => ReactNode) & {
	/**
	 * The renderer draws its widget from the widget alone (a host's own tile: a note, a list
	 * it reads itself): the dashboard asks the server nothing for it, and `answer` has no rows.
	 * Mark one with `drawsItself`.
	 */
	readonly drawsItself?: true;
};

/**
 * A renderer that draws its widget from the widget alone (`TileRenderer.drawsItself`).
 *
 * @deprecated Define the kind with no queries (`defineKind`) and draw it with `kindView`.
 */
export function drawsItself(renderer: (props: TileRendererProps) => ReactNode): TileRenderer {
	return Object.assign(renderer, { drawsItself: true as const });
}

/** The props that are set: a renderer is given no name with nothing under it. */
export function given(
	props: {
		[K in keyof TileRendererProps]?: TileRendererProps[K] | undefined;
	},
): Partial<TileRendererProps> {
	return Object.fromEntries(Object.entries(props).filter(([, value]) => value !== undefined));
}
