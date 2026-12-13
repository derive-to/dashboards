// The engine: answers a query on a database with the oracle's answer. Server-only.

export { answerInvalid, EngineError, type EngineErrorCode } from "../error/refusal";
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
export { duckdb } from "./duckdb";
export type { AccessPlan, AccessTerm, Guard, SourceRef } from "./plan";
export { FOLD_FUNCTION, foldFunctionSql, postgres } from "./postgres";
export {
	combineKey,
	type Group,
	type Identity,
	keyParts,
	type Member,
	MOST_MEASURES,
	measureIdentity,
	memberAnswer,
	planReads,
} from "./provider/combine";
export {
	type DispatchAt,
	type DispatchCalls,
	type DispatchEntry,
	type Dispatched,
	dispatch,
} from "./provider/dispatch";
export { provideRecords } from "./provider/records";
export type {
	ProviderAnswer,
	ProviderLevels,
	ProviderRange,
	ProviderRead,
	ProviderRecords,
	ProviderRecordsRead,
	ProviderWants,
	QueryProvider,
} from "./provider/request";
export { checkProviderAnswer, isStop, provideQuery, providerWants } from "./provider/run";
export type { Reader } from "./reader";
export { type RecordPage, type RecordShape, readRecords } from "./records";
export { sqlRelated } from "./related";
export type { Answer, EngineInput, Ran } from "./run";
export { readQuery, runQuery } from "./segmented";
export { sqlReader, sqlRows } from "./sql-reader";
export { sqlTimeBounds } from "./time-bounds";
export { ENGINE_VERSION } from "./version";
