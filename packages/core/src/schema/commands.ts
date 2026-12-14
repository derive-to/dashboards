import { z } from "zod";
import { DESCRIPTION_MOST, TITLE_MOST } from "../document/layout";
import type { Command, CommandBody, Widget } from "../document/types";
import type { Issue } from "../types/primitives";
import {
	controlSchema,
	displaySchema,
	invalidDocument,
	lockEntrySchema,
	nameSchema,
	placeSchema,
	storedQuerySchema,
	widgetSchema,
} from "./document";
import { withNullOpValues } from "./null-ops";
import { idSchema } from "./query";
import { strict } from "./strict";

const commandId = nameSchema;

/**
 * A widget a client adds: it runs a query named "main", has at most 20 queries, and a title no
 * longer than a title it could be renamed to.
 */
const newWidgetSchema = widgetSchema
	.refine((w) => w.title.length <= TITLE_MOST, {
		error: `A title has at most ${String(TITLE_MOST)} characters.`,
		path: ["title"],
	})
	.refine((w) => "main" in w.queries, {
		error: 'A widget needs a query named "main"; its tile runs that one.',
		path: ["queries"],
	})
	.refine((w) => Object.keys(w.queries).length <= 20, {
		error: "A widget has at most 20 queries.",
		path: ["queries"],
	});

/**
 * A command from a client, checked at the boundary: each kind with exactly its fields, so an
 * unknown kind or key is refused with its path before any draft is touched.
 */
export const commandSchema = z.discriminatedUnion("type", [
	strict({
		commandId,
		type: z.literal("meta.set"),
		title: z.string().max(TITLE_MOST).exactOptional(),
		description: z.string().max(5000).exactOptional(),
	}),
	strict({
		commandId,
		type: z.literal("widget.add"),
		tab: nameSchema,
		id: idSchema,
		widget: newWidgetSchema,
		at: placeSchema,
	}),
	strict({ commandId, type: z.literal("widget.remove"), id: nameSchema }),
	strict({
		commandId,
		type: z.literal("widget.setQuery"),
		id: nameSchema,
		name: nameSchema,
		query: storedQuerySchema,
	}),
	strict({
		commandId,
		type: z.literal("widget.update"),
		id: nameSchema,
		title: z.string().max(TITLE_MOST).exactOptional(),
		description: z.string().max(DESCRIPTION_MOST).exactOptional(),
		kind: nameSchema.exactOptional(),
		display: displaySchema.exactOptional(),
	}),
	strict({
		commandId,
		type: z.literal("widget.move"),
		id: nameSchema,
		tab: nameSchema,
		at: placeSchema,
	}),
	strict({
		commandId,
		type: z.literal("tab.add"),
		id: idSchema,
		title: z.string().max(TITLE_MOST),
		at: z.int().min(0).max(100).exactOptional(),
	}),
	strict({
		commandId,
		type: z.literal("tab.update"),
		id: nameSchema,
		title: z.string().max(TITLE_MOST),
	}),
	strict({
		commandId,
		type: z.literal("tab.move"),
		id: nameSchema,
		to: z.int().min(0).max(100),
	}),
	strict({ commandId, type: z.literal("tab.remove"), id: nameSchema }),
	strict({
		commandId,
		type: z.literal("control.add"),
		control: controlSchema.refine((c) => idSchema.safeParse(c.id).success, {
			error: "A filter's id is 1 to 128 letters, digits, _ . : or -, and not a reserved name.",
			path: ["id"],
		}),
	}),
	strict({ commandId, type: z.literal("control.remove"), id: nameSchema }),
	strict({ commandId, type: z.literal("lock.set"), entry: lockEntrySchema }),
	strict({ commandId, type: z.literal("lock.remove"), id: nameSchema }),
]) satisfies z.ZodType<Command>;

/** A command's body without its id, as an answer carries one back (an undone edit, a refused one). */
export const commandBodySchema = z.custom<CommandBody>(
	(v) =>
		typeof v === "object" &&
		v !== null &&
		!("commandId" in v) &&
		commandSchema.safeParse({ ...v, commandId: "body" }).success,
);

export type ParsedWidget = { ok: true; widget: Widget } | { ok: false; issues: Issue[] };

/** Check a standalone widget against the same rules as `widget.add`. */
export function parseWidget(input: unknown): ParsedWidget {
	const result = newWidgetSchema.safeParse(withNullOpValues(input));
	return result.success ? { ok: true, widget: result.data } : invalidDocument(result.error);
}

export type ParsedCommands = { ok: true; commands: Command[] } | { ok: false; issues: Issue[] };

/** Checks a batch of commands from a client: 1 to 100, each exactly one known kind. */
export function parseCommands(input: unknown): ParsedCommands {
	const result = z.array(commandSchema).min(1).max(100).safeParse(withNullOpValues(input));
	if (result.success) return { ok: true, commands: result.data };
	return invalidDocument(result.error);
}
