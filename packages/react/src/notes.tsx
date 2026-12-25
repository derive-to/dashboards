import type { Note } from "@derive-to/dashboards-core";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import useSWR, { type KeyedMutator } from "swr";
import { useChanged } from "./changed";
import { useDashboards } from "./context";

// Notes on a dashboard's tiles (the server's notes plugin). Optional: with the provider's `notes`
// off, nothing here asks anything. On, a dashboard reads all its notes in one request, after its
// tiles start, and never holds a tile back for them: a tile draws, and its marks follow.

const NO_NOTES: readonly Note[] = [];

type NoteList = { notes: readonly Note[] } | undefined;

/** One dashboard's notes by widget id, and the dashboard they are of. */
type DashboardNotesValue = {
	dashboardId: string;
	byWidget: ReadonlyMap<string, readonly Note[]>;
	/** Whether the one read has answered: before it, no tile offers to add a note. */
	read: boolean;
	/** Changes the read the notes came from: a drill has a cache of its own, which no tile reads. */
	change: KeyedMutator<NoteList>;
};

/** None outside a dashboard or with notes off. */
const TileNotesContext = createContext<DashboardNotesValue | undefined>(undefined);

/** Tells a dashboard's notes its board has its document: the one read may start. */
const NotesStartContext = createContext<(() => void) | undefined>(undefined);

/**
 * Starts the notes read once `ready` holds (the board drew its tabs, so its tiles are asked): the
 * read never races the dashboard's own document for the server.
 */
export function useNotesStart(ready: boolean) {
	const start = useContext(NotesStartContext);
	useEffect(() => {
		if (ready) start?.();
	}, [ready, start]);
}

/**
 * The key a dashboard's notes are cached by: the dashboard alone. A host's context often carries
 * the viewer's filters, and notes are of the tiles, not of a view: a pick never reads them again.
 * Every write is still checked by the server under the context it is made in.
 */
const notesKey = (dashboardId: string) => ["dd-notes", dashboardId] as const;

/**
 * Reads one dashboard's notes once, when notes are on, and gives each tile its own. With
 * `afterBoard`, the read waits for the board under it to have its document (`useNotesStart`).
 */
export function DashboardNotes(props: {
	dashboardId: string;
	afterBoard?: boolean;
	/** A new key reads the notes again, as the board's tiles are asked again. */
	refreshKey?: string | number | undefined;
	children: ReactNode;
}) {
	const { client, notes } = useDashboards();
	const on = notes && client.listNotes !== undefined;
	const [started, setStarted] = useState(props.afterBoard !== true);
	const start = useMemo(
		() => () => {
			setStarted(true);
		},
		[],
	);
	const read = useSWR<NoteList>(on && started ? notesKey(props.dashboardId) : null, () =>
		client.listNotes?.(props.dashboardId),
	);
	useChanged(props.refreshKey, () => {
		void read.mutate();
	});
	const value = useMemo(() => {
		const map = new Map<string, Note[]>();
		for (const note of read.data?.notes ?? []) {
			const list = map.get(note.widgetId) ?? [];
			list.push(note);
			map.set(note.widgetId, list);
		}
		return {
			dashboardId: props.dashboardId,
			byWidget: map,
			read: read.data !== undefined,
			change: read.mutate,
		};
	}, [read.data, read.mutate, props.dashboardId]);
	if (!on) return props.children;
	return (
		<NotesStartContext.Provider value={start}>
			<TileNotesContext.Provider value={value}>
				{read.error === undefined ? null : <NotesFailed retry={() => void read.mutate()} />}
				{props.children}
			</TileNotesContext.Provider>
		</NotesStartContext.Provider>
	);
}

/** The one line a dashboard shows when its notes could not be read: pressing it reads again. */
function NotesFailed({ retry }: { retry: () => void }) {
	const { messages } = useDashboards();
	return (
		<div role="alert">
			<button type="button" className="dd-button dd-quiet dd-notes-failed" onClick={retry}>
				{messages.notesFailed}
			</button>
		</div>
	);
}

/**
 * The notes on one tile: a list, empty when it has none; undefined when notes are off, so a
 * renderer marks nothing (unusual points included) unless the host turned notes on.
 */
export function useTileNotes(widgetId: string): readonly Note[] | undefined {
	const all = useContext(TileNotesContext);
	return all === undefined ? undefined : (all.byWidget.get(widgetId) ?? NO_NOTES);
}

/** The dashboard whose notes are read here, once they are: what a note is written to. */
export function useNotesDashboard():
	| Pick<DashboardNotesValue, "dashboardId" | "change">
	| undefined {
	const all = useContext(TileNotesContext);
	return all?.read === true ? all : undefined;
}
