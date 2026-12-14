// Checking what comes from outside: queries and dashboard documents. Its own entry, so the
// schema library is loaded only by code that checks input.

export {
	DOCUMENT_UPGRADES,
	type Loaded,
	loadDocument,
	SPEC_VERSION,
	type Upgrade,
	VARIABLE_LEAF_GONE,
} from "../document/upgrade";
export { agentQuerySchema, mapQueryReferences } from "./agent-query";
export { type AnswerSchemas, answerSchemas, tileLineSchema } from "./answers";
export {
	commandSchema,
	type ParsedCommands,
	type ParsedWidget,
	parseCommands,
	parseWidget,
} from "./commands";
export { customReadSchemas, groupedReadSchema, recordsReadSchema } from "./custom";
export { documentSchema, type ParsedDocument, parseDocument, storedQuerySchema } from "./document";
export { drillStateSchema, drillViewSchema, pinnedSchema, selectionSchema } from "./drill";
export { decodeExplore } from "./explore";
export { noteDeleteSchema, noteListSchema, noteSaveSchema } from "./notes";
export { withNullOpValues } from "./null-ops";
export { dashOptionIssues, dashOptionsSchema, viewerSchema } from "./options";
export { picksSchema } from "./picks";
export { type ParsedQuery, parseWireQuery, wireQuerySchema } from "./query";
export { strict } from "./strict";
export { type JsonSchema, jsonSchema, toolSchemas } from "./tools";
export { decodeView } from "./view";
