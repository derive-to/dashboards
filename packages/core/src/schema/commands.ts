import { z } from "zod";
import type { Command, CommandBody } from "../document/types";
import type { Issue } from "../types/primitives";
import {
	controlSchema,
	lockEntrySchema,
	nameSchema,
	placeSchema,
	storedQuerySchema,
	widgetSchema,
} from "./document";

const commandId = nameSchema;

/**
 * A command from a client, checked at the boundary: each kind with exactly its fields, so an
 * unknown kind or key is refused with its path before any draft is touched.
 */
const command = z.discriminatedUnion("type", [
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
		id: nameSchema,
		widget: widgetSchema,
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
		display: z.record(z.string(), z.unknown()).exactOptional(),
	}),
	z.strictObject({
		commandId,
		type: z.literal("widget.move"),
		id: nameSchema,
		tab: nameSchema,
		at: placeSchema,
	}),
	z.strictObject({ commandId, type: z.literal("control.add"), control: controlSchema }),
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
		command.safeParse({ ...v, commandId: "body" }).success,
);

export type ParsedCommands = { ok: true; commands: Command[] } | { ok: false; issues: Issue[] };

/** Checks a batch of commands from a client: 1 to 100, each exactly one known kind. */
export function parseCommands(input: unknown): ParsedCommands {
	const result = z.array(command).min(1).max(100).safeParse(input);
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
