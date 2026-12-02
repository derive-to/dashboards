import { z } from "zod";
import { NOTE_MAX_LENGTH, type NoteAt } from "../notes/types";
import { strict } from "./strict";

// The request bodies of the notes plugin's endpoints.

const id = z.string().min(1).max(200);
const instant = z.iso.datetime({ offset: true, local: false });

const noteAtSchema: z.ZodType<NoteAt> = z.union([
	strict({
		point: strict({
			grain: z.enum(["hour", "day", "week", "month", "quarter", "year"]),
			bucket: z.string().min(1).max(64),
		}),
	}),
	strict({ range: strict({ from: instant, to: instant }) }).refine(
		(at) => Date.parse(at.range.from) < Date.parse(at.range.to),
		"A range ends after it starts.",
	),
	strict({ tile: z.literal(true) }),
]);

/** Every note of one dashboard. */
export const noteListSchema = strict({ dashboardId: id });

/**
 * A note written at a place on a tile: a new one, or the one already there replaced.
 * `expectedUpdatedAt`: the `updatedAt` of the note the writer saw, so a note someone else saved
 * since is never overwritten unseen; null: the writer saw none, so it is written only where there
 * is still none; left out, the note is written whatever is there.
 */
export const noteSaveSchema = strict({
	dashboardId: id,
	widgetId: id,
	at: noteAtSchema,
	text: z.string().trim().min(1).max(NOTE_MAX_LENGTH),
	expectedUpdatedAt: instant.nullable().exactOptional(),
});

/** The note at a place on a tile, taken away; with `expectedUpdatedAt`, only the note the writer saw. */
export const noteDeleteSchema = strict({
	dashboardId: id,
	widgetId: id,
	at: noteAtSchema,
	expectedUpdatedAt: instant.exactOptional(),
});
