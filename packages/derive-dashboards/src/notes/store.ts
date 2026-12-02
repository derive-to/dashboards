import { type Note, type NoteAt, type NoteAuthor, noteKey } from "@derive-to/dashboards-core";

/** Whose notes: one tenant's, of one dashboard. */
export type NoteScope = { tenant: Readonly<Record<string, string>>; dashboardId: string };

/** A note as it is written: everything but what the store gives it (its id and time). */
export type NoteWrite = { widgetId: string; at: NoteAt; text: string; author: NoteAuthor };

/** A write refused because the note changed since the writer read it: the note as it is now. */
export type NoteConflict = { conflict: Note | null };

/**
 * Where notes live. One note per tile and place (`noteKey`): saving at a place that has one
 * replaces it. Every call is scoped to one tenant's dashboard; a store never reads across tenants.
 * The host can keep notes in a table it already has; `memoryNotes` is the reference.
 */
export interface NoteStore {
	list(scope: NoteScope): Promise<readonly Note[]>;
	/**
	 * Writes the note at its place. With `expectedUpdatedAt`, only when the note there was saved
	 * at that time (none there: refused too); otherwise a conflict with the note as it is.
	 */
	save(scope: NoteScope, note: NoteWrite, expectedUpdatedAt?: string): Promise<Note | NoteConflict>;
	/** Takes away the note at a place, and answers it, so a caller can put it back; null for none. */
	remove(scope: NoteScope, widgetId: string, at: NoteAt): Promise<Note | null>;
}

const scopeKey = (scope: NoteScope) =>
	JSON.stringify([
		Object.entries(scope.tenant).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
		scope.dashboardId,
	]);

/**
 * Notes in this process's memory: for tests, samples and a host trying notes out. `now` and
 * `newId` are the store's clock and ids, which a test pins.
 */
export function memoryNotes(options: { now?: () => Date; newId?: () => string } = {}): NoteStore {
	const now = options.now ?? (() => new Date());
	const newId = options.newId ?? (() => crypto.randomUUID());
	const byScope = new Map<string, Map<string, Note>>();
	const notesOf = (scope: NoteScope) => {
		const key = scopeKey(scope);
		const found = byScope.get(key) ?? new Map<string, Note>();
		byScope.set(key, found);
		return found;
	};
	return {
		list: (scope) => Promise.resolve([...notesOf(scope).values()]),
		save: (scope, note, expected) => {
			const notes = notesOf(scope);
			const key = noteKey(note.widgetId, note.at);
			const there = notes.get(key);
			if (expected !== undefined && there?.updatedAt !== expected)
				return Promise.resolve({ conflict: there ?? null });
			const saved: Note = {
				...note,
				id: there?.id ?? newId(),
				dashboardId: scope.dashboardId,
				updatedAt: now().toISOString(),
			};
			notes.set(key, saved);
			return Promise.resolve(saved);
		},
		remove: (scope, widgetId, at) => {
			const notes = notesOf(scope);
			const key = noteKey(widgetId, at);
			const there = notes.get(key) ?? null;
			notes.delete(key);
			return Promise.resolve(there);
		},
	};
}
