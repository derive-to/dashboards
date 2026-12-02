import type { QueryRefusalCode } from "./codes";

/** Why an engine refused or failed a query. The codes are the oracle's, plus three of its own. */
export type EngineErrorCode =
	| QueryRefusalCode
	| "PLAN_ASSERTION"
	| "NUMERIC_STORAGE"
	| "ANSWER_INVALID";

/** Thrown by the engine. A host maps `code` to its response; the message names the value. */
export class EngineError extends Error {
	readonly code: EngineErrorCode;
	constructor(code: EngineErrorCode, message: string, options?: ErrorOptions) {
		super(message, options);
		this.name = "EngineError";
		this.code = code;
	}
}

/**
 * A value a host's custom source or its database driver answered that breaks the contract: a
 * bug in the host, not a refusal, named by the column it came in.
 */
export const answerInvalid = (column: string, message: string): EngineError =>
	new EngineError("ANSWER_INVALID", `Column "${column}": ${message}`);
