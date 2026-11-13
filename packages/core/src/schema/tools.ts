import { z } from "zod";
import { commandSchema } from "./commands";
import { wireQuerySchema } from "./query";
import { picksSchema } from "./view";

/** A JSON Schema, as an agent's tool definition or a form library takes it. */
export type JsonSchema = Record<string, unknown>;

/**
 * The shapes an agent sends, as JSON Schema (draft 2020-12), from the same Zod schemas the
 * server checks with: one edit command, a free query, and a viewer's filter picks. An agent
 * framework turns them into tool definitions, so a model writes requests the server accepts.
 * A rule JSON Schema cannot say (a range end must be a real date) is left to the server,
 * which still checks it and says why.
 */
export function toolSchemas(): { command: JsonSchema; query: JsonSchema; picks: JsonSchema } {
	const json = (schema: z.ZodType): JsonSchema => ({
		...z.toJSONSchema(schema, { unrepresentable: "any", io: "input" }),
	});
	return { command: json(commandSchema), query: json(wireQuerySchema), picks: json(picksSchema) };
}
