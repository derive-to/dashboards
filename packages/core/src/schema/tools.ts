import { z } from "zod";
import { PLACES_MOST } from "../document/columns";
import { DISPLAY_HELP, DISPLAY_OPTIONS } from "../document/display";
import { commandSchema } from "./commands";
import { picksSchema } from "./picks";
import { wireQuerySchema } from "./query";

/** A JSON Schema, as an agent's tool definition or a form library takes it. */
export type JsonSchema = Record<string, unknown>;

/**
 * The shapes an agent sends, as JSON Schema (draft 2020-12), from the same Zod schemas the
 * server checks with: one edit command, a free query, and a viewer's filter picks. An agent
 * framework turns them into tool definitions, so a model writes requests the server accepts.
 * A rule JSON Schema cannot say (a range end must be a real date) is left to the server,
 * which still checks it and says why.
 */
export function toolSchemas(): {
	command: JsonSchema;
	query: JsonSchema;
	picks: JsonSchema;
	/** The display options of each kind of widget the library draws, by kind. */
	display: Record<string, JsonSchema>;
} {
	return {
		command: described(jsonSchema(commandSchema)),
		query: jsonSchema(wireQuerySchema),
		picks: jsonSchema(picksSchema),
		display: Object.fromEntries(
			Object.entries(DISPLAY_OPTIONS).map(([kind, options]) => [kind, optionsSchema(options)]),
		),
	};
}

/** What each type of display option is, as JSON Schema. */
const OPTION_TYPES: Record<string, JsonSchema> = {
	boolean: { type: "boolean" },
	text: { type: "string" },
	zone: { type: "string" },
	link: { type: "string", pattern: "^/(?![/\\\\])" },
	places: { type: "integer", minimum: 0, maximum: PLACES_MOST },
	texts: { type: "array", items: { type: "string" } },
	comparisons: {
		type: "object",
		additionalProperties: {
			type: "array",
			minItems: 1,
			maxItems: 2,
			uniqueItems: true,
			items: { type: "string", pattern: "\\S" },
		},
	},
	colors: { type: "object", additionalProperties: { type: "string" } },
};

/** A kind's display options as JSON Schema: each option typed and described, any other left open. */
function optionsSchema(options: Readonly<Record<string, string>>): JsonSchema {
	const properties = Object.fromEntries(
		Object.entries(options).map(([name, type]) => [
			name,
			{ ...OPTION_TYPES[type], description: DISPLAY_HELP[name] },
		]),
	);
	return { type: "object", properties, additionalProperties: true };
}

/** A Zod schema as JSON Schema, as an agent sends it (the input side). */
export function jsonSchema(schema: z.ZodType): JsonSchema {
	return { ...z.toJSONSchema(schema, { unrepresentable: "any", io: "input" }) };
}

/** What each command does, for the model reading the tool definition. */
const COMMAND_HELP: Record<string, string> = {
	"meta.set": "Rename the dashboard or change its description.",
	"widget.add":
		'Add a widget to a tab at a place (x, y, w, h on a 12-column grid). Every built-in kind needs a query named "main". A query may leave out its kind and every id (an entry is then m1, d1, c1 by position), and give filters as a list of conditions.',
	"widget.remove": "Remove a widget from the dashboard.",
	"widget.setQuery":
		"Replace one of a widget's named queries. The query may leave out its kind and ids, as in widget.add.",
	"widget.update":
		"Change a widget's title, description, chart kind or display options: options sets and removes single ones and leaves the rest, display replaces them all.",
	"widget.removeQuery": "Take an optional named query off a widget.",
	"widget.move":
		"Move or resize a widget, on its tab or onto another; what it lands on moves down.",
	"tab.add": "Add an empty tab, at a position (the end by default).",
	"tab.update": "Rename a tab.",
	"tab.move": "Move a tab to a position, counting from 0.",
	"tab.remove": "Remove a tab and the widgets on it. The last tab cannot be removed.",
	"control.add": "Add a filter control viewers set, on a field of the model.",
	"tab.arrange":
		"Set where a tab's widgets sit, all at once; a widget not named keeps its place where it can.",
	"control.update": "Change a filter control, found by its id.",
	"control.move": "Move a filter control to a position, counting from 0.",
	"control.remove": "Remove a filter control.",
	"scope.set":
		"Set the dashboard's own filter for each source named, its dates or its time zone; null takes one out.",
	"ext.set": "Edit an app's own data on the dashboard, key by key.",
	"ext.remove": "Remove an app's own data from the dashboard.",
	"lock.set": "Add or replace a lock entry: a filter every viewer gets. Needs manage.",
	"lock.remove": "Remove a lock entry. Needs manage.",
};

/** The command schema with each kind described, found by its `type` constant. */
function described(schema: JsonSchema): JsonSchema {
	const kinds = schema["oneOf"] ?? schema["anyOf"];
	if (!Array.isArray(kinds)) return schema;
	const withHelp = kinds.map((kind: unknown) => {
		if (typeof kind !== "object" || kind === null) return kind;
		const type = JSON.stringify(kind).match(/"type":\{"type":"string","const":"([^"]+)"\}/u)?.[1];
		const help = type === undefined ? undefined : COMMAND_HELP[type];
		return help === undefined ? kind : { ...kind, description: help };
	});
	return { ...schema, ...("oneOf" in schema ? { oneOf: withHelp } : { anyOf: withHelp }) };
}
