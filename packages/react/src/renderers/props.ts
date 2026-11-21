import type { TileAnswer, Widget } from "@derive-to/dashboards-core";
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
	 * Whether the tile is as tall as what it holds, which it is while a dashboard is read: a
	 * table then draws its first rows and a button for the rest, a list likewise, and a chart of
	 * rows lying down as many as it has, and the tile's row on the grid is as tall as that. A
	 * renderer that sizes itself so says it on its root (`{...fitted(fit)}`); one that does
	 * not fills the rows its tile was given. Left out while a dashboard is edited and for a tile
	 * on a page of the host's own: there a tile fills its box, and scrolls inside it.
	 */
	fit?: boolean;
};

/**
 * What a renderer spreads on its root element to say it is as tall as what it holds, when it is
 * told to be (`fit`): the mark the theme sizes a tile by (`data-fit="content"`), and nothing
 * when the tile fills its box. Written here once, so a renderer cannot misspell it.
 */
export const fitted = (fit: boolean | undefined): { "data-fit"?: "content" } =>
	fit === true ? { "data-fit": "content" } : {};
/** Draws one tile's answer. Register more by widget kind on the provider. */
export type TileRenderer = (props: TileRendererProps) => ReactNode;
