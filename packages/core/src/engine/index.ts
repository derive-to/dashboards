// The engine: answers a query on a database with the oracle's answer. Server-only.

export { EngineError, type EngineErrorCode } from "../error/refusal";
// The drill's server side (composition, populations, selections): not part of the public API.
export * from "../query/drill/internal";
export { limitedDimensions, rankQuery, segmentCuts } from "../query/segments";
export { assertPlan, type PlanContext } from "./assert";
export { customReader } from "./custom/reader";
export type {
	CustomSource,
	GroupedRead,
	HostCell,
	HostRows,
	ReadBucket,
	ReadContext,
	ReadExpr,
	ReadField,
	ReadFilter,
	ReadJoin,
	ReadMeasure,
	ReadOperand,
	ReadOrder,
	ReadTime,
	ReadValue,
	RecordsRead,
} from "./custom/request";
export type { Dialect, SqlType } from "./dialect";
export type { AccessPlan, AccessTerm, Guard, SourceRef } from "./plan";
export { FOLD_FUNCTION, foldFunctionSql, postgres } from "./postgres";
export type { Reader } from "./reader";
export { type RecordPage, type RecordShape, readRecords } from "./records";
export type { Answer, EngineInput, Ran } from "./run";
export { readQuery, runQuery } from "./segmented";
export { sqlReader } from "./sql-reader";
export { HASHED_RESTRICT } from "./statement";
export { ENGINE_VERSION } from "./version";
