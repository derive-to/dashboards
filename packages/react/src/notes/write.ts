import { type Note, noteKey } from "@derive-to/dashboards-core";
import { useSWRConfig } from "swr";
import type { NotePlace } from "../client";
import { useDashboards } from "../context";
import { notesKey, useNotesDashboard } from "../notes";

// Writing a note: the dashboard's one cached read changes at once, and only the note at that
// place is put back if the server refuses. A note someone else saved since the writer read it
// comes back as a conflict, and the cache then holds theirs.

type List = { notes: readonly Note[] } | undefined;

/** What a write came to: done, someone else's note in the way (null: they took it away), or a failure. */
export type WriteOutcome = { done: true } | { conflict: Note | null } | { failed: true };

/**
 * Writes at one place. `expectedUpdatedAt`: the note the writer saw (its `updatedAt`), or null
 * when they saw none; either way a note someone else wrote meanwhile comes back as a conflict.
 */
export type NoteWriter = {
	save: (
		place: NotePlace,
		text: string,
		expectedUpdatedAt?: string | null,
	) => Promise<WriteOutcome>;
	remove: (place: NotePlace, expectedUpdatedAt?: string) => Promise<WriteOutcome>;
};

/** The list with the note at a place replaced by `note`, or taken away when it is undefined. */
function withAt(list: List, place: NotePlace, note: Note | null | undefined): List {
	if (list === undefined) return list;
	const key = noteKey(place.widgetId, place.at);
	const rest = list.notes.filter((n) => noteKey(n.widgetId, n.at) !== key);
	return { notes: note === null || note === undefined ? rest : [...rest, note] };
}

const noteAt = (list: List, place: NotePlace) => {
	const key = noteKey(place.widgetId, place.at);
	return list?.notes.find((n) => noteKey(n.widgetId, n.at) === key);
};

/**
 * Writes notes of the dashboard read here; undefined where notes cannot be written (the client
 * has no `saveNote`, notes are off, or not read yet), so a viewer sees them and nothing more.
 */
export function useNoteWriter(): NoteWriter | undefined {
	const { client, contextKey } = useDashboards();
	const dashboardId = useNotesDashboard();
	const { mutate } = useSWRConfig();
	const saveNote = client.saveNote?.bind(client);
	const deleteNote = client.deleteNote?.bind(client);
	if (dashboardId === undefined || saveNote === undefined) return undefined;
	// The context this write began under: its result lands there, whatever is picked meanwhile.
	const key = notesKey(dashboardId, contextKey);
	const put = (place: NotePlace, note: Note | null | undefined) =>
		mutate<List>(key, (list) => withAt(list, place, note), { revalidate: false });
	/** Runs a write with its change shown at once, putting back what was there if it fails. */
	const optimistic = async (
		place: NotePlace,
		shown: Note | undefined,
		run: () => Promise<WriteOutcome>,
	): Promise<WriteOutcome> => {
		let before: Note | undefined;
		await mutate<List>(
			key,
			(list) => {
				before = noteAt(list, place);
				return withAt(list, place, shown);
			},
			{ revalidate: false },
		);
		try {
			return await run();
		} catch {
			await put(place, before);
			return { failed: true };
		}
	};
	return {
		save: (place, text, expectedUpdatedAt) =>
			optimistic(
				place,
				{
					id: noteKey(place.widgetId, place.at),
					dashboardId,
					...place,
					text,
					author: { id: "", kind: "user" },
					updatedAt: new Date().toISOString(),
				},
				async () => {
					const saved = await saveNote(dashboardId, {
						...place,
						text,
						...(expectedUpdatedAt === undefined ? {} : { expectedUpdatedAt }),
					});
					await put(place, "note" in saved ? saved.note : saved.conflict);
					return "note" in saved ? { done: true } : { conflict: saved.conflict };
				},
			),
		remove: (place, expectedUpdatedAt) =>
			optimistic(place, undefined, async () => {
				if (deleteNote === undefined) throw new Error("This client cannot delete notes.");
				const removed = await deleteNote(dashboardId, {
					...place,
					...(expectedUpdatedAt === undefined ? {} : { expectedUpdatedAt }),
				});
				if (!("conflict" in removed)) return { done: true };
				await put(place, removed.conflict);
				return { conflict: removed.conflict };
			}),
	};
}
