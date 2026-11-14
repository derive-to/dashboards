// Drill-in: the rows behind a mark, as more `where` on the tile's own query.
export { composeDrill, type DrillInput, equalsLeaf } from "./compose";
export { drillMembers, offeredMembers, type Readable, trendDimension } from "./fields";
export { itemsShape } from "./items";
export { type ItemLinks, itemLink } from "./links";
export { type Drawn, rowSelection } from "./selection";
export { keptPath, stepMembers } from "./steps";
export { type DrillClock, trendQuery } from "./time";
export {
	type Drill,
	type DrillCan,
	type DrillField,
	type DrillOrigin,
	type DrillSemantics,
	type DrillState,
	type DrillStep,
	type DrillView,
	MAX_DRILL_STEPS,
	MAX_KEPT_GROUPS,
	type PinnedExecution,
	type Selection,
} from "./types";
export {
	BREAKDOWN_TOP,
	breakdownQuery,
	countQuery,
	distinctQuery,
	drillMeasure,
	type LineSemantics,
	lineSemantics,
	population,
} from "./views";
