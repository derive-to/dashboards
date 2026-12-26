import {
	BASE_ERROR_CODES,
	createDashEndpoint,
	type DashPlugin,
	type EndpointAccess,
	type Note,
	type NoteAuthor,
	type Principal,
	principalTenant,
	type Verb,
} from "@derive-to/dashboards-core";
import {
	noteDeleteSchema,
	noteListSchema,
	noteSaveSchema,
} from "@derive-to/dashboards-core/schema";
import { z } from "zod";
import { parseWith } from "../body";

type NoteList = ReturnType<typeof noteListSchema.parse>;
type NoteSave = ReturnType<typeof noteSaveSchema.parse>;
type NoteDelete = ReturnType<typeof noteDeleteSchema.parse>;

import { HttpError } from "../http";
import type { NoteScope, NoteStore } from "./store";

export type NotesOptions = {
	/** Where notes live: a table the host already has, or `memoryNotes()` to try them. */
	store: NoteStore;
	/**
	 * What a caller needs on the dashboard to write or remove a note. Default `view`: anyone who
	 * can see a dashboard can say something about it. `edit` keeps notes to its editors.
	 */
	write?: Verb;
};

/** A note's author: the signed-in person, or the agent acting for one. */
function authorOf(principal: Principal | null): NoteAuthor {
	if (principal?.channel !== "user") throw new HttpError(401, "UNAUTHORIZED", "Sign in first.");
	const { viewer } = principal;
	return viewer.agent === undefined
		? { id: viewer.id, kind: "user" }
		: { id: viewer.id, kind: "agent", for: viewer.agent.for };
}

const scopeOf = (principal: Principal | null, dashboardId: string): NoteScope => ({
	tenant: principal === null ? {} : principalTenant(principal),
	dashboardId,
});

/** Who may call: the viewer must have `verb` on the dashboard the body names. */
/** The part of every notes body that names its dashboard. */
const onBoard = z.object({ dashboardId: z.string() });

const onDashboard = (verb: Verb): EndpointAccess => ({
	kind: "can",
	verb,
	// The handler checks access after `parse`, so the body is the parsed one, which names it.
	resource: (body) => ({ kind: "dashboard", id: onBoard.parse(body).dashboardId }),
});

/**
 * Notes on dashboard tiles: words a person or an agent pins to a point, a span of time or a
 * whole tile, kept outside the dashboard's versions. Optional: a host without this plugin has no
 * notes endpoint, store or request. A note shows to everyone who can view its dashboard.
 *
 * `/notes/list` reads every note of a dashboard in one call; `/notes/save` writes one (refused
 * with NOTE_CONFLICT when it changed since the writer read it, given `expectedUpdatedAt`);
 * `/notes/delete` takes one away and answers it, so a client can offer Undo.
 */
export function notes(options: NotesOptions) {
	const { store, write = "view" } = options;
	return {
		// Its own name, not any string: that is what tells it from a host's plugin beside it.
		id: "notes" as const,
		version: "1",
		endpoints: {
			listNotes: createDashEndpoint("/notes/list", {
				method: "POST",
				access: onDashboard("view"),
				beside: (dashboardId) => ({ dashboardId }),
				parse: (input): NoteList => parseWith(noteListSchema, input),
				handler: async ({ body, principal }): Promise<{ notes: readonly Note[] }> => ({
					notes: await store.list(scopeOf(principal, body.dashboardId)),
				}),
			}),
			saveNote: createDashEndpoint("/notes/save", {
				method: "POST",
				access: onDashboard(write),
				parse: (input): NoteSave => parseWith(noteSaveSchema, input),
				handler: async ({ body, principal }): Promise<{ note: Note }> => {
					const { dashboardId, expectedUpdatedAt, ...note } = body;
					const saved = await store.save(
						scopeOf(principal, dashboardId),
						{ ...note, author: authorOf(principal) },
						expectedUpdatedAt,
					);
					if ("conflict" in saved)
						throw new HttpError(409, "NOTE_CONFLICT", BASE_ERROR_CODES.NOTE_CONFLICT.message);
					return { note: saved };
				},
			}),
			deleteNote: createDashEndpoint("/notes/delete", {
				method: "POST",
				access: onDashboard(write),
				parse: (input): NoteDelete => parseWith(noteDeleteSchema, input),
				handler: async ({ body, principal }): Promise<{ removed: Note | null }> => {
					const { dashboardId, widgetId, at, expectedUpdatedAt } = body;
					const removed = await store.remove(
						scopeOf(principal, dashboardId),
						widgetId,
						at,
						expectedUpdatedAt,
					);
					if (removed !== null && "conflict" in removed)
						throw new HttpError(409, "NOTE_CONFLICT", BASE_ERROR_CODES.NOTE_CONFLICT.message);
					return { removed };
				},
			}),
		},
	} satisfies DashPlugin;
}
