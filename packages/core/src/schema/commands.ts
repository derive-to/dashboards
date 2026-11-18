import { z } from "zod";
import type { Command, CommandBody } from "../document/types";
import type { Issue } from "../types/primitives";
import {
	controlSchema,
	displaySchema,
	lockEntrySchema,
	nameSchema,
	placeSchema,
	storedQuerySchema,
	widgetSchema,
} from "./document";
import { withNullOpValues } from "./null-ops";
import { idSchema } from "./query";

const commandId = nameSchema;

/** A widget a client adds: it runs a query named "main", and has at most 20 queries. */
const newWidget = widgetSchema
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
	z.strictObject({
		commandId,
		type: z.literal("meta.set"),
		title: z.string().max(500).exactOptional(),
		description: z.string().max(5000).exactOptional(),
	}),
	z.strictObject({
		commandId,
		type: z.literal("widget.add"),
		tab: nameSchema,
		id: idSchema,
		widget: newWidget,
		at: placeSchema,
	}),
	z.strictObject({ commandId, type: z.literal("widget.remove"), id: nameSchema }),
	z.strictObject({
		commandId,
		type: z.literal("widget.setQuery"),
		id: nameSchema,
		name: nameSchema,
		query: storedQuerySchema,
	}),
	z.strictObject({
		commandId,
		type: z.literal("widget.update"),
		id: nameSchema,
		title: z.string().max(500).exactOptional(),
		kind: nameSchema.exactOptional(),
		display: displaySchema.exactOptional(),
	}),
	z.strictObject({
		commandId,
		type: z.literal("widget.move"),
		id: nameSchema,
		tab: nameSchema,
		at: placeSchema,
	}),
	z.strictObject({
		commandId,
		type: z.literal("tab.add"),
		id: idSchema,
		title: z.string().max(500),
		at: z.int().min(0).max(100).exactOptional(),
	}),
	z.strictObject({
		commandId,
		type: z.literal("tab.update"),
		id: nameSchema,
		title: z.string().max(500),
	}),
	z.strictObject({
		commandId,
		type: z.literal("tab.move"),
		id: nameSchema,
		to: z.int().min(0).max(100),
	}),
	z.strictObject({ commandId, type: z.literal("tab.remove"), id: nameSchema }),
	z.strictObject({
		commandId,
		type: z.literal("control.add"),
		control: controlSchema.refine((c) => idSchema.safeParse(c.id).success, {
			error: "A filter's id is 1 to 128 letters, digits, _ . : or -, and not a reserved name.",
			path: ["id"],
		}),
	}),
	z.strictObject({ commandId, type: z.literal("control.remove"), id: nameSchema }),
	z.strictObject({ commandId, type: z.literal("lock.set"), entry: lockEntrySchema }),
	z.strictObject({ commandId, type: z.literal("lock.remove"), id: nameSchema }),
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
			path: problem.path.map((key) => (typeof key === "number" ? key : String(key))),
		})),
	};
}
