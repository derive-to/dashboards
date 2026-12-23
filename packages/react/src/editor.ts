import type { Change, CommandBody, Doc } from "@derive-to/dashboards-core";
import {
	createContext,
	createElement,
	type ReactNode,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";

// A dashboard's editing for the page around it: a header of the host's own, a menu, an agent.
// Its actions are the same functions for as long as the page lives, and each part of its state
// is read on its own, so a header that shows whether edits are saved is not drawn again for
// every letter typed in a tile.

/** Whether the server has every edit: "waiting" for the network, "asking" what to do with one (two edits of one thing, or a draft closed elsewhere). */
export type Saving = "saved" | "saving" | "waiting" | "asking";

export type EditorState = {
	/** The dashboard is on the page and its document read. */
	ready: boolean;
	canEdit: boolean;
	editing: boolean;
	/** The viewer left a draft open earlier. */
	hasDraft: boolean;
	saving: Saving;
	/** Why the last edit was refused. */
	error: string | undefined;
	canUndo: boolean;
	canRedo: boolean;
	changes: readonly Change[];
	/** What is on the page: the draft while editing. */
	doc: Doc | undefined;
	tab: string | undefined;
	/** The version last published; 0 before the first. */
	version: number;
	/** The tile being edited in place. */
	tile: string | undefined;
	/** The draft shown as its readers will see it. */
	previewing: boolean;
	panel: "review" | "history" | "add" | "steps" | "filters" | undefined;
};

/** Commands, or what makes them of a dashboard's document. */
export type Edits = readonly CommandBody[] | ((doc: Doc) => readonly CommandBody[]);

export type EditorActions = {
	/** Opens the viewer's draft, where they may edit. */
	start: () => Promise<boolean>;
	/**
	 * Changes the draft, opened where there is none, by commands: the same ones an agent sends, and
	 * one step of Undo. Give a function to make them of the draft as it is by then. `step` names a
	 * run of typing: its edits are drawn at once and sent when it pauses. Resolves to whether they
	 * were saved.
	 */
	apply: (edits: Edits, how?: { step?: string }) => Promise<boolean>;
	/** The dashboard as it is this moment, with edits made that are not drawn yet. */
	read: () => Doc | undefined;
	undo: () => Promise<boolean>;
	redo: () => Promise<boolean>;
	discard: () => Promise<boolean>;
	/** Opens the review, which publishes. */
	review: () => void;
	/**
	 * Publishes the draft, for an agent or a host's own Save. Where the review holds something for a
	 * person (someone else published, a change no longer applies, nothing changed) it opens
	 * instead, and this resolves to false.
	 */
	publish: () => Promise<boolean>;
	history: () => void;
	steps: () => void;
	/** Opens what adds a widget: the panel, or the page a kind is made on. */
	add: (kind?: string) => void;
	/** Edits a widget where its kind is edited: its page, or its tile. */
	edit: (widgetId: string) => void;
	/** Shows the draft as its readers will see it, or goes back to editing. */
	preview: (on: boolean) => void;
	setTab: (tab: string) => void;
	closePanel: () => void;
	/** Reads the dashboard again: a host's own part of the page changed it. */
	refresh: () => void;
	/** Sends an edit again whose answer never came, or keeps this one of two. */
	retry: () => void;
	/** Keeps the other of two edits of one thing. */
	giveUp: () => void;
};

const NONE: EditorState = {
	ready: false,
	canEdit: false,
	editing: false,
	hasDraft: false,
	saving: "saved",
	error: undefined,
	canUndo: false,
	canRedo: false,
	changes: [],
	doc: undefined,
	tab: undefined,
	version: 0,
	tile: undefined,
	previewing: false,
	panel: undefined,
};

type Store = {
	state: EditorState;
	actions: EditorActions | undefined;
	listeners: Set<() => void>;
};

/** The dashboards on a provider's page, by id: each says here what its editing is at. */
export type Editors = (dashboardId: string) => Store;

function createEditors(): Editors {
	const stores = new Map<string, Store>();
	return (id) => {
		const store = stores.get(id) ?? { state: NONE, actions: undefined, listeners: new Set() };
		stores.set(id, store);
		return store;
	};
}

export const EditorsContext = createContext<Editors>(createEditors());

const SharedContext = createContext<Editors | undefined>(undefined);

/**
 * Lets a page read and drive the editing of the dashboards on it from outside their provider: a
 * page whose own filters make the provider's `context`, and so are drawn above it. Without it
 * `useDashboardEditor` works under the provider alone.
 */
export function DashboardEditors({ children }: { children?: ReactNode }) {
	const [editors] = useState(createEditors);
	return createElement(
		SharedContext.Provider,
		{ value: editors },
		createElement(EditorsContext.Provider, { value: editors }, children),
	);
}

/** The editors a provider's dashboards speak through: the page's where it shares them, else its own. */
export function useProviderEditors(): Editors {
	const [own] = useState(createEditors);
	return useContext(SharedContext) ?? own;
}

const sameState = (a: EditorState, b: EditorState) =>
	Object.entries(a).every(([key, value]) => Object.is(value, Reflect.get(b, key)));

function tell(store: Store, state: EditorState) {
	if (sameState(store.state, state)) return;
	store.state = state;
	for (const listener of store.listeners) listener();
}

// The server draws no editing, and its layout effects would only warn.
const useAfterDraw = typeof document === "undefined" ? useEffect : useLayoutEffect;

/** Says what a dashboard's editing is at and what acts on it, for as long as it is on the page. */
export function useSaysEditor(id: string, state: EditorState, actions: EditorActions) {
	const store = useContext(EditorsContext)(id);
	useAfterDraw(() => {
		store.actions = actions;
		tell(store, state);
	});
	useAfterDraw(
		() => () => {
			store.actions = undefined;
			tell(store, NONE);
		},
		[store],
	);
}

const refused = () => Promise.resolve(false);

/** The actions of whichever board is on the page now; none does anything before there is one. */
function steady(store: Store): EditorActions {
	const now = () => store.actions;
	return {
		start: () => now()?.start() ?? refused(),
		apply: (edits, how) => now()?.apply(edits, how) ?? refused(),
		read: () => now()?.read(),
		undo: () => now()?.undo() ?? refused(),
		redo: () => now()?.redo() ?? refused(),
		discard: () => now()?.discard() ?? refused(),
		review: () => now()?.review(),
		publish: () => now()?.publish() ?? refused(),
		history: () => now()?.history(),
		steps: () => now()?.steps(),
		add: (kind) => now()?.add(kind),
		edit: (widgetId) => now()?.edit(widgetId),
		preview: (on) => now()?.preview(on),
		setTab: (tab) => now()?.setTab(tab),
		closePanel: () => now()?.closePanel(),
		refresh: () => now()?.refresh(),
		retry: () => now()?.retry(),
		giveUp: () => now()?.giveUp(),
	};
}

/**
 * Edits the dashboard with this id from anywhere under the provider that draws it. Alone it
 * gives the actions, the same ones on every draw; with `pick` it gives one part of the state and
 * draws again only when that part changes:
 *
 *     const { undo } = useDashboardEditor(id);
 *     const saving = useDashboardEditor(id, (editor) => editor.saving);
 */
export function useDashboardEditor(id: string): EditorActions;
export function useDashboardEditor<Part>(id: string, pick: (state: EditorState) => Part): Part;
export function useDashboardEditor<Part>(id: string, pick?: (state: EditorState) => Part) {
	const store = useContext(EditorsContext)(id);
	const actions = useMemo(() => steady(store), [store]);
	const last = useRef<{ of: EditorState; part: Part | undefined } | undefined>(undefined);
	const read = (of: EditorState) => {
		// A pick that makes a new value each time is asked once for each state.
		if (last.current?.of !== of) last.current = { of, part: pick?.(of) };
		return last.current.part;
	};
	const subscribe = useMemo(
		() => (listener: () => void) => {
			store.listeners.add(listener);
			return () => {
				store.listeners.delete(listener);
			};
		},
		[store],
	);
	const part = useSyncExternalStore(
		subscribe,
		() => read(store.state),
		() => read(NONE),
	);
	return pick === undefined ? actions : part;
}
