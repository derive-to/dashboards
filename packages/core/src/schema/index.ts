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
export { type ParsedCommands, parseCommands } from "./commands";
export { documentSchema, type ParsedDocument, parseDocument } from "./document";
export { type ParsedQuery, parseWireQuery, wireQuerySchema } from "./query";
export { decodeView, encodeView, picksSchema, type ViewState } from "./view";
