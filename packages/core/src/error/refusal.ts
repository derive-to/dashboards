import type { QueryRefusalCode } from "./codes";

/** Why an engine refused or failed a query. The codes are the oracle's, plus two of its own. */
export type EngineErrorCode = QueryRefusalCode | "PLAN_ASSERTION" | "NUMERIC_STORAGE";

/** Thrown by the engine. A host maps `code` to its response; the message names the value. */
export class EngineError extends Error {
	readonly code: EngineErrorCode;
	constructor(code: EngineErrorCode, message: string) {
		super(message);
		this.name = "EngineError";
		this.code = code;
	}
}
