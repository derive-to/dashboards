// Drill-in: the rows behind a mark, as more `where` on the tile's own query. The public entry
// carries the types a host reads and the link rule; the rest is the server's, exported from
// the engine entry (`@derive-to/dashboards-core/engine`).
export { DRILL_REASONS, type DrillReason } from "../../error/codes";
export {
	type ItemLinks,
	type ItemLinksFor,
	itemLink,
	linkTemplateIssues,
} from "./links";
export type {
	ChosenOrder,
	Cuts,
	Drill,
	DrillCan,
	DrillField,
	DrillOrigin,
	DrillSemantics,
	DrillState,
	DrillStep,
	DrillView,
	PinnedExecution,
	Selection,
} from "./types";
export { BREAKDOWN_FIRST, MAX_DRILL_ROWS, MAX_DRILL_STEPS } from "./types";
