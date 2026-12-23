import { z } from "zod";
import { DESCRIPTION_MOST, TITLE_MOST } from "../document/layout";
import type { Command, CommandBody } from "../document/types";
import type { Issue } from "../types/primitives";
import {
	controlSchema,
	displaySchema,
	layoutItemSchema,
	lockEntrySchema,
	nameSchema,
	placeSchema,
	storedFilterSchema,
	storedQuerySchema,
	widgetSchema,
} from "./document";
import { withNullOpValues } from "./null-ops";
import { idSchema, range } from "./query";
import { key, map, pathOf, strict } from "./strict";

const commandId = nameSchema;

/**
 * A widget a client adds: at most 20 queries, and a title no longer than a title it could be
 * renamed to. Which queries it needs is its kind's to say (`widgetKindIssues`).
 */
export const newWidgetSchema = widgetSchema
	.refine((w) => w.title.length <= TITLE_MOST, {
		error: `A title has at most ${String(TITLE_MOST)} characters.`,
		path: ["title"],
	})
	.refine((w) => Object.keys(w.queries).length <= 20, {
		error: "A widget has at most 20 queries.",
		path: ["queries"],
	});

/** An edit to a record of someone else's, key by key: what it holds is its owner's to check. */
const recordEditSchema = strict({
	in: key.exactOptional(),
	set: map(z.unknown()).exactOptional(),
	remove: z.array(nameSchema).max(100).readonly().exactOptional(),
});

/** A control's id a client makes is one a URL and a class name can hold. */
const newControlSchema = controlSchema.refine((c) => idSchema.safeParse(c.id).success, {
	error: "A filter's id is 1 to 128 letters, digits, _ . : or -, and not a reserved name.",
	path: ["id"],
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
		options: recordEditSchema.exactOptional(),
		step: nameSchema.exactOptional(),
	}).refine((c) => c.display === undefined || c.options === undefined, {
		error: "Give display (all of it) or options (an edit to it), not both.",
		path: ["options"],
	}),
	strict({
		commandId,
		type: z.literal("widget.removeQuery"),
		id: nameSchema,
		name: nameSchema,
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
		type: z.literal("tab.arrange"),
		id: nameSchema,
		layout: z.array(layoutItemSchema).max(500).readonly(),
	}),
	strict({ commandId, type: z.literal("control.add"), control: newControlSchema }),
	strict({ commandId, type: z.literal("control.update"), control: controlSchema }),
	strict({
		commandId,
		type: z.literal("control.move"),
		id: nameSchema,
		to: z.int().min(0).max(100),
	}),
	strict({ commandId, type: z.literal("control.remove"), id: nameSchema }),
	strict({
		commandId,
		type: z.literal("scope.set"),
		bySource: map(storedFilterSchema.nullable()).exactOptional(),
		dateRange: range.nullable().exactOptional(),
		timezone: nameSchema.nullable().exactOptional(),
	}),
	strict({
		commandId,
		type: z.literal("ext.set"),
		app: key,
		v: z.number(),
		edit: recordEditSchema,
	}),
	strict({ commandId, type: z.literal("ext.remove"), app: nameSchema }),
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

export type ParsedCommands = { ok: true; commands: Command[] } | { ok: false; issues: Issue[] };

/** Checks a batch of commands from a client: 1 to 100, each exactly one known kind. */
export function parseCommands(input: unknown): ParsedCommands {
	const result = z.array(commandSchema).min(1).max(100).safeParse(withNullOpValues(input));
	if (result.success) return { ok: true, commands: result.data };
	return {
		ok: false,
		issues: result.error.issues.map((problem) => ({
			code: "DOCUMENT_INVALID",
			message: problem.message,
			path: pathOf(problem),
		})),
	};
}
