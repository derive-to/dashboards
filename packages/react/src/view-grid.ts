import { type Doc, type LayoutItem, type TileResult, viewLayout } from "@derive-to/dashboards-core";
import { useMemo } from "react";
import { sharedSpan } from "./dates-shown";

/**
 * The grid as a viewer sees it. The layout holds only the tiles there are widgets for, each at
 * least the size its kind reads at, with no holes and every row full (core's `viewLayout`); an
 * editor arranges the layout as saved. The span most tiles cover is said once, not per tile.
 */
export function useViewGrid(
	layout: readonly LayoutItem[],
	widgets: Doc["widgets"],
	results: ReadonlyMap<string, TileResult>,
	editingLayout: readonly LayoutItem[] | undefined,
) {
	const viewed = useMemo(
		() =>
			editingLayout ??
			viewLayout(
				layout.filter((item) => widgets[item.widget] !== undefined),
				(widget) => widgets[widget]?.kind,
			),
		[layout, widgets, editingLayout],
	);
	const shared = useMemo(() => sharedSpan(results), [results]);
	return { layout: viewed, sharedSpan: shared };
}
