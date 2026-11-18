// Checking what comes from outside: queries and dashboard documents. Its own entry, so the
// schema library is loaded only by code that checks input.

export {
	DOCUMENT_UPGRADES,
	type Loaded,
	loadDocument,
	SPEC_VERSION,
	type Upgrade,
} from "../document/upgrade";
export { positional } from "./aliases";
export { type AnswerSchemas, answerSchemas, tileLineSchema } from "./answers";
export { commandSchema, type ParsedCommands, parseCommands } from "./commands";
export { customReadSchemas, groupedReadSchema, recordsReadSchema } from "./custom";
export { documentSchema, type ParsedDocument, parseDocument } from "./document";
export { drillStateSchema, drillViewSchema, pinnedSchema, selectionSchema } from "./drill";
export { withNullOpValues } from "./null-ops";
export { picksSchema } from "./picks";
export { type ParsedQuery, parseWireQuery, wireQuerySchema, wireQueryShape } from "./query";
export { type JsonSchema, jsonSchema, toolSchemas } from "./tools";
export { decodeView } from "./view";
