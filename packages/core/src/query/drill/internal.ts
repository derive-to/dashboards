// The drill's server side: composition, populations, semantics, selections. Exported from the
// engine entry only, so it is not part of the public surface a host builds on.
export { composeDrill, type DrillInput } from "./compose";
export {
	drillableMembers,
	drillMembers,
	offeredMembers,
	type Readable,
	trendDimension,
} from "./fields";
export { type ItemsOrder, itemsShape } from "./items";
export { drillMeasure, type LineSemantics, lineMeasure, lineSemantics } from "./line";
export {
	aroundCalcs,
	formulaParts,
	lineScopes,
	measuresOnly,
	type Scope,
	scopedLines,
	scopeSteps,
} from "./scopes";
export { type Drawn, type Picked, rowSelection } from "./selection";
export { keptPath, pathFields, stepMembers } from "./steps";
export { drillModel, drillOwner, flagCell, storedCell } from "./synthetic";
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
