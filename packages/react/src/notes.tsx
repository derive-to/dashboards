import type { Note } from "@derive-to/dashboards-core";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import useSWR from "swr";
import { useDashboards } from "./context";

// Notes on a dashboard's tiles (the server's notes plugin). Optional: with the provider's `notes`
// off, nothing here asks anything. On, a dashboard reads all its notes in one request, after its
// tiles start, and never holds a tile back for them: a tile draws, and its marks follow.

const NO_NOTES: readonly Note[] = [];

/** One dashboard's notes by widget id, and the dashboard they are of. */
type DashboardNotesValue = {
	dashboardId: string;
	byWidget: ReadonlyMap<string, readonly Note[]>;
	/** Whether the one read has answered: before it, no tile offers to add a note. */
	read: boolean;
};

/** None outside a dashboard or with notes off. */
const TileNotesContext = createContext<DashboardNotesValue | undefined>(undefined);

/**
 * The key a dashboard's notes are cached by: the dashboard alone. A host's context often carries
 * the viewer's filters, and notes are of the tiles, not of a view: a pick never reads them again.
 * Every write is still checked by the server under the context it is made in.
 */
export const notesKey = (dashboardId: string) => ["dd-notes", dashboardId] as const;

/** Reads one dashboard's notes once, when notes are on, and gives each tile its own. */
export function DashboardNotes(props: { dashboardId: string; children: ReactNode }) {
	const { client, notes } = useDashboards();
	const on = notes && client.listNotes !== undefined;
	const read = useSWR(on ? notesKey(props.dashboardId) : null, () =>
		client.listNotes?.(props.dashboardId),
	);
	const value = useMemo(() => {
		const map = new Map<string, Note[]>();
		for (const note of read.data?.notes ?? []) {
			const list = map.get(note.widgetId) ?? [];
			list.push(note);
			map.set(note.widgetId, list);
		}
		return { dashboardId: props.dashboardId, byWidget: map, read: read.data !== undefined };
	}, [read.data, props.dashboardId]);
	if (!on) return props.children;
	return (
		<TileNotesContext.Provider value={value}>
			{read.error === undefined ? null : <NotesFailed retry={() => void read.mutate()} />}
			{props.children}
		</TileNotesContext.Provider>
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
export function useNotesDashboard(): string | undefined {
	const all = useContext(TileNotesContext);
	return all?.read === true ? all.dashboardId : undefined;
}
