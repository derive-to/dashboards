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
};
/** Draws one tile's answer. Register more by widget kind on the provider. */
export type TileRenderer = (props: TileRendererProps) => ReactNode;
