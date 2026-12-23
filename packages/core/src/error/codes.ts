// The one registry of error codes. Every code the core raises is a key here, with what
// causes it; the type checker refuses any other code, and docs/errors.md is generated from
// this file. Keep it free of imports so the generator can load it directly.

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

/** Returned by `validateModel` and thrown by `defineModel`. */
export const MODEL_ISSUES = {
	BUCKET_EDGES: "Bucket edges are empty or not ascending.",
	BUCKET_LABELS: "A bucket dimension has a different number of labels than buckets.",
	COLLATION_MISSING: 'A string dimension does not declare "binary" or "ci".',
	CONNECTION_MISSING: "A source has no connection.",
	DRILL_PREFER_SENSITIVE:
		"A source's drill.prefer names a hidden dimension, a sensitive one, or one that reads a sensitive member's column; a drill offers one to nobody.",
	DRILL_PREFER_UNKNOWN:
		"A source's drill.prefer names a field that is not a dimension, a join or a join's dimension of it.",
	HINT_INVALID:
		"A records title, a number format or a value's tone names a field or value that does not exist, sits on a field of another kind, or names a title the model keeps from some viewers.",
	EXACT_EXPR_COEFFICIENT: "A whole-number factor in an exact expression is 2^31 or more.",
	EXACT_EXPR_NOT_LINEAR: "An exact measure is not a linear sum of columns.",
	EXACT_EXPR_TERMS: "An exact expression has too many terms.",
	EXACT_MIN_MAX_EXPR: "An exact min or max takes more than one column.",
	EXPR_DIMENSION_NOT_TIME: "An expression uses a time function on a dimension that is not time.",
	EXPR_DIMENSION_UNKNOWN: "An expression names a dimension that does not exist.",
	FILTER_JOIN_NOT_TO_MANY: "A some or none filter goes through a join to one row.",
	FILTER_JOIN_UNKNOWN: "A filter names a join that does not exist.",
	FILTER_MEMBER_UNKNOWN: "A filter names a dimension the source does not have.",
	FILTER_OP_UNKNOWN: "A filter in the model or a row rule uses an operator that does not exist.",
	JOIN_ACROSS_CONNECTIONS: "A join links sources on two connections.",
	JOIN_ON_EMPTY: "A join has no column pair.",
	JOIN_TARGET_UNKNOWN: "A join targets a source that does not exist.",
	KEY_MISSING: "A source has no unique key.",
	MEASURE_MERGE:
		'A measure has a merge its kind cannot take: a count or a sum takes "sum", a min "min", a max "max", an average or a distinct count none of them. Every kind takes "none".',
	MEMBER_NAME_CLASH: "Two members of a source share a name.",
	MODEL_FIELD_UNKNOWN:
		"The model holds a field the library does not know: a misspelling, or a field of another kind.",
	MODEL_FILTER_NOT_BOUND: "A filter in the model uses a viewer value.",
	MODEL_SHAPE:
		"A member of the model has a kind, merge or storage that does not exist, or lacks a field its kind needs.",
	MODEL_VERSION: "The model version is not 1.",
	NAME_INVALID:
		"A name is not a letter followed by letters, digits or underscores, or is one the library keeps: a member's name never starts with dd_.",
	NUMERIC_SCALE: "An exact number's scale is not a whole number from 0 to 38.",
	OPEN_POLICY_UNACKNOWLEDGED:
		"A source that allows every row joins a guarded one without acknowledgeOpenPolicy.",
	PARTITION_UNSUPPORTED:
		"A snapshot measure (partitionBy) is not computed yet; the model refuses it.",
	PERCENTILE_MERGE: 'A percentile has a merge other than "none".',
	POLICY_COLUMN_MISSING: "A policy leaf has no column.",
	POLICY_EXISTS_RESERVED: "A policy uses a grant table (exists), which is reserved.",
	POLICY_RULE_NAME_DUPLICATE: "Two rules of a policy share a name.",
	POLICY_RULES_MISSING: "A policy has no list of rules.",
	POLICY_SERVER_RULE_UNNAMED: "A rule for the server channel has no name.",
	POLICY_UNKNOWN: "A source names a policy that does not exist.",
	POLICY_VIEWER_OFF_USER: "A rule for a channel with no viewer uses a viewer value.",
	POLICY_VIEWER_REF_INVALID: "A rule compares with a viewer value that does not exist.",
	RATIO_MERGE: 'A ratio has a merge other than "none".',
	RATIO_OF_RATIO: "A ratio's operand is itself a ratio.",
	RATIO_OPERAND_UNKNOWN: "A ratio names a measure that does not exist.",
	RECORD_COLUMN_UNKNOWN: "A record column names a dimension that does not exist.",
	RECORD_COLUMN_SENSITIVE:
		"A records column, or one the records are ordered by, is a hidden dimension, a sensitive one, or one that reads a sensitive member's column; the rows are shown to every viewer of the tile.",
	REF_JOIN_TO_MANY: "A dimension reference goes through a join to many rows.",
	REF_JOIN_UNKNOWN: "A dimension reference names a join that does not exist.",
	SHARED_DIMENSIONS_RESERVED: "The model declares shared dimensions, which are reserved.",
	SHOWN_AS_UNKNOWN:
		"A dimension's shownAs names no string dimension of its source or one join away (through a join that reaches one row), or one shown as another itself.",
	SHOWN_AS_VALUES: "A dimension shown as another also declares its own list of values.",
	SOURCES_EMPTY: "The model has no source.",
	TABLE_EMPTY: "A source's table name is empty.",
	TABLE_AND_SQL: "A source gives both a table and sql; it reads one of them.",
	SQL_NOT_A_QUERY:
		"A source's sql is not one SELECT (or WITH ... SELECT) statement, without a semicolon inside or parameters.",
	TENANT_BINDING_MISSING: "A source does not say how it is tied to a tenant.",
	TENANT_COLUMN_MISSING: "A source gives no column for one of the tenant keys.",
	TENANT_KEY_UNKNOWN: "A source binds a tenant key the model does not declare.",
	TENANT_KEYS_DUPLICATE: "The model lists a tenant key twice.",
	TIME_NOT_TIME: "A source's time names a dimension that is not time.",
	TIME_UNKNOWN: "A source's time names a dimension that does not exist.",
	VIA_CYCLE: "Sources reach each other through via in a loop.",
	VIA_EMPTY: "A via has no join.",
	VIA_JOIN_UNKNOWN: "A via names a join that does not exist.",
	VIA_NOT_TO_ONE: "A via goes through a join to many rows.",
	ZONE_UNKNOWN: "A naive time column names a zone that is not in the time zone database.",
} as const;

/** Returned by `checkCatalog` (and `derive-dashboards check`): the model against the database. */
export const CATALOG_ISSUES = {
	COLLATION_MISMATCH:
		"A string dimension compares by code point, but its column compares without case.",
	COLUMN_NOT_FOUND: "The model reads a column the table does not have.",
	COLUMN_TYPE_MISMATCH: "A column's type is not what its measure or dimension reads.",
	FOLD_FUNCTION_MISSING:
		"A dimension compares without case, but the database lacks the fold function: run foldFunctionSql() once.",
	JOIN_KEY_NOT_UNIQUE:
		"A join's target columns are not a unique key, so the join could repeat rows.",
	KEY_NOT_UNIQUE: "A source's key is not a unique key the database enforces.",
	SQL_NOT_RUNNABLE:
		"A source's sql does not run, or lacks a column the source reads; the message is the database's.",
	TABLE_NOT_FOUND: "The model reads a table the database does not have.",
} as const;

/** A query the engines refuse. The oracle refuses the same ones with `OracleError`. */
export const QUERY_REFUSALS = {
	CALENDAR_INVALID:
		"The week does not start on day 0, 1 or 6, or the fiscal year on month 1 to 12.",
	FILTER_UNBOUND: "A filter still holds a viewer value.",
	GRAIN_INVALID: "An hour grain was asked of a date column.",
	JOIN_UNKNOWN: "A filter names a join that does not exist.",
	LOCK_NOT_APPLICABLE: "A lock on the dashboard cannot be applied to this tile.",
	MEASURE_UNKNOWN: "The query names a measure that does not exist.",
	MEMBER_UNKNOWN: "The query names a member that does not exist.",
	PICK_INVALID:
		"A pick names a control the dashboard lacks, or an operator or value the control does not allow.",
	SCOPE_UNFIT: "A dashboard filter names a member the tile's source cannot read.",
	SLICE_INCOMPLETE:
		"A slice is not every group (cut at the row cap, or unreadable): its tiles are answered by the server.",
	TILE_UNKNOWN: "The request names a widget or query the dashboard does not have.",
	MODEL_FILTER_NOT_BOUND:
		"A source's where holds a viewer value (the model check refuses it first).",
	SELECTION_INVALID:
		"A drill's selection, execution or path does not open, does not fit the tile, or is longer than a path holds.",
	DRILL_UNSUPPORTED:
		"The drill asks for a view its line cannot show (a formula's items, a snapshot measure, a field it cannot be broken down by); the message says why.",
	CURSOR_INVALID:
		"A records page names a cursor that is not the `next` an earlier page of the same view gave.",
	QUANTUM_INVALID:
		"The request's quantum (`cache.quantum`) is not a whole number of seconds, 1 or more; the options schema refuses it at start.",
	RANGE_INVALID: "The date range is not valid.",
	PARAMS_UNSUPPORTED:
		"The query gives parameters, which only a host's provider reads; this source reads through the built-in engine or a custom source.",
	PROVIDER_FAILED:
		"The host's engine failed to answer this tile; the other tiles still answer. The host's own error is the cause.",
	PROVIDER_UNSUPPORTED:
		"The source is answered by a host's provider, which does not answer this kind of query yet; the message names it.",
	RECORDS_UNAVAILABLE:
		"The source reads through a custom data layer that does not serve the rows behind an answer.",
	SOURCE_UNKNOWN: "The query names a source that does not exist.",
	TENANT_MISSING: "The request has no value for one of the tenant keys.",
	TIME_UNKNOWN: "The query's time names a dimension that is not a time dimension of the fact.",
	ZONE_UNKNOWN: "The request's zone is not in the time zone database.",
} as const;

/** A result that answered, with something the viewer should know. Carried in the receipt. */
export const RESULT_WARNINGS = {
	ROW_CAP: "The answer has more groups or rows than the row cap; it is cut and marked truncated.",
	VALUE_UNREAD:
		"Some stored values do not read as their column's storage; each is read as no value (its row stays, and counts in every measure that does not read it), counted by column, and the answer is marked partial.",
} as const;

/**
 * Why a drill cannot show a view, or a mark does not open. Each is a code a host can translate
 * (the React package's `messages.drillReasons`); the English text is the default.
 */
export const DRILL_REASONS = {
	NO_FIELD: "There is no field to break this down by.",
	NO_TIME: "This source has no time field the viewer may read.",
	FORMULA_ITEMS: "A formula is computed from other lines: see Explanation.",
	RATIO_NOT_ROWS:
		"This ratio is not a share of rows (its lines sum or count distinct values): see each line on its own.",
	RATIO_UNMARKED:
		"Rows are not marked: the numerator's condition reads a joined field or a viewer value. Only still lists its rows.",
	FORMULA_SCOPED:
		"This formula reads the whole chart or the period before, so it does not split by a field: see Explanation.",
	NOT_FORMULA: "Only a formula has an explanation.",
	SNAPSHOT: "A snapshot measure lists no rows yet.",
	RECORDS_DENIED: "The rows of this source are not shown to this viewer.",
	RECORDS_UNAVAILABLE: "This source's data layer does not serve rows.",
	OPERAND_HIDDEN: "The rows behind this value read a field that is kept back.",
	DISTINCT_HIDDEN: "Its distinct field is not one the model may show.",
	OTHER_TOO_LARGE: "Other kept too many groups to open.",
	OTHER_CUT: "Other of a cut that was itself cut, or of a truncated answer, does not open.",
	ROW_CAP: "Only the first rows of this answer open; narrow the filters to open the rest.",
	SOURCE_OFF: "The model turns drilling off for this source.",
} as const;

/** Why an edit to a dashboard is refused: by the document reducer, or as an issue inside `EDIT_REFUSED`. */
export const DOCUMENT_REFUSALS = {
	CONTROL_EXISTS: "A control with that id already exists.",
	CONTROL_FIELD:
		"A filter control names a field the model does not have, a second field on a source it already covers, or a field holding another type of value than its own. Named in the issues of EDIT_REFUSED on an edit or a restore, and of DOCUMENT_INVALID when a code dashboard starts; the reducer itself does not read the model, so a draft's stored commands replay.",
	DOCUMENT_INVALID:
		"A dashboard document does not match its schema, or a code-defined dashboard has a display option its widget or query cannot use.",
	DOCUMENT_TOO_NEW:
		"A dashboard document was written by a newer version of the library than this one.",
	CONTROL_UNKNOWN: "The edit names a control that does not exist.",
	DISPLAY_INVALID:
		"An edit sets a widget's display option to the wrong type for its kind (a line's colors that is not a map of colours). Named in the issues of EDIT_REFUSED; the reducer itself applies any display, so a draft's stored commands replay.",
	KIND_OPTIONS_INVALID:
		"An edit gives a widget options its kind's schema refuses. Named in the issues of EDIT_REFUSED, each at its path; moving, renaming, copying or removing a widget never checks them.",
	KIND_QUERY_MISSING:
		'An edit leaves a widget without a query its kind needs (defineKind\'s queries, "required").',
	KIND_QUERY_UNKNOWN: "An edit gives a widget a query its kind does not ask for.",
	LOCK_UNKNOWN: "The edit names a lock that does not exist.",
	TAB_UNKNOWN: "The edit names a tab that does not exist.",
	TAB_EXISTS: "A tab with that id already exists.",
	TAB_LAST: "The edit would remove the dashboard's last tab.",
	TITLE_EMPTY:
		"The dashboard title is empty, or a widget's whose kind needs one (defineKind's title).",
	WIDGET_EXISTS: "A widget with that id already exists.",
	WIDGET_UNKNOWN: "The edit names a widget that does not exist.",
} as const;

/**
 * Why `deriveDashboards` refuses to start. Each is thrown as a `StartError` with this code and every problem at its path; a code
 * dashboard's document is refused as DOCUMENT_INVALID (`DashboardDocumentError`).
 */
export const START_REFUSALS = {
	ACCESS_INVALID:
		"The access option is missing, its can or sensitive is not a function, or its everyRead is not true or false.",
	CONNECTIONS_INVALID: "The model reads a connection that is missing, or one given is not one.",
	DASHBOARD_KEY_DUPLICATE: "Two code dashboards have the same key.",
	ITEM_LINK_INVALID:
		"An item link names a source or key part that does not exist, holds a space or control character, or does not start with one / or an http(s) host.",
	MODEL_INVALID:
		"The model is not valid; the issues are the model check's. defineModel throws it as a ModelError.",
	OPTIONS_INVALID:
		"An option that does not exist at any depth, or of the wrong type or value: a secret under 32 bytes, a cache quantum that is not a whole number of seconds.",
	PLUGIN_ID_INVALID: "Two plugins have one id, or a plugin's id is a name the library uses.",
	KIND_INVALID:
		"A kind given to the server has a name used twice or the library's, or a schema that answers with a promise.",
	WIDGET_KIND_UNKNOWN: "A code dashboard's widget is of a kind no renderer draws.",
} as const;

/** Returned to a client by the request handler. Plugins add their own with `defineErrorCodes`. */
export const BASE_ERROR_CODES = defineErrorCodes({
	QUERY_INVALID: "The query is not valid.",
	QUERY_REFERENCE: "The query refers to an entry that does not exist.",
	TENANT_MISSING: "The request has no value for a tenant key.",
	UNAUTHORIZED: "The request has no signed-in viewer.",
	VIEWER_INVALID:
		"The host's viewer() returned something that is neither a viewer nor null; the message names the field.",
	FORBIDDEN: "You do not have access to this.",
	NOT_FOUND: "There is no such endpoint, dashboard or control.",
	PLAN_ASSERTION: "The query plan is missing a required tenant, policy or lock filter.",
	LOCK_NOT_APPLICABLE: "A lock on this dashboard cannot be applied to this tile.",
	NUMERIC_STORAGE: "A column declared as an exact number holds a value that is not one.",
	ANSWER_INVALID:
		"A custom source or a database driver answered a value that breaks the contract, a bug in the host; the message names the column.",
	VERSION_CONFLICT: "The dashboard changed since this draft was started.",
	NOTE_CONFLICT:
		"Someone changed or removed this note since it was read. Read the note again, then save.",
	DRAFT_CONFLICT: "The draft changed since this edit was made. Reload the draft and try again.",
	DRAFT_CLOSED: "The draft was published or discarded. Start a new edit.",
	DRAFT_UNREADABLE:
		"The draft was kept in a form this server cannot read. Its steps can still be listed, and it can be discarded.",
	DUPLICATE_COMMAND_ID: "A command id was reused with different contents.",
	REQUEST_REUSED: "A request id already made something else; a new request needs a new id.",
	BODY_INVALID: "The request body is not well formed; the message says where and why.",
	STORE_REQUIRED: "Editing dashboards needs a store: pass `database` to deriveDashboards.",
	EDIT_REFUSED: "The edit does not apply to the draft; its issue says why.",
	REPLAY_REFUSED:
		"Some of the draft's changes no longer apply to the newer version. Drop them or put their widgets back, then publish.",
	HEAD_MOVED:
		"Someone published while you were reviewing. Review the result on top of their version, then publish.",
	DASHBOARD_ID_TAKEN:
		"A document was saved under the id of a dashboard that was deleted, or is another tenant's.",
	MIRROR_REFUSED:
		"A save made on the host's copy of a dashboard (mirror) does not apply to the library's document, so it was not taken in.",
	NOTHING_TO_UNDO: "The draft has no edits left to undo.",
	ARCHIVE_REFUSED: "A built-in dashboard cannot be deleted: its code document would come back.",
	QUERY_TIMEOUT: "The query ran past its deadline.",
	RETRYABLE: "The request could not complete. Try again.",
	INTERNAL: "Something went wrong on the server. Its cause is in the host's logs.",
	DOCUMENT_INVALID:
		"A stored dashboard's document does not read (a filter on a variable the library no longer has); the message names the field.",
	CONTEXT_INVALID:
		"The host's context did not read: it is not JSON, it is nested too deep, or the host's schema or resolve refused it.",
	CONTEXT_FORBIDDEN:
		"The host's context asks for something this viewer may not see (the host's resolve refused it).",
	CONTEXT_TOO_LARGE:
		"The host's context is over the header's size limit (CONTEXT_MOST_BYTES, encoded).",
	CANCELLED:
		"The request was abandoned (the viewer left, or its deadline passed) before it was answered. Its statements were cancelled; nothing is logged.",
	NO_HANDLER:
		"No dashboards handler answered at the client's path: mount the handler there or set baseURL.",
	DRILL_DENIED:
		"No drill here: the server sets drill: false, the model keeps the source out, the viewer is on a public link, or the host keeps its records back.",
	DRILL_STALE: "The dashboard changed since the drill was opened. Open it again from the chart.",
	CONTRACT_MISMATCH:
		"This page and the dashboards server are from different releases. Reload the page.",
});

export type ModelIssueCode = keyof typeof MODEL_ISSUES;
export type CatalogIssueCode = keyof typeof CATALOG_ISSUES;
export type QueryRefusalCode = keyof typeof QUERY_REFUSALS;
export type DocumentRefusalCode = keyof typeof DOCUMENT_REFUSALS;
/** A check `deriveDashboards` makes as it starts. */
export type StartCheckCode = keyof typeof START_REFUSALS;
/** Why `deriveDashboards` refused to start: `StartError.code`. */
export type StartRefusalCode = StartCheckCode | "DOCUMENT_INVALID";
export type ResultWarningCode = keyof typeof RESULT_WARNINGS;
/** Why a drill cannot show a view, or a mark does not open. */
export type DrillReason = keyof typeof DRILL_REASONS;
export type RuntimeErrorCode = keyof typeof BASE_ERROR_CODES;
/** Every code the core can put in an `Issue`. */
export type IssueCode =
	| ModelIssueCode
	| CatalogIssueCode
	| DocumentRefusalCode
	| ResultWarningCode
	| "QUERY_INVALID";
