export type RawError<Code extends string = string> = { code: Code; message: string };

/**
 * Declares error codes. Each key becomes its own `code`, so a host can match on
 * `error.code` and the type checker knows the full set.
 */
export function defineErrorCodes<const T extends Record<string, string>>(
	codes: T,
): { [K in keyof T & string]: RawError<K> } {
	const entries = Object.entries(codes).map(([code, message]) => [code, { code, message }]);
	// Object.fromEntries cannot carry a mapped type; the entries above build exactly that shape.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	return Object.fromEntries(entries) as { [K in keyof T & string]: RawError<K> };
}

export const BASE_ERROR_CODES = defineErrorCodes({
	MODEL_INVALID: "The model is not valid.",
	QUERY_INVALID: "The query is not valid.",
	QUERY_REFERENCE: "The query refers to an entry that does not exist.",
	TENANT_MISSING: "The request has no value for a tenant key.",
	VIEWER_REQUIRED: "This query needs a signed-in viewer.",
	FORBIDDEN: "You do not have access to this.",
	PLAN_ASSERTION: "The query plan is missing a required tenant, policy or lock filter.",
	LOCK_NOT_APPLICABLE: "A lock on this dashboard cannot be applied to this tile.",
	NUMERIC_STORAGE: "A column declared as an exact number holds a value that is not one.",
	VERSION_CONFLICT: "The dashboard changed since this draft was started.",
	DRAFT_CONFLICT: "The draft changed during publish.",
	DRAFT_CLOSED: "The draft was published or discarded. Start a new edit.",
	DUPLICATE_COMMAND_ID: "A command id was reused with different contents.",
	MERGE_STALE: "The dashboard or the draft changed since this merge was computed.",
	PLUGIN_REQUIRED: "This dashboard uses a plugin that is not installed on this server.",
	RETRYABLE: "The request could not complete. Try again.",
});
