import { type Change, type Doc, diffDocs, type Tab } from "@derive-to/dashboards-core";
import { type RefObject, useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import { type Ghost, type Mark, marksOf, versionMarks } from "./marks";
import type { Review } from "./review";
import type { TileSource } from "./tile-keys";

/** Which side panel is open: the review, the history timeline, or one of those a draft has. */
export type PanelName = "review" | "history" | DraftPanel | undefined;

/** What can be added, the steps taken, and the dashboard's filters and dates: they go with the draft. */
type DraftPanel = "add" | "steps" | "filters";

const ofDraft = (panel: PanelName): panel is DraftPanel =>
	panel === "add" || panel === "steps" || panel === "filters";

/** The side panel, the version previewed from history, and the tile a review row points at. */
export function usePanels(dashboardId: string, edit: DraftEditor, review: Review) {
	const { client, contextKey } = useDashboards();
	const [panel, setPanel] = useState<PanelName>();
	const [previewing, setPreviewing] = useState<number>();
	const [point, setPoint] = useState<string>();
	const version = useSWR(
		previewing === undefined ? null : ["dd-version", dashboardId, previewing, contextKey],
		() => client.version({ dashboardId, version: previewing ?? 0 }),
	);
	const close = () => {
		setPanel(undefined);
		setPreviewing(undefined);
		setPoint(undefined);
		review.close();
	};
	const openReview = () => {
		setPanel("review");
		setPreviewing(undefined);
		void review.open();
	};
	useReviewFollowsDraft(panel === "review", edit, review, close);
	if (edit.draft === undefined && ofDraft(panel)) setPanel(undefined);
	return {
		panel,
		previewing,
		previewDoc: previewing === undefined ? undefined : version.data?.document,
		point,
		setPoint,
		setPreviewing,
		openReview,
		openHistory: () => {
			setPanel("history");
		},
		openAdd: () => {
			setPanel("add");
		},
		openSteps: () => {
			setPanel("steps");
		},
		openFilters: () => {
			setPanel("filters");
		},
		toggleHistory: () => {
			if (panel === "history") close();
			else setPanel("history");
		},
		close,
	};
}

/** An open review refreshes when the draft changes under it (Undo, Close all gaps), and closes with it. */
function useReviewFollowsDraft(
	open: boolean,
	edit: DraftEditor,
	review: Review,
	close: () => void,
) {
	const draftVersion =
		edit.draft === undefined
			? undefined
			: `${String(edit.draft.generation)}:${String(edit.draft.revision)}`;
	const latest = useRef({ review, close });
	latest.current = { review, close };
	useEffect(() => {
		if (!open) return;
		if (draftVersion === undefined) latest.current.close();
		else void latest.current.review.follow();
	}, [open, draftVersion]);
}

/** What the canvas shows, what its tiles run against, and how changed tiles are marked. */
export type Showing = {
	doc: Doc;
	source: TileSource;
	changes: readonly Change[];
	marks: ReadonlyMap<string, Mark>;
	ghosts: Ghost[];
	arrangeable: boolean;
};

export type Shown = Showing & { tab: Tab | undefined };

const tabIn = (doc: Doc, tabId: string | undefined) =>
	doc.tabs.find((t) => t.id === tabId) ?? doc.tabs[0];

/** An earlier version in place, its tiles marked where it differs from the live one as saved. */
function versionShown(live: Doc, doc: Doc, version: number, tabId: string | undefined): Shown {
	const changes = diffDocs(live, doc);
	return {
		doc,
		tab: tabIn(doc, tabId),
		source: { at: version },
		changes,
		marks: versionMarks(changes),
		ghosts: [],
		arrangeable: false,
	};
}

/** The merged result a review shows, when the draft is on top of a newer version. */
const mergedOf = (review: Review) => {
	const preview = review.preview;
	return preview !== undefined && preview.head !== preview.base ? preview : undefined;
};

/** What the tiles run against: the merged result while it is shown, else the draft. */
function sourceOf(edit: DraftEditor, merged: boolean): TileSource {
	if (edit.draft === undefined) return undefined;
	return merged ? { merged: true } : { draft: true };
}

/** The draft, or the merged result a review shows over a newer version, its changes marked. */
function draftShown(a: {
	live: Doc;
	tabId: string | undefined;
	edit: DraftEditor;
	review: Review;
	reviewing: boolean;
}): Shown {
	const draft = a.edit.draft;
	const merged = mergedOf(a.review);
	const doc = merged?.doc ?? draft?.doc ?? a.live;
	const tab = tabIn(doc, a.tabId);
	const changes = merged?.changes ?? draft?.changes ?? [];
	const marked = tab === undefined ? { marks: new Map(), ghosts: [] } : marksOf(changes, tab);
	const source = sourceOf(a.edit, merged !== undefined);
	return { doc, tab, source, changes, ...marked, arrangeable: !a.reviewing };
}

/**
 * The document in view: an earlier version being previewed (marked against the live one), the
 * merged result a review shows over a newer version, the draft, or the live dashboard.
 */
export function showing(a: {
	live: Doc;
	/** The live dashboard as saved: `live` can hold what the host fills in for this viewer. */
	saved: Doc | undefined;
	tabId: string | undefined;
	edit: DraftEditor;
	review: Review;
	panels: ReturnType<typeof usePanels>;
	/** The draft as its readers will see it: nothing marked, and nothing to arrange. */
	asReader?: boolean;
}): Shown {
	const { previewDoc, previewing } = a.panels;
	if (previewDoc !== undefined && previewing !== undefined)
		return versionShown(a.saved ?? a.live, previewDoc, previewing, a.tabId);
	const shown = draftShown({ ...a, reviewing: a.panels.panel === "review" });
	return a.asReader === true
		? { ...shown, marks: new Map(), ghosts: [], arrangeable: false }
		: shown;
}

/** Whether a key went to a field the person is typing in. */
const isTyping = (event: KeyboardEvent) =>
	event.target instanceof HTMLElement &&
	event.target.closest("input, textarea, select, [contenteditable]") !== null;

/** With the review open, the review keys publish, as its button says; else they open it. */
function reviewOrPublish(onReview: () => void) {
	const publish = document.querySelector<HTMLButtonElement>("[data-publish]:not(:disabled)");
	if (publish === null) onReview();
	else publish.click();
}

/**
 * An Escape the board closes a panel for. Escape in a field is the field's own: it puts back
 * what was there, nothing else. An Escape a layer over the board took (a record opened from a
 * drill) is that layer's.
 */
function boardEscape(event: KeyboardEvent, typing: boolean): boolean {
	return event.key === "Escape" && !typing && !event.defaultPrevented;
}

/** The step a key takes with Ctrl or Cmd held: Z back, Shift+Z or Ctrl+Y forward again. */
function stepKey(event: KeyboardEvent): "undo" | "redo" | undefined {
	const key = event.key.toLowerCase();
	if (key === "y" && event.ctrlKey) return "redo";
	if (key !== "z") return undefined;
	return event.shiftKey ? "redo" : "undo";
}

/** Whether there is nothing to step. Undo works after a publish too: it opens a draft without the last step. */
const isIdle = (edit: DraftEditor) => edit.draft === undefined && !edit.canUndo;

/** The keys a draft listens for: Undo, Redo, Review and publish, and Escape to close a panel. */
export function useShortcuts(a: {
	edit: DraftEditor;
	/** The board as drawn: while a page that edits one widget stands in its place, the keys are that page's. */
	board: RefObject<HTMLElement | null>;
	onReview: () => void;
	onEscape: () => void;
}) {
	const latest = useRef(a);
	latest.current = a;
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			const { edit, board, onReview, onEscape } = latest.current;
			if (board.current === null) return;
			const typing = isTyping(event);
			if (boardEscape(event, typing)) onEscape();
			if (isIdle(edit) || typing || !(event.metaKey || event.ctrlKey)) return;
			const step = stepKey(event);
			if (step !== undefined) {
				event.preventDefault();
				void edit[step]();
			} else if (event.key === "Enter" && edit.draft !== undefined) {
				event.preventDefault();
				reviewOrPublish(onReview);
			}
		};
		globalThis.addEventListener("keydown", onKey);
		return () => {
			globalThis.removeEventListener("keydown", onKey);
		};
	}, []);
}
