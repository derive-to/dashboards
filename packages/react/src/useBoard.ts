import { useState } from "react";
import { showing, usePanels, useShortcuts } from "./board";
import type { DashboardProps } from "./Dashboard";
import type { JustPublished } from "./Notice";
import { useReview } from "./review";
import { useDashboard } from "./useDashboard";
import { useTiles } from "./useTiles";
import { useView } from "./view";

/** Everything the dashboard shows at once, gathered from its hooks. */
export function useBoard(props: DashboardProps) {
	const { id, editable = true } = props;
	const [notice, setNotice] = useState<JustPublished>();
	const loaded = useDashboard(id, props, editable, (closed) => {
		if (closed.published !== undefined)
			setNotice({ version: closed.published.version, changes: closed.changes });
	});
	const { edit } = loaded;
	const review = useReview(id, edit);
	const panels = usePanels(id, edit, review);
	const view = useView(loaded.doc, props.view, props.onViewChange);
	const shown =
		loaded.doc === undefined
			? undefined
			: showing({ live: loaded.doc, tabId: view.tab, edit, review, panels });
	const tiles = useTiles(id, shown?.tab, view.picks, shown?.source);
	useShortcuts({
		edit,
		onReview: () => {
			if (loaded.canPublish) panels.openReview();
		},
		onEscape: panels.close,
	});
	return { ...loaded, review, panels, view, shown, tiles, notice, setNotice };
}

export type Board = ReturnType<typeof useBoard>;
