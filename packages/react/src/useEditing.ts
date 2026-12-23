import type { CommandBody, Widget } from "@derive-to/dashboards-core";
import { useEffect, useMemo, useRef, useState } from "react";
import { addCommands } from "./adding";
import { useDashboards } from "./context";
import type { DashboardProps } from "./Dashboard";
import type { DraftEditor } from "./draft";
import { type EditorActions, type EditorState, type Saving, useSaysEditor } from "./editor";
import { useEntry } from "./kinds/entry";
import { viewOf } from "./kinds/made";
import { offeredKinds, opensOf, startOf } from "./kinds/opens";
import { useStable } from "./stable";
import { madeTab } from "./steps-context";
import type { Board } from "./useBoard";

/** A widget to edit: one of the draft's, or a new one, of a host's kind where it names one. */
type Opened = { widgetId?: string; kind?: string; below?: string; w?: number };

/** A widget a host's own library hands over, with the size it starts at. */
export type MadeWidget = {
	widget: Widget;
	/** In columns of 12 and rows. */
	size: { w: number; h: number };
	/** Its id, where `also` names it. One is made otherwise. */
	id?: string;
	/** What the host keeps about it on the document (`ext.set`), in the same step of Undo. */
	also?: readonly CommandBody[];
};

/** Whether the server has every edit, in the one word a header needs. */
function savingOf(edit: DraftEditor): Saving {
	if (edit.asking !== undefined) return "asking";
	if (edit.retrying) return "waiting";
	return edit.busy || edit.unsent ? "saving" : "saved";
}

/** Where a widget is edited: on a page in the dashboard's place, or in its own tile. */
function useOpen(board: Board, inView: string | undefined) {
	const { renderers, context, messages } = useDashboards();
	const { edit, panels, shown } = board;
	const entry = useEntry(edit);
	const [building, setBuilding] = useState<Opened>();
	const [fresh, setFresh] = useState<string | undefined>(inView);
	/** Adds a widget that is edited in its tile, and puts the person in it. */
	const addHere = ({ kind, below, w }: Opened) => {
		const view = kind === undefined ? undefined : viewOf(renderers[kind]);
		if (view === undefined || shown?.tab === undefined) return;
		const { doc } = shown;
		const tab = madeTab(edit, shown.tab);
		const id = `w${crypto.randomUUID().slice(0, 8)}`;
		const { widget, size } = startOf(view, { scope: doc.scope, tab: tab.id, context, messages });
		void edit.apply(addCommands({ tab, id, widget, size, below, w }));
		setFresh(id);
		entry.calls.enter(id);
		panels.close();
	};
	/** Adds a widget the host made, whole, and shows it. */
	const place = useStable((made: MadeWidget, below: string | undefined) => {
		if (shown?.tab === undefined) return;
		const { id = `w${crypto.randomUUID().slice(0, 8)}`, widget, size, also = [] } = made;
		const tab = madeTab(edit, shown.tab);
		void edit.apply([...addCommands({ tab, id, widget, size, below }), ...also]);
		setFresh(id);
	});
	const open = useStable((at: Opened) => {
		const { widgetId } = at;
		const kind = at.kind ?? shown?.doc.widgets[widgetId ?? ""]?.kind;
		if (opensOf(renderers, kind) !== "nothing") setBuilding(at);
		else if (widgetId === undefined) addHere(at);
		else entry.calls.enter(widgetId);
	});
	return { entry, building, setBuilding, fresh, setFresh, open, place };
}

/** What Add widget opens: the panel where a host has components of its own, else the builder. */
function useAdd(
	board: Board,
	props: DashboardProps,
	{ open, place }: Pick<ReturnType<typeof useOpen>, "open" | "place">,
) {
	const { renderers } = useDashboards();
	const listed = props.addWidget !== undefined || offeredKinds(renderers).length > 0;
	/** The widget a new one goes under, while the panel is open. */
	const below = useRef<string | undefined>(undefined);
	const under = () => (below.current === undefined ? {} : { below: below.current });
	const add = useStable((kind?: string, at?: string) => {
		below.current = at;
		if (kind === undefined && listed) board.panels.openAdd();
		else open(kind === undefined ? under() : { kind, ...under() });
	});
	/** What the panel picked, or with none the builder's new chart. */
	const added = useStable((kind?: string, w?: number) => {
		board.panels.close();
		const how = { ...under(), ...(w === undefined ? {} : { w }) };
		open(kind === undefined ? how : { kind, ...how });
	});
	/** A widget the panel made itself. */
	const placed = useStable((made: MadeWidget) => {
		board.panels.close();
		place(made, below.current);
	});
	return { add, added, placed };
}

const stateOf = (board: Board, tile: string | undefined): EditorState => {
	const { edit, shown, panels } = board;
	return {
		ready: board.doc !== undefined,
		canEdit: board.canEdit,
		editing: edit.draft !== undefined,
		hasDraft: board.waiting,
		saving: savingOf(edit),
		error: edit.error,
		canUndo: edit.canUndo,
		canRedo: edit.canRedo,
		changes: edit.draft?.changes ?? NO_CHANGES,
		doc: edit.made ?? shown?.doc,
		tab: shown?.tab?.id,
		version: board.version,
		tile,
		previewing: board.preview.on,
		panel: panels.panel,
	};
};

const NO_CHANGES: EditorState["changes"] = [];

/**
 * Editing on the board: which tile or page is open, what Add widget does, and the same steps
 * for the page around the dashboard (`useDashboardEditor`).
 */
export function useEditing(board: Board, props: DashboardProps) {
	const { edit, panels, view, preview } = board;
	const opened = useOpen(board, props.inView);
	const { add, added, placed } = useAdd(board, props, opened);
	// Asked for before there is a draft, a widget opens once there is one.
	const [wanted, setWanted] = useState<() => void>();
	const editing = edit.draft !== undefined;
	useEffect(() => {
		if (wanted === undefined || !editing) return;
		setWanted(undefined);
		wanted();
	}, [wanted, editing]);
	const inDraft = (run: () => void) => {
		preview.set(false);
		if (editing) run();
		else {
			setWanted(() => run);
			// No draft to open it in: it is not opened later, when another edit makes one.
			const open = async () => {
				if (!(await edit.start())) setWanted(undefined);
			};
			void open();
		}
	};
	const now: EditorActions = {
		start: edit.start,
		apply: async (edits, { step } = {}) => {
			// With the draft open nothing is waited for, so a field typed in keeps its caret.
			const doc = edit.read() ?? ((await edit.start()) ? edit.read() : undefined);
			if (doc === undefined) return false;
			const commands = typeof edits === "function" ? edits(doc) : edits;
			if (commands.length === 0) return true;
			if (step === undefined) return edit.apply(commands);
			edit.type(commands, step);
			return true;
		},
		read: () => edit.read() ?? board.shown?.doc,
		undo: () => edit.undo(),
		redo: edit.redo,
		discard: edit.discard,
		review: panels.openReview,
		publish: async () => {
			if (edit.read() === undefined) return false;
			const published = await board.review.publishAsIs();
			if (!published) panels.openReview();
			return published;
		},
		history: panels.toggleHistory,
		steps: panels.openSteps,
		add: (kind) => {
			inDraft(() => {
				add(kind);
			});
		},
		edit: (widgetId) => {
			inDraft(() => {
				opened.open({ widgetId });
			});
		},
		preview: preview.set,
		setTab: view.setTab,
		closePanel: panels.close,
		refresh: board.refresh,
		retry: () => void edit.retryApply(),
		giveUp: edit.giveUp,
	};
	useSaysEditor(props.id, stateOf(board, opened.entry.active), now);
	return useMemo(() => ({ ...opened, add, added, placed }), [opened, add, added, placed]);
}
