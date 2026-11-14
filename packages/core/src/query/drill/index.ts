// Drill-in: the rows behind a mark, as more `where` on the tile's own query.
export { composeDrill, type DrillInput, equalsLeaf } from "./compose";
export { drillMembers, offeredMembers, type Readable, trendDimension } from "./fields";
export { extendPath, nextBucket, rowSteps } from "./row";
export { stepMembers } from "./steps";
export { type DrillClock, trendQuery } from "./time";
export {
	type Drill,
	type DrillField,
	type DrillOpen,
	type DrillState,
	type DrillStep,
	type DrillTarget,
	type DrillView,
	type ItemsOff,
	MAX_DRILL_STEPS,
} from "./types";
export {
	BREAKDOWN_TOP,
	breakdownQuery,
	countQuery,
	drillMeasure,
	itemsOff,
	itemsShape,
	lineQuery,
} from "./views";
