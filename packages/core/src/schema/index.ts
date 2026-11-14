// Checking what comes from outside: queries and dashboard documents. Its own entry, so the
// schema library is loaded only by code that checks input.

export {
	DOCUMENT_UPGRADES,
	type Loaded,
	loadDocument,
	SPEC_VERSION,
	type Upgrade,
} from "../document/upgrade";
export { type AnswerSchemas, answerSchemas, tileLineSchema } from "./answers";
export { commandSchema, type ParsedCommands, parseCommands } from "./commands";
export { customReadSchemas, groupedReadSchema, recordsReadSchema } from "./custom";
export { documentSchema, type ParsedDocument, parseDocument } from "./document";
export { drillSchema, drillStateSchema, drillViewSchema } from "./drill";
export { type ParsedQuery, parseWireQuery, wireQuerySchema } from "./query";
export { type JsonSchema, jsonSchema, toolSchemas } from "./tools";
export { decodeDrill, decodeView, picksSchema } from "./view";
