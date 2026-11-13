// The engine: answers a query on a database with the oracle's answer. Server-only.

export { EngineError, type EngineErrorCode } from "../error/refusal";
export { assertPlan, type PlanContext } from "./assert";
export type { Dialect, SqlType } from "./dialect";
export type { AccessPlan, AccessTerm, Guard, SourceRef } from "./plan";
export { FOLD_FUNCTION, foldFunctionSql, postgres } from "./postgres";
export { type RecordPage, runRecords } from "./records";
export type { Answer, EngineInput, Ran } from "./run";
export { runQuery } from "./segmented";
export { ENGINE_VERSION } from "./version";
