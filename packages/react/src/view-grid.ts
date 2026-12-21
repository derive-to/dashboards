import { type Doc, type LayoutItem, type TileResult, viewLayout } from "@derive-to/dashboards-core";
import { useContext, useMemo } from "react";
import { gridSpan } from "./dates-shown";
import { NotUpdatedContext } from "./useTiles";

/**
 * The grid as a viewer sees it. The layout holds only the tiles there are widgets for, each at
 * least the size its kind reads at, with no holes and every row full (core's `viewLayout`); an
 * editor arranges the layout as saved. The span most tiles cover is said once, not per tile
 * (`gridSpan`; `said`, whether the dashboard says dates now).
 */
export function useViewGrid(
	layout: readonly LayoutItem[],
	widgets: Doc["widgets"],
	results: ReadonlyMap<string, TileResult>,
	a: { editingLayout: readonly LayoutItem[] | undefined; said: boolean },
) {
	const { editingLayout, said } = a;
	const notUpdated = useContext(NotUpdatedContext);
	const viewed = useMemo(
		() =>
			editingLayout ??
			viewLayout(
				layout.filter((item) => widgets[item.widget] !== undefined),
				(widget) => widgets[widget]?.kind,
			),
		[layout, widgets, editingLayout],
	);
	const shared = useMemo(
		() => gridSpan(results, { notUpdated, said }),
		[results, notUpdated, said],
	);
	return { layout: viewed, sharedSpan: shared };
}
