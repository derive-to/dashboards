// The drill's server side: composition, populations, semantics, selections, for the server
// package alone. The published package reaches it by its private `#core/internal` (its `imports`),
// which no host can import, so it is no public contract. It exports only what the server imports.
export { isDrillField } from "../../model/member";
export { composeDrill } from "./compose";
export {
	offeredMembers,
	type Readable,
	trendDimension,
} from "./fields";
export { itemsShape } from "./items";
export { drillMeasure, type LineSemantics, lineSemantics } from "./line";
export {
	formulaParts,
	lineScopes,
	measuresOnly,
	type Scope,
	scopedLines,
	scopeSteps,
} from "./scopes";
export { type Drawn, rowSelection } from "./selection";
export { keptPath, pathFields, stepMembers } from "./steps";
export { drillModel, drillOwner, flagCell, KEY_FIELD, ROW_COUNT, storedCell } from "./synthetic";
export { type DrillClock, trendQuery } from "./time";
export { MAX_KEPT_GROUPS } from "./types";
export {
	breakdownQuery,
	countQuery,
	distinctQuery,
	lineFilter,
	parentQuery,
	population,
	summaryQuery,
} from "./views";
