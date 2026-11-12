# Error codes

Every code the core raises, with the message it carries (… marks a value filled in at
the time). Generated from the source by `scripts/generate-errors-doc.mjs`; do not edit.

## Model checks

Returned by `validateModel` and thrown by `defineModel`.

| Code | Message |
| --- | --- |
| `BUCKET_EDGES` | Bucket edges must be a non-empty ascending list. |
| `BUCKET_LABELS` | … edges make … buckets, so … labels are needed. |
| `COLLATION_MISSING` | A string dimension must declare "binary" or "ci". |
| `CONNECTION_MISSING` | A source needs a connection. |
| `EXACT_EXPR_COEFFICIENT` | A whole-number factor in an exact expression must be below 2^31 in size. |
| `EXACT_EXPR_NOT_LINEAR` | An exact measure takes a column, a sum or difference of columns, or a column times a whole number. Declare it "float" for anything else. |
| `EXACT_EXPR_TERMS` | An exact expression may have at most … terms. |
| `EXACT_MIN_MAX_EXPR` | An exact min or max takes one column. |
| `EXPR_DIMENSION_NOT_TIME` | "…" is not a time dimension. |
| `EXPR_DIMENSION_UNKNOWN` | There is no dimension named "…". |
| `FILTER_JOIN_NOT_TO_MANY` | "…" does not reach many rows, so some and none do not apply to it. |
| `FILTER_JOIN_UNKNOWN` | There is no join named "…". |
| `FILTER_MEMBER_UNKNOWN` | "…" is not a dimension of "…". |
| `JOIN_ACROSS_CONNECTIONS` | "…" and "…" are on different connections and cannot be joined. |
| `JOIN_ON_EMPTY` | A join needs a column pair. |
| `JOIN_TARGET_UNKNOWN` | There is no source named "…". |
| `KEY_MISSING` | A source needs a unique key. |
| `MEMBER_NAME_CLASH` | "…" is also a …. |
| `MODEL_FILTER_NOT_BOUND` | A filter in the model cannot use a viewer value or a variable.<br>The where of "…" is not bound. |
| `MODEL_VERSION` | The model version must be 1. |
| `NAME_INVALID` | "…" is not a valid name. |
| `NUMERIC_SCALE` | The scale must be a whole number, 0 to 38. |
| `OPEN_POLICY_UNACKNOWLEDGED` | "…" allows every row but joins "…" (through "…"), which does not. Give "…" a policy, or set acknowledgeOpenPolicy. |
| `PARTITION_UNKNOWN` | There is no dimension named "…". |
| `PERCENTILE_MERGE` | A percentile cannot be merged from parts; its merge must be "none". |
| `POLICY_COLUMN_MISSING` | A policy leaf needs a column. |
| `POLICY_EXISTS_RESERVED` | Grant-table policies (exists) are reserved. |
| `POLICY_MISSING` | Every source needs a row policy. Use "all" for every row. |
| `POLICY_RULE_NAME_DUPLICATE` | Two rules are named "…". |
| `POLICY_RULES_MISSING` | A policy needs a list of rules. |
| `POLICY_SERVER_RULE_UNNAMED` | A rule for the server channel needs a name. |
| `POLICY_UNKNOWN` | There is no policy named "…". |
| `POLICY_VIEWER_OFF_USER` | This rule applies to a channel with no viewer, so it cannot use a viewer value. |
| `RATIO_MERGE` | A ratio cannot be merged from parts; its merge must be "none". |
| `RATIO_OF_RATIO` | A ratio's operands must be plain aggregates. |
| `RATIO_OPERAND_UNKNOWN` | There is no measure named "…". |
| `RECORD_COLUMN_UNKNOWN` | There is no dimension named "…". |
| `REF_JOIN_TO_MANY` | "…" reaches many rows. |
| `REF_JOIN_UNKNOWN` | There is no join named "…". |
| `SHARED_DIMENSIONS_RESERVED` | Shared dimensions are reserved and cannot be declared yet. |
| `SOURCES_EMPTY` | A model needs a source. |
| `TABLE_MISSING` | A source needs a table. |
| `TENANT_COLUMN_MISSING` | No column is given for the tenant key "…". |
| `TENANT_KEY_UNKNOWN` | "…" is not a tenant key of the model. |
| `TENANT_KEYS_DUPLICATE` | Tenant keys must be unique. |
| `TENANT_KEYS_EMPTY` | A model needs a tenant key. |
| `TIME_NOT_TIME` | "…" is not a time dimension. |
| `TIME_UNKNOWN` | There is no dimension named "…".<br>"…" is not a time dimension of the fact. |
| `VIA_CYCLE` | Sources reach each other through via in a loop: …. |
| `VIA_EMPTY` | A via needs at least one join. |
| `VIA_JOIN_UNKNOWN` | There is no join named "…". |
| `VIA_NOT_TO_ONE` | "…" reaches many rows. A via needs a join to one parent. |
| `ZONE_UNKNOWN` | "…" is not a known time zone. |

## Query refusals

A query the engine refuses. The oracle refuses the same ones.

| Code | Message |
| --- | --- |
| `CALENDAR_INVALID` | A calendar's week starts on day 0, 1 or 6 and its fiscal year on month 1 to 12. |
| `FILTER_UNBOUND` | Resolve viewer values and variables before asking the oracle. |
| `GRAIN_INVALID` | A date has no hours; use day or longer. |
| `JOIN_UNKNOWN` | There is no join "…". |
| `MEASURE_UNKNOWN` | There is no measure "…".<br>"…" is not a measure. |
| `MEMBER_UNKNOWN` | "…" is not a dimension of "…".<br>"…" is not a member id. |
| `RANGE_INVALID` | The date range is not valid. |
| `SOURCE_UNKNOWN` | There is no source "…". |

## Runtime errors

Returned to a client by the request handler.

| Code | Message |
| --- | --- |
| `DRAFT_CLOSED` | The draft was published or discarded. Start a new edit. |
| `DRAFT_CONFLICT` | The draft changed during publish. |
| `DUPLICATE_COMMAND_ID` | A command id was reused with different contents. |
| `FORBIDDEN` | You do not have access to this. |
| `LOCK_NOT_APPLICABLE` | A lock on this dashboard cannot be applied to this tile.<br>A lock on "…" cannot be applied to "…". |
| `MERGE_STALE` | The dashboard or the draft changed since this merge was computed. |
| `MODEL_INVALID` | The model is not valid. |
| `NUMERIC_STORAGE` | A column declared as an exact number holds a value that is not one. |
| `PLAN_ASSERTION` | The query plan is missing a required tenant, policy or lock filter. |
| `PLUGIN_REQUIRED` | This dashboard uses a plugin that is not installed on this server. |
| `QUERY_INVALID` | The query is not valid. |
| `QUERY_REFERENCE` | The query refers to an entry that does not exist. |
| `RETRYABLE` | The request could not complete. Try again. |
| `TENANT_MISSING` | The request has no value for a tenant key.<br>Every source must say how it is tied to a tenant.<br>The request has no value for "…". |
| `VERSION_CONFLICT` | The dashboard changed since this draft was started. |
| `VIEWER_REQUIRED` | This query needs a signed-in viewer. |
