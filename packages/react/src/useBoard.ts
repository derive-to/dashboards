import {
	type Doc,
	type DrillState,
	MAX_TILES_PER_REQUEST,
	type ViewState,
} from "@derive-to/dashboards-core";
import { type RefObject, useEffect, useRef, useState } from "react";
import { type Shown, showing, usePanels, useShortcuts } from "./board";
import { useDashboards } from "./context";
import type { DashboardProps } from "./Dashboard";
import { FilterBar } from "./FilterBar";
import type { JustPublished } from "./Notice";
import type { OpenWith } from "./opening";
import { useReview } from "./review";
import { type DashboardShell, shellDoc } from "./shell";
import { useOpenedDashboard, useOpenOnce } from "./useDashboard";
import { useTiles } from "./useTiles";
import { useView } from "./view";

function linkedWidget(id: string, drill: DrillState | undefined) {
	const origin = drill?.origin;
	return origin?.kind === "dashboard" && origin.dashboardId === id ? origin.widgetId : undefined;
}

/**
 * Opens the tab a tile to bring into view is on (`inView`), once: when the document shown first
 * has the tile, which for one just added is the draft. A tile on the tab already open, or on
 * none, changes nothing.
 */
function useTabInView(
	inView: string | undefined,
	shown: Shown | undefined,
	setTab: (tab: string) => void,
) {
	const opened = useRef(false);
	useEffect(() => {
		if (opened.current || inView === undefined || shown === undefined) return;
		const on = shown.doc.tabs.find((tab) => tab.layout.some((item) => item.widget === inView));
		if (on === undefined) return;
		opened.current = true;
		if (on.id !== shown.tab?.id) setTab(on.id);
	}, [inView, shown, setTab]);
}

/**
 * The document the board draws: the one read, else (until it is read) the host's shell, from
 * which no tile is asked.
 */
function boardDoc(doc: Doc | undefined, shell: DashboardShell | undefined) {
	if (doc !== undefined || shell === undefined) return { live: doc, shell: false };
	return { live: shellDoc(shell), shell: true };
}

/** What tiles are asked for on: the document read, never the shell. */
const askedOn = (shell: boolean, shown: Shown | undefined) => (shell ? undefined : shown);

/** Whether the draft is shown as its readers will see it: over with the draft. */
function useDraftPreview(editing: boolean) {
	const [on, set] = useState(false);
	if (on && !editing) set(false);
	return { on: on && editing, set };
}

/** The tiles read with a dashboard before its layout is known: about a screen of them, */
const OPEN_FIRST = 6;
/** and the two screens below it, on a board that leaves the rest for a scroll. */
const OPEN_NEAR = 12;

/** Whether the board reads the model as it opens: for the kit's own filter bar, or for Explore. */
const readsMeta = (props: DashboardProps, Bar: unknown) =>
	props.onExplore !== undefined ||
	(Bar === FilterBar && props.header !== false && props.filterBar !== false);

/** The tab a board opens on, with its first tiles, under the picks it opens with. */
function tabOpened(view: ViewState | undefined, defer: boolean): OpenWith {
	const after = defer ? OPEN_NEAR : MAX_TILES_PER_REQUEST - OPEN_FIRST;
	const tab = { first: OPEN_FIRST, after };
	return {
		picks: view?.picks ?? {},
		tab: view?.tab === undefined ? tab : { id: view.tab, ...tab },
	};
}

/**
 * What the board asks for in the request that opens its dashboard: the tiles it opens with and
 * what it reads beside them. Nothing for one read already, which is only read again.
 */
function useOpensWith(props: DashboardProps): OpenWith | undefined {
	const { client, components, deferTiles, local, notes, servedDashboards } = useDashboards();
	if (servedDashboards?.[props.id] !== undefined) return undefined;
	const beside: string[] = [];
	if (readsMeta(props, components.FilterBar)) beside.push("/meta");
	if (notes && client.listNotes !== undefined) beside.push("/notes/list");
	// Tiles answered from slices are not read, and the tab of a tile to show is not known yet.
	const tiles = local === undefined && props.inView === undefined;
	return { beside, ...(tiles ? tabOpened(props.view, deferTiles) : {}) };
}

/** Everything the dashboard shows at once, gathered from its hooks. */
export function useBoard(props: DashboardProps, root: RefObject<HTMLDivElement | null>) {
	const { id, editable = true } = props;
	const [notice, setNotice] = useState<JustPublished>();
	const opensWith = useOpensWith(props);
	const loaded = useOpenedDashboard(id, props, {
		editable,
		opensWith,
		onClosed: (closed) => {
			if (closed.published !== undefined)
				setNotice({ version: closed.published.version, changes: closed.changes });
		},
	});
	const { edit } = loaded;
	const preview = useDraftPreview(edit.draft !== undefined);
	useOpenOnce(props.startEditing === true && loaded.canEdit, edit.start);
	const review = useReview(id, edit);
	const panels = usePanels(id, edit, review);
	const { live, shell } = boardDoc(loaded.doc, props.shell);
	// A view is judged against the document read: the shell has no filters, so it drops none.
	const view = useView(loaded.doc, props.view, props.onViewChange, props.linkDropped);
	const { saved } = loaded;
	const shown =
		live === undefined
			? undefined
			: showing({ live, saved, tabId: view.tab, edit, review, panels, asReader: preview.on });
	const asked = askedOn(shell, shown);
	useTabInView(props.inView, shown, view.setTab);
	const tiles = useTiles({
		dashboardId: id,
		doc: asked?.doc,
		tab: asked?.tab,
		picks: view.picks,
		source: shown?.source ?? { version: loaded.version },
		// A newer version on the server than the one shown: read it, and its tiles follow.
		onStale: loaded.refresh,
		hold: !loaded.current && edit.draft === undefined,
		inTwoParts: loaded.inTwoParts,
		root,
		linkedWidget: linkedWidget(id, view.drill),
		leadWidget: props.leadWidget,
		refreshKey: props.refreshKey,
	});
	useShortcuts({
		edit,
		board: root,
		onReview: panels.openReview,
		onEscape: () => {
			preview.set(false);
			panels.close();
			if (view.drill !== undefined) view.setDrill(undefined, "push");
		},
	});
	return {
		...loaded,
		shell,
		// The session may have ended where the dashboard's read or its tiles' was turned away: a
		// pick after it ended asks only for tiles, and the page says so at once.
		signedOut: loaded.signedOut || tiles.signedOut,
		review,
		panels,
		/** The draft shown as its readers will see it. */
		preview,
		view,
		shown,
		tiles,
		notice,
		setNotice,
	};
}

export type Board = ReturnType<typeof useBoard>;
