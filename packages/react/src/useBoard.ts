import type { DrillState } from "@derive-to/dashboards-core";
import { type RefObject, useState } from "react";
import { showing, usePanels, useShortcuts } from "./board";
import type { DashboardProps } from "./Dashboard";
import type { JustPublished } from "./Notice";
import { useReview } from "./review";
import { useDashboard, useOpenOnce } from "./useDashboard";
import { useTiles } from "./useTiles";
import { useView } from "./view";

function linkedWidget(id: string, drill: DrillState | undefined) {
	const origin = drill?.origin;
	return origin?.kind === "dashboard" && origin.dashboardId === id ? origin.widgetId : undefined;
}

/** Everything the dashboard shows at once, gathered from its hooks. */
export function useBoard(props: DashboardProps, root: RefObject<HTMLDivElement | null>) {
	const { id, editable = true } = props;
	const [notice, setNotice] = useState<JustPublished>();
	const loaded = useDashboard(id, props, editable, (closed) => {
		if (closed.published !== undefined)
			setNotice({ version: closed.published.version, changes: closed.changes });
	});
	const { edit } = loaded;
	useOpenOnce(props.startEditing === true && loaded.canEdit, edit.start);
	const review = useReview(id, edit);
	const panels = usePanels(id, edit, review);
	const view = useView(loaded.doc, props.view, props.onViewChange, props.linkDropped);
	const shown =
		loaded.doc === undefined
			? undefined
			: showing({ live: loaded.doc, tabId: view.tab, edit, review, panels });
	const tiles = useTiles({
		dashboardId: id,
		doc: shown?.doc,
		tab: shown?.tab,
		picks: view.picks,
		source: shown?.source ?? { version: loaded.version },
		// A newer version on the server than the one shown: read it, and its tiles follow.
		onStale: loaded.refresh,
		hold: !loaded.current && edit.draft === undefined,
		root,
		linkedWidget: linkedWidget(id, view.drill),
		leadWidget: props.leadWidget,
		refreshKey: props.refreshKey,
	});
	useShortcuts({
		edit,
		onReview: panels.openReview,
		onEscape: () => {
			panels.close();
			if (view.drill !== undefined) view.setDrill(undefined, "push");
		},
	});
	return {
		...loaded,
		// The session may have ended where the dashboard's read or its tiles' was turned away: a
		// pick after it ended asks only for tiles, and the page says so at once.
		signedOut: loaded.signedOut || tiles.signedOut,
		review,
		panels,
		view,
		shown,
		tiles,
		notice,
		setNotice,
	};
}

export type Board = ReturnType<typeof useBoard>;
